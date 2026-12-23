// Artisans and crafts (the gallery). SDG 8.
import { Application, Apprenticeship, Artisan, Craft, Story } from '../models/index.js';
import { AREA_ROLE, CRAFT_TYPES } from '../../../shared/constants.js';
import { VERIFY_MSG } from '../../../shared/rules.js';
import { similarPieces } from '../../../shared/similar.js';
import { NEAR_ERROR, geoPoint, mapRows, parseLatLng } from '../../../shared/geo.js';
import {
  SUGGEST_SCOPES,
  SUGGEST_SCOPE_ERROR,
  buildIndex,
  suggest,
  suggestEntries,
} from '../../../shared/suggest.js';
import { fail, MSG, plain, toId } from '../utils/http.js';
import {
  V,
  artisanCounts,
  artisanOut,
  artisanOwnerOut,
  audit,
  byIds,
  ensureArtisanProfile,
  findPlain,
  mustFind,
  myArtisan,
  pagedAggregate,
  PUBLIC_CRAFT,
} from './common.js';
import { publicReviews } from './reviewService.js';

const has = (v) => v !== undefined && v !== '';

export async function listArtisans(query) {
  const match = {};
  if (has(query.craftType)) match.craftType = query.craftType;
  if (has(query.district)) match.district = query.district;
  const sort =
    query.sort === 'experience'
      ? { yearsOfPractice: -1 }
      : query.sort === 'newest'
        ? { createdAt: -1 }
        : { name: 1 };
  const page = await pagedAggregate(Artisan, {
    match,
    q: query.q,
    qFields: ['name', 'village', 'district', 'bio.en'],
    sort,
    query,
  });
  const counts = await artisanCounts(page.items.map((a) => a.id));
  return {
    items: page.items.map((a) => V.artisanView(a, counts(a.id))),
    pagination: page.pagination,
  };
}

export async function featuredArtisans() {
  const list = plain(
    await Artisan.find({ featured: true }).sort({ name: 1, _id: 1 }).limit(6).lean(),
  );
  const counts = await artisanCounts(list.map((a) => a.id));
  return list.map((a) => V.artisanView(a, counts(a.id)));
}

export async function myProfile(user) {
  return artisanOwnerOut(await ensureArtisanProfile(user));
}

export async function updateMyProfile(user, patch) {
  const a = await ensureArtisanProfile(user);
  const set = { ...patch };
  if ('village' in patch || 'district' in patch)
    set.location = geoPoint(patch.village ?? a.village, patch.district ?? a.district);
  const doc = plain(await Artisan.findByIdAndUpdate(a.id, { $set: set }, { new: true }).lean());
  return artisanOwnerOut(doc);
}

/** An artisan asks to be verified. An admin decides (adminService.decideVerification). */
export async function requestVerification(user, { idType, idNumber, note }) {
  const a = await ensureArtisanProfile(user);
  const status = a.verifyStatus || 'none';
  if (status === 'pending') fail(409, VERIFY_MSG.pending);
  if (status === 'verified') fail(409, VERIFY_MSG.verified);
  const doc = plain(
    await Artisan.findByIdAndUpdate(
      a.id,
      {
        $set: {
          verifyStatus: 'pending',
          verifyIdType: idType,
          verifyIdNumber: idNumber,
          verifyNote: note ?? null,
          verifyReason: null,
          verifySubmittedAt: new Date(),
          verifyDecidedAt: null,
          verifyDecidedBy: null,
        },
      },
      { new: true },
    ).lean(),
  );
  return artisanOwnerOut(doc);
}

/** Every artisan with a known place, for the map (name order). */
export async function artisanMap() {
  const list = plain(await Artisan.find({ location: { $ne: null } }).lean());
  const counts = await artisanCounts(list.map((a) => a.id));
  return mapRows(list, (a) => V.artisanView(a, counts(a.id)));
}

/** Nearest artisans: the 2dsphere index finds them ($geoNear); Haversine gives the km. */
export async function artisansNear({ lat, lng, limit }) {
  const from = parseLatLng(lat, lng);
  if (!from) fail(422, MSG.invalid, { errors: NEAR_ERROR });
  const max = Math.min(Math.max(Number(limit) || 12, 1), 50);
  await Artisan.init();
  const near = plain(
    await Artisan.aggregate([
      {
        $geoNear: {
          near: { type: 'Point', coordinates: [from.lng, from.lat] },
          distanceField: 'metres',
          spherical: true,
        },
      },
      { $limit: max + 10 },
    ]),
  );
  const counts = await artisanCounts(near.map((a) => a.id));
  return mapRows(near, (a) => V.artisanView(a, counts(a.id)), from, max);
}

