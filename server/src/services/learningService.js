// Apprenticeships, applications, the 5-step roadmap, progress logs, certificates, the
// learner-artisan chat, course reviews and learner scores.
import { randomUUID } from 'node:crypto';
import {
  Application,
  Apprenticeship,
  Artisan,
  Certificate,
  ProgressLog,
  User,
} from '../models/index.js';
import { APPLICATION_STATUSES, ROADMAP_STEPS } from '../../../shared/constants.js';
import { mongoAllWords, pageParams, paginate } from '../../../shared/search.js';
import {
  applicationSide,
  byLastMessage,
  canChat,
  canMoveApplication,
  certCode,
  isChatUnread,
} from '../../../shared/rules.js';
import { REVIEW_MSG, reviewFields, scoreFields } from '../../../shared/reviews.js';
import { addReview, publicReviews, reviewsBySource } from './reviewService.js';
import { notifyMessage } from '../realtime.js';
import { fail, MSG, plain, toId } from '../utils/http.js';
import {
  V,
  audit,
  byIds,
  ensureArtisanProfile,
  findPlain,
  mustFind,
  myArtisan,
  pagedAggregate,
  PUBLIC_REVIEW,
  ratingsBy,
} from './common.js';

async function countsFor(ids) {
  const rows = await Application.aggregate([
    { $match: { apprenticeshipId: { $in: ids.map(toId) } } },
    { $group: { _id: '$apprenticeshipId', n: { $sum: 1 } } },
  ]);
  const m = Object.fromEntries(rows.map((r) => [String(r._id), r.n]));
  return (id) => m[id] || 0;
}
async function apprOut(p, artisan) {
  const count = await countsFor([p.id]);
  return V.apprenticeshipView(p, artisan || (await findPlain(Artisan, p.artisanId)), count(p.id));
}
async function appsOut(list, user = null) {
  const apprs = await byIds(
    Apprenticeship,
    list.map((a) => a.apprenticeshipId),
  );
  const artisans = await byIds(
    Artisan,
    Object.values(apprs).map((p) => p.artisanId),
  );
  const users = await byIds(User, [
    ...list.map((a) => a.learnerId),
    ...Object.values(artisans).map((x) => x.userId),
  ]);
  const reviews = await reviewsBySource(list.map((a) => a.id));
  const learnerScore = await ratingsBy('subjectId', {
    subjectId: { $in: list.map((a) => toId(a.learnerId)) },
    kind: 'course',
    authorRole: 'artisan',
  });
  return list.map((a) => {
    const p = apprs[a.apprenticeshipId];
    const artisan = p ? artisans[p.artisanId] : null;
    return V.applicationView(a, {
      apprenticeship: p,
      artisan,
      learner: users[a.learnerId],
      usersById: users,
      unread: user && isChatUnread(a, applicationSide(a, user.id, artisan?.userId), user.id),
      reviews: reviews(a.id),
      learnerScore: learnerScore(a.learnerId),
    });
  });
}
const appOut = async (a, user) => (await appsOut([a], user))[0];

// ---- apprenticeships -----------------------------------------------------------------------------
export async function list(query) {
  const status = query.status || 'open';
  const match = {};
  if (query.craftType) match.craftType = query.craftType;
  if (status !== 'all') match.status = status;
  const page = await pagedAggregate(Apprenticeship, {
    match,
    lookupArtisan: true,
    q: query.q,
    qFields: ['title', 'description', 'location', 'artisanDoc.name'],
    sort: query.sort === 'newest' ? { createdAt: -1 } : { deadline: 1 },
    query,
  });
  const count = await countsFor(page.items.map((p) => p.id));
  return {
    items: page.items.map((p) => V.apprenticeshipView(p, p.artisanDoc, count(p.id))),
    pagination: page.pagination,
  };
}

export async function mine(user) {
  const a = await myArtisan(user);
  if (!a) return [];
  const list = plain(
    await Apprenticeship.find({ artisanId: toId(a.id) })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
  );
  const count = await countsFor(list.map((p) => p.id));
  return list.map((p) => V.apprenticeshipView(p, a, count(p.id)));
}

export async function create(user, body) {
  const a = await ensureArtisanProfile(user);
  const doc = await Apprenticeship.create({
    stipend: null,
    ...body,
    artisanId: toId(a.id),
    status: 'open',
  });
  return V.apprenticeshipView(plain(doc.toObject()), a, 0);
}

/** One opening, with what learners who finished it said. */
export async function getOne(id) {
  const p = await mustFind(Apprenticeship, id);
  const match = { apprenticeshipId: toId(p.id), ...PUBLIC_REVIEW };
  const rating = await ratingsBy('apprenticeshipId', match);
  return {
    ...(await apprOut(p)),
    rating: rating(p.id),
    reviews: await publicReviews({ apprenticeshipId: toId(p.id) }),
  };
}

export async function update(user, id, body) {
  const p = await mustFind(Apprenticeship, id);
  const a = await myArtisan(user);
  if (p.artisanId !== a?.id) fail(403, MSG.owner);
  const doc = plain(
    await Apprenticeship.findByIdAndUpdate(id, { $set: body }, { new: true }).lean(),
  );
  return apprOut(doc, a);
}

