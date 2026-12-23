// Direct buyer enquiries (SDG 8). Only participants (and admins, read-only) can see them.
import { randomUUID } from 'node:crypto';
import { Artisan, Craft, Enquiry, User } from '../models/index.js';
import { pageParams, paginate } from '../../../shared/search.js';
import { enquirySide, isUnread } from '../../../shared/rules.js';
import { fail, MSG, plain, toId } from '../utils/http.js';
import { V, byIds, findPlain, myArtisan, ratingsBy } from './common.js';
import { REVIEW_MSG, reviewFields } from '../../../shared/reviews.js';
import { addReview, reviewsBySource } from './reviewService.js';
import { notifyNewEnquiry, notifyReply } from '../realtime.js';

async function viewMany(list, user = null) {
  const artisans = await byIds(
    Artisan,
    list.map((e) => e.artisanId),
  );
  const users = await byIds(
    User,
    list.flatMap((e) => [
      e.buyerId,
      artisans[e.artisanId]?.userId,
      ...e.replies.map((r) => r.authorId),
    ]),
  );
  const crafts = await byIds(
    Craft,
    list.map((e) => e.craftId),
  );
  const reviews = await reviewsBySource(list.map((e) => e.id));
  const buyerRating = await ratingsBy('subjectId', {
    subjectId: { $in: list.map((e) => toId(e.buyerId)) },
    kind: 'purchase',
    authorRole: 'artisan',
  });
  return list.map((e) => {
    const artisan = artisans[e.artisanId];
    const side = user ? enquirySide(e, user.id, artisan?.userId) : null;
    return V.enquiryView(e, {
      buyer: users[e.buyerId],
      artisan,
      craft: e.craftId ? crafts[e.craftId] : null,
      usersById: users,
      unread: isUnread(e, side, user?.id),
      reviews: reviews(e.id),
      buyerRating: buyerRating(e.buyerId),
    });
  });
}
const viewOne = async (e, user) => (await viewMany([e], user))[0];

async function sideOf(user, e) {
  const a = await findPlain(Artisan, e.artisanId);
  return enquirySide(e, user.id, a?.userId);
}

async function isParticipant(user, e) {
  if (e.buyerId === user.id) return true;
  const a = await findPlain(Artisan, e.artisanId);
  return a?.userId === user.id;
}

export async function create(user, body) {
  const a = (await findPlain(Artisan, body.artisanId)) || fail(404, MSG.notFound);
  if (body.craftId) {
    const c = await findPlain(Craft, body.craftId);
    if (!c || c.artisanId !== a.id)
      fail(422, MSG.invalid, { errors: { craftId: 'This piece does not belong to the artisan.' } });
    if ((c.reviewStatus || 'approved') !== 'approved')
      fail(422, MSG.invalid, { errors: { craftId: 'This piece is not in the gallery yet.' } });
  }
  const doc = await Enquiry.create({
    buyerId: toId(user.id),
    artisanId: toId(a.id),
    craftId: body.craftId ? toId(body.craftId) : null,
    subject: body.subject,
    message: body.message,
    status: 'open',
    replies: [],
    readAt: { buyer: new Date(), artisan: null },
  });
  notifyNewEnquiry(doc._id, a.userId);
  return viewOne(plain(doc.toObject()), user);
}

export async function list(user, query) {
  const filter = {};
  if (user.role === 'buyer') filter.buyerId = toId(user.id);
  if (user.role === 'artisan') {
    const a = await myArtisan(user);
    filter.artisanId = a ? toId(a.id) : null;
  }
  if (query.status) filter.status = query.status;
  const { page, limit, skip } = pageParams(query);
  const [docs, total] = await Promise.all([
    Enquiry.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Enquiry.countDocuments(filter),
  ]);
  return { items: await viewMany(plain(docs), user), pagination: paginate(page, limit, total) };
}

export async function getOne(user, id) {
  const e = await findPlain(Enquiry, id);
  if (!e || (user.role !== 'admin' && !(await isParticipant(user, e)))) fail(404, MSG.notFound);
  return viewOne(e, user);
}

/** The signed-in participant has read the thread up to now. */
export async function markRead(user, id) {
  const e = await findPlain(Enquiry, id);
  const side = e && (await sideOf(user, e));
  if (!side) fail(404, MSG.notFound);
  const doc = await Enquiry.findByIdAndUpdate(
    id,
    { $set: { [`readAt.${side}`]: new Date() } },
    { new: true, timestamps: false },
  ).lean();
  return viewOne(plain(doc), user);
}

export async function reply(user, id, { message }) {
  const e = await findPlain(Enquiry, id);
  const participant = e && (await isParticipant(user, e));
  if (!e || !(participant || user.role === 'admin')) fail(404, MSG.notFound);
  if (!participant) fail(403, MSG.role);
  if (e.status === 'closed') fail(409, 'This enquiry is closed. Reopen it to reply.');
  const doc = await Enquiry.findByIdAndUpdate(
    id,
    {
      $push: {
        replies: { id: randomUUID(), authorId: toId(user.id), message, createdAt: new Date() },
      },
      $set: {
        status: e.buyerId === user.id ? 'open' : 'answered',
        [`readAt.${await sideOf(user, e)}`]: new Date(),
      },
    },
    { new: true },
  ).lean();
  const out = await viewOne(plain(doc), user);
  notifyReply(out, plain(doc));
  return out;
}

/** The artisan records that the piece was sold and handed over (or undoes a mistake). */
export async function setSold(user, id, { sold }) {
  const e = await findPlain(Enquiry, id);
  if (!e || (await sideOf(user, e)) !== 'artisan') fail(404, MSG.notFound);
  if (!sold && (await reviewsBySource([e.id]))(e.id).length) fail(409, REVIEW_MSG.soldLocked);
  const soldAt = sold ? e.soldAt || new Date() : null;
  const doc = await Enquiry.findByIdAndUpdate(id, { $set: { soldAt } }, { new: true }).lean();
  return viewOne(plain(doc), user);
}

/** After a sale: the buyer reviews the artisan (public), the artisan reviews the buyer. */
export async function review(user, id, body) {
  const e = await findPlain(Enquiry, id);
  const side = e && (await sideOf(user, e));
  if (!side) fail(404, MSG.notFound);
  if (!e.soldAt) fail(409, REVIEW_MSG.notSold);
  const artisan = await findPlain(Artisan, e.artisanId);
  const craft = e.craftId ? await findPlain(Craft, e.craftId) : null;
  await addReview({
    kind: 'purchase',
    sourceId: e.id,
    authorId: user.id,
    authorRole: side,
    artisanId: e.artisanId,
    subjectId: side === 'buyer' ? artisan.userId : e.buyerId,
    about: craft?.title || null,
    ...reviewFields(body),
  });
  return viewOne(e, user);
}

export async function setStatus(user, id, { status }) {
  const e = await findPlain(Enquiry, id);
  if (!e || !(await isParticipant(user, e))) fail(404, MSG.notFound);
  const doc = await Enquiry.findByIdAndUpdate(id, { $set: { status } }, { new: true }).lean();
  return viewOne(plain(doc), user);
}