export async function getArtisan(id) {
  const a = await mustFind(Artisan, id);
  const [crafts, stories, appr, reviews] = await Promise.all([
    Craft.find({ artisanId: toId(a.id), ...PUBLIC_CRAFT })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
    Story.find({ artisanId: toId(a.id), status: 'approved' })
      .sort({ approvedAt: -1, _id: -1 })
      .lean(),
    Apprenticeship.find({ artisanId: toId(a.id), status: 'open' })
      .sort({ deadline: 1, _id: 1 })
      .lean(),
    publicReviews({ artisanId: toId(a.id) }),
  ]);
  const apprIds = appr.map((p) => p._id);
  const appCounts = await Application.aggregate([
    { $match: { apprenticeshipId: { $in: apprIds } } },
    { $group: { _id: '$apprenticeshipId', n: { $sum: 1 } } },
  ]);
  const ac = Object.fromEntries(appCounts.map((x) => [String(x._id), x.n]));
  return {
    ...(await artisanOut(a)),
    crafts: plain(crafts).map((c) => V.craftView(c, a)),
    stories: plain(stories).map((s) => V.archiveItem(s, a)),
    apprenticeships: plain(appr).map((p) => V.apprenticeshipView(p, a, ac[p.id] || 0)),
    reviews,
  };
}

// ---- crafts --------------------------------------------------------------------------------------
export const craftTypes = () => CRAFT_TYPES;

export async function listCrafts(query) {
  const match = { ...PUBLIC_CRAFT };
  if (has(query.craftType)) match.craftType = query.craftType;
  const after = [];
  if (has(query.district)) after.push({ $match: { 'artisanDoc.district': query.district } });
  const min = has(query.minPrice) ? Number(query.minPrice) : NaN;
  const max = has(query.maxPrice) ? Number(query.maxPrice) : NaN;
  if (!Number.isNaN(min)) match.priceMax = { $ne: null, $gte: min };
  if (!Number.isNaN(max)) match.priceMin = { $ne: null, $lte: max };
  const sorts = {
    oldest: { createdAt: 1 },
    'price-asc': { _pMin: 1 },
    'price-desc': { _pMax: -1 },
    title: { 'title.en': 1 },
  };
  after.push({
    $addFields: { _pMin: { $ifNull: ['$priceMin', 1e12] }, _pMax: { $ifNull: ['$priceMax', -1] } },
  });
  const page = await pagedAggregate(Craft, {
    match,
    lookupArtisan: true,
    after,
    q: query.q,
    qFields: ['title.en', 'title.kn', 'title.hi', 'description.en', 'materials', 'artisanDoc.name'],
    sort: sorts[query.sort] || { createdAt: -1 },
    query,
  });
  return {
    items: page.items.map((c) => V.craftView(c, c.artisanDoc)),
    pagination: page.pagination,
  };
}

export async function myCrafts(user) {
  const a = await myArtisan(user);
  if (!a) return [];
  const list = plain(
    await Craft.find({ artisanId: toId(a.id) })
      .sort({ createdAt: -1, _id: -1 })
      .lean(),
  );
  return list.map((c) => V.craftView(c, a));
}

export async function createCraft(user, body) {
  const a = await ensureArtisanProfile(user);
  const doc = await Craft.create({
    materials: [],
    priceMin: null,
    priceMax: null,
    imageUrl: null,
    ...body,
    artisanId: toId(a.id),
    seed: `work-${Date.now().toString(16).slice(-6)}`,
    reviewStatus: 'pending',
    reviewNote: null,
  });
  return V.craftView(plain(doc.toObject()), a);
}

const isGalleryReviewer = (user) => ['admin', AREA_ROLE.gallery].includes(user?.role);