export async function remove(user, id) {
  const p = await mustFind(Apprenticeship, id);
  if (user.role === 'artisan' && p.artisanId !== (await myArtisan(user))?.id) fail(403, MSG.owner);
  const apps = await Application.find({ apprenticeshipId: toId(id) }, { _id: 1 }).lean();
  await ProgressLog.deleteMany({ applicationId: { $in: apps.map((x) => x._id) } });
  await Application.deleteMany({ apprenticeshipId: toId(id) });
  await Apprenticeship.deleteOne({ _id: toId(id) });
  if (user.role === 'admin')
    await audit(user, 'apprenticeship.remove', 'apprenticeship', p.id, { title: p.title });
  return { id: p.id };
}

export async function applicationsFor(user, id) {
  const p = await mustFind(Apprenticeship, id);
  if (user.role === 'artisan' && p.artisanId !== (await myArtisan(user))?.id) fail(403, MSG.owner);
  const list = plain(
    await Application.find({ apprenticeshipId: toId(id) })
      .sort({ createdAt: 1, _id: 1 })
      .lean(),
  );
  return appsOut(list, user);
}

/** Every learner who applied to one of the artisan's openings, newest message first. */
export async function artisanInbox(user) {
  const me = await myArtisan(user);
  if (!me) return [];
  const mineIds = await Apprenticeship.distinct('_id', { artisanId: toId(me.id) });
  const list = plain(await Application.find({ apprenticeshipId: { $in: mineIds } }).lean());
  return appsOut(list.sort(byLastMessage), user);
}

/** Admin overview: every application, newest first, with the learner, the course and its artisan. */
export async function allApplications(query) {
  const filter = {};
  if (APPLICATION_STATUSES.includes(query.status)) filter.status = query.status;
  if (query.q) {
    const [learners, courses] = await Promise.all([
      User.find(mongoAllWords(query.q, ['name']), { _id: 1 }).lean(),
      Apprenticeship.find(mongoAllWords(query.q, ['title']), { _id: 1 }).lean(),
    ]);
    filter.$or = [
      { learnerId: { $in: learners.map((u) => u._id) } },
      { apprenticeshipId: { $in: courses.map((p) => p._id) } },
    ];
  }
  const { page, limit, skip } = pageParams(query);
  const [list, total] = await Promise.all([
    Application.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Application.countDocuments(filter),
  ]);
  return { items: await appsOut(plain(list)), pagination: paginate(page, limit, total) };
}

// ---- applications --------------------------------------------------------------------------------
export async function apply(user, { apprenticeshipId, motivation }) {
  const p = await mustFind(Apprenticeship, apprenticeshipId);
  if (p.status !== 'open' || new Date(p.deadline) <= new Date())
    fail(409, 'This opening is no longer taking applications.');
  if (await Application.exists({ apprenticeshipId: toId(p.id), learnerId: toId(user.id) }))
    fail(409, 'You have already applied for this opening.');
  const doc = await Application.create({
    apprenticeshipId: toId(p.id),
    learnerId: toId(user.id),
    motivation,
    status: 'applied',
    roadmap: ROADMAP_STEPS.map((s) => ({ ...s, done: false, doneAt: null })),
    certificateCode: null,
  });
  return appOut(plain(doc.toObject()), user);
}

export async function mineAsLearner(user) {
  const list = plain(
    await Application.find({ learnerId: toId(user.id) })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
  );
  return appsOut(list, user);
}

async function ownerApplication(user, id) {
  const a = await findPlain(Application, id);
  const p = a && (await findPlain(Apprenticeship, a.apprenticeshipId));
  const me = await myArtisan(user);
  if (!a || !p || p.artisanId !== me?.id) fail(404, MSG.notFound);
  return { a, p, me };
}
async function learnerApplication(user, id) {
  const a = await findPlain(Application, id);
  if (!a || a.learnerId !== user.id) fail(404, MSG.notFound);
  return a;
}

export async function setStatus(user, id, { status }) {
  const { a } = await ownerApplication(user, id);
  if (!canMoveApplication(a.status, status))
    fail(409, `An application that is ${a.status} cannot become ${status}.`);
  return appOut(
    plain(await Application.findByIdAndUpdate(id, { $set: { status } }, { new: true }).lean()),
    user,
  );
}

// ---- chat between the learner and the artisan ----------------------------------------------------
/** The application, if this user is its learner or the artisan who posted the opening. */
async function chatApplication(user, id) {
  if (user.role === 'artisan') {
    const { a, me } = await ownerApplication(user, id);
    return { a, side: 'artisan', artisanUserId: me.userId };
  }
  const a = await learnerApplication(user, id);
  const p = await findPlain(Apprenticeship, a.apprenticeshipId);
  const artisan = p && (await findPlain(Artisan, p.artisanId));
  return { a, side: 'learner', artisanUserId: artisan?.userId };
}
async function chatOut(a, side, user, artisanUserId) {
  const usersById = await byIds(User, [a.learnerId, artisanUserId]);
  return V.chatView(a, {
    usersById,
    canWrite: canChat(a),
    unread: isChatUnread(a, side, user.id),
  });
}