/** A piece waiting for review is shown only to its artisan and to gallery reviewers. */
export async function getCraft(id, user = null) {
  const c = await mustFind(Craft, id);
  const a = await findPlain(Artisan, c.artisanId);
  const approved = (c.reviewStatus || 'approved') === 'approved';
  if (!approved && !isGalleryReviewer(user) && !(user && a?.userId === user.id))
    fail(404, MSG.notFound);
  return V.craftView(c, a);
}

/** Up to 4 approved pieces most like an approved piece (TF-IDF + cosine, shared/similar.js). */
export async function similarCrafts(id) {
  const c = await mustFind(Craft, id);
  if ((c.reviewStatus || 'approved') !== 'approved') fail(404, MSG.notFound);
  const pool = plain(await Craft.find(PUBLIC_CRAFT).lean());
  const found = similarPieces(c, pool);
  const artisans = await byIds(
    Artisan,
    found.map((r) => r.craft.artisanId),
  );
  return found.map((r) => ({
    craft: V.craftView(r.craft, artisans[r.craft.artisanId]),
    score: r.score,
    because: r.because,
  }));
}

/** Search-box suggestions from public data (trie prefix search + edit distance). */
export async function suggestSearch({ q, scope = 'gallery' }) {
  if (!SUGGEST_SCOPES.includes(scope)) fail(422, MSG.invalid, { errors: SUGGEST_SCOPE_ERROR });
  const [crafts, stories, artisans] = await Promise.all([
    scope === 'gallery'
      ? Craft.find(PUBLIC_CRAFT, { title: 1, materials: 1, artisanId: 1 }).lean()
      : [],
    scope === 'archive'
      ? Story.find({ status: 'approved' }, { title: 1, tags: 1, artisanId: 1 }).lean()
      : [],
    Artisan.find({}, { name: 1 }).lean(),
  ]);
  return suggest(buildIndex(suggestEntries(scope, plain({ crafts, stories, artisans }))), q);
}

export async function updateCraft(user, id, body) {
  const c = await mustFind(Craft, id);
  const a = await myArtisan(user);
  if (c.artisanId !== a?.id) fail(403, MSG.owner);
  const merged = { ...c, ...body };
  if (
    typeof merged.priceMin === 'number' &&
    typeof merged.priceMax === 'number' &&
    merged.priceMax < merged.priceMin
  )
    fail(422, MSG.invalid, {
      errors: { priceMax: 'The highest price must be at least the lowest price.' },
    });
  // Any change goes back to the gallery reviewer before it is public again.
  const set = { ...body, reviewStatus: 'pending', reviewNote: null };
  const doc = plain(await Craft.findByIdAndUpdate(id, { $set: set }, { new: true }).lean());
  return V.craftView(doc, a);
}

// ---- gallery review ------------------------------------------------------------------------------
export async function galleryQueue(query) {
  const page = await pagedAggregate(Craft, {
    match: { reviewStatus: 'pending' },
    lookupArtisan: true,
    sort: { updatedAt: 1 },
    query,
  });
  return {
    items: page.items.map((c) => V.craftView(c, c.artisanDoc)),
    pagination: page.pagination,
  };
}

async function decideCraft(user, id, status, note) {
  const c = await mustFind(Craft, id);
  if (c.reviewStatus !== 'pending')
    fail(409, 'Only pieces waiting for review can be approved or sent back.');
  const doc = plain(
    await Craft.findByIdAndUpdate(
      id,
      {
        $set: {
          reviewStatus: status,
          reviewNote: note,
          reviewedBy: toId(user.id),
          reviewedAt: new Date(),
        },
      },
      { new: true },
    ).lean(),
  );
  await audit(user, status === 'approved' ? 'craft.approve' : 'craft.reject', 'craft', c.id, {
    title: c.title.en,
  });
  return V.craftView(doc, await findPlain(Artisan, c.artisanId));
}
export const approveCraft = (user, id) => decideCraft(user, id, 'approved', null);
export const rejectCraft = (user, id, { note }) => decideCraft(user, id, 'rejected', note);

export async function deleteCraft(user, id) {
  const c = await mustFind(Craft, id);
  if (user.role === 'artisan' && c.artisanId !== (await myArtisan(user))?.id) fail(403, MSG.owner);
  await Craft.deleteOne({ _id: toId(id) });
  if (user.role === 'admin')
    await audit(user, 'craft.remove', 'craft', c.id, { title: c.title.en });
  return { id: c.id };
}