export async function messages(user, id) {
  const { a, side, artisanUserId } = await chatApplication(user, id);
  return chatOut(a, side, user, artisanUserId);
}

export async function markMessagesRead(user, id) {
  const { side, artisanUserId } = await chatApplication(user, id);
  const doc = await Application.findByIdAndUpdate(
    id,
    { $set: { [`readAt.${side}`]: new Date() } },
    { new: true, timestamps: false },
  ).lean();
  return chatOut(plain(doc), side, user, artisanUserId);
}

export async function sendMessage(user, id, { message }) {
  const { a, side, artisanUserId } = await chatApplication(user, id);
  if (!canChat(a)) fail(409, REVIEW_MSG.chatClosed);
  const at = new Date();
  // The application itself has not changed, so its updatedAt stays.
  const doc = await Application.findByIdAndUpdate(
    id,
    {
      $push: {
        messages: { id: randomUUID(), authorId: toId(user.id), message, createdAt: at },
      },
      $set: { [`readAt.${side}`]: at },
    },
    { new: true, timestamps: false },
  ).lean();
  const out = await chatOut(plain(doc), side, user, artisanUserId);
  notifyMessage(out, side === 'learner' ? artisanUserId : a.learnerId);
  return out;
}

// ---- after the course: the learner's review and the artisan's score ------------------------------
async function reviewCourse(user, { a, p, artisan }, authorRole, fields, twice) {
  await addReview(
    {
      kind: 'course',
      sourceId: a.id,
      authorId: user.id,
      authorRole,
      artisanId: p.artisanId,
      apprenticeshipId: p.id,
      subjectId: authorRole === 'artisan' ? a.learnerId : artisan.userId,
      about: { en: p.title },
      ...fields,
    },
    twice,
  );
  return appOut(a, user);
}

/** The learner reviews the course and its artisan (public). */
export async function review(user, id, body) {
  const a = await learnerApplication(user, id);
  if (a.status !== 'completed') fail(409, REVIEW_MSG.notCompleted);
  const p = await mustFind(Apprenticeship, a.apprenticeshipId);
  const artisan = await mustFind(Artisan, p.artisanId);
  return reviewCourse(user, { a, p, artisan }, 'learner', reviewFields(body));
}

/** The artisan scores how well the learner did. */
export async function score(user, id, body) {
  const { a, p, me } = await ownerApplication(user, id);
  if (a.status !== 'completed') fail(409, REVIEW_MSG.notScorable);
  const fields = scoreFields(body);
  return reviewCourse(user, { a, p, artisan: me }, 'artisan', fields, REVIEW_MSG.scoredTwice);
}

export async function complete(user, id) {
  const { a, p, me } = await ownerApplication(user, id);
  if (a.status !== 'accepted') fail(409, 'Only accepted apprentices can be marked complete.');
  let code;
  do code = certCode();
  while (await Certificate.exists({ code }));
  const learner = await findPlain(User, a.learnerId);
  const cert = await Certificate.create({
    code,
    applicationId: toId(a.id),
    learnerName: learner?.name || '',
    artisanName: me?.name || '',
    craftType: p.craftType,
    apprenticeshipTitle: p.title,
    durationWeeks: p.durationWeeks,
    issuedAt: new Date(),
  });
  const updated = plain(
    await Application.findByIdAndUpdate(
      id,
      { $set: { status: 'completed', certificateCode: code } },
      { new: true },
    ).lean(),
  );
  return {
    application: await appOut(updated, user),
    certificate: V.certificateView(plain(cert.toObject())),
  };
}

export async function setStep(user, id, stepId, { done }) {
  const a = await learnerApplication(user, id);
  const step = a.roadmap.find((s) => s.id === stepId) || fail(404, MSG.notFound);
  if (a.status !== 'accepted') fail(409, 'The roadmap opens once you are accepted.');
  const doc = await Application.findOneAndUpdate(
    { _id: toId(id), 'roadmap.id': step.id },
    { $set: { 'roadmap.$.done': done, 'roadmap.$.doneAt': done ? new Date() : null } },
    { new: true },
  ).lean();
  return appOut(plain(doc), user);
}

export async function progress(user, id) {
  if (user.role === 'learner') await learnerApplication(user, id);
  else await ownerApplication(user, id);
  const list = plain(
    await ProgressLog.find({ applicationId: toId(id) })
      .sort({ createdAt: 1, _id: 1 })
      .lean(),
  );
  return list.map(V.progressView);
}

export async function addProgress(user, id, { note, photoUrl }) {
  const a = await learnerApplication(user, id);
  if (a.status !== 'accepted') fail(409, 'You can log progress while your apprenticeship runs.');
  const doc = await ProgressLog.create({
    applicationId: toId(a.id),
    note,
    photoUrl: photoUrl || null,
  });
  return V.progressView(plain(doc.toObject()));
}

export async function certificate(code) {
  const c = await Certificate.findOne({ code: String(code).toUpperCase() }).lean();
  if (!c) fail(404, 'No certificate has this code.');
  return V.certificateView(plain(c));
}
