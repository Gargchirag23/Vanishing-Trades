// Serializers from plain stored records (ids as strings, dates as ISO strings) to API shapes.
// Both the mock and the server call these, so response shapes cannot drift apart.
import { ratingFrom } from './reviews.js';

const iso = (d) => (d == null ? null : d instanceof Date ? d.toISOString() : String(d));
const seg = (s) => ({ id: s.id, start: s.start ?? null, end: s.end ?? null, text: s.text });
const loc = (l) => {
  const out = { en: l?.en ?? '' };
  if (l?.kn) out.kn = l.kn;
  if (l?.hi) out.hi = l.hi;
  return out;
};

export const userView = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  active: u.active !== false,
  preferredLang: u.preferredLang || 'en',
  createdAt: iso(u.createdAt),
});

export const publicUser = (u) =>
  u ? { id: u.id, name: u.name } : { id: null, name: 'Former member' };

/** True once an admin has checked the artisan's proof. The only verification fact shown publicly. */
export const isVerified = (a) => a?.verifyStatus === 'verified';

export const artisanRef = (a) =>
  a
    ? {
        id: a.id,
        name: a.name,
        village: a.village,
        district: a.district,
        craftType: a.craftType,
        verified: isVerified(a),
      }
    : null;

export const artisanView = (a, counts = {}) => ({
  id: a.id,
  userId: a.userId,
  name: a.name,
  craftType: a.craftType,
  village: a.village,
  district: a.district,
  bio: loc(a.bio),
  yearsOfPractice: a.yearsOfPractice ?? 0,
  languages: a.languages || [],
  avatarUrl: a.avatarUrl ?? null,
  seed: a.seed,
  featured: Boolean(a.featured),
  verified: isVerified(a),
  verifiedAt: isVerified(a) ? iso(a.verifyDecidedAt) : null,
  worksCount: counts.worksCount ?? 0,
  storiesCount: counts.storiesCount ?? 0,
  rating: counts.rating ?? ratingFrom(),
  createdAt: iso(a.createdAt),
  updatedAt: iso(a.updatedAt),
});

/** The private side of verification: only the artisan themself and admins ever receive this. */
export const verificationView = (a) => ({
  status: a.verifyStatus || 'none',
  idType: a.verifyIdType ?? null,
  idNumber: a.verifyIdNumber ?? null,
  note: a.verifyNote ?? null,
  reason: a.verifyReason ?? null,
  submittedAt: iso(a.verifySubmittedAt),
  decidedAt: iso(a.verifyDecidedAt),
});

/** What an artisan sees of their own profile: the public view plus their verification request. */
export const artisanOwnerView = (a, counts = {}) => ({
  ...artisanView(a, counts),
  verification: verificationView(a),
});

/** One row of the admin's verification queue. */
export const verificationItem = (a, decidedBy) => ({
  artisan: {
    id: a.id,
    name: a.name,
    craftType: a.craftType,
    village: a.village,
    district: a.district,
    yearsOfPractice: a.yearsOfPractice ?? 0,
  },
  ...verificationView(a),
  decidedBy: a.verifyDecidedBy ? publicUser(decidedBy) : null,
});

export const craftView = (c, artisan) => ({
  id: c.id,
  artisanId: c.artisanId,
  artisan: artisanRef(artisan),
  title: loc(c.title),
  craftType: c.craftType,
  description: loc(c.description),
  materials: c.materials || [],
  priceMin: c.priceMin ?? null,
  priceMax: c.priceMax ?? null,
  imageUrl: c.imageUrl ?? null,
  seed: c.seed,
  reviewStatus: c.reviewStatus || 'approved',
  reviewNote: c.reviewNote ?? null,
  reviewedAt: iso(c.reviewedAt),
  createdAt: iso(c.createdAt),
  updatedAt: iso(c.updatedAt),
});

export const storyView = (s, artisan) => ({
  id: s.id,
  artisanId: s.artisanId,
  artisan: artisanRef(artisan),
  title: s.title,
  language: s.language,
  craftType: s.craftType,
  text: s.text || '',
  audioUrl: s.audioUrl ?? null,
  audioIsSample: Boolean(s.audioIsSample),
  durationSec: s.durationSec ?? null,
  transcript: (s.transcript || []).map(seg),
  translation: (s.translation || []).map(seg),
  summary: { en: s.summary?.en || '' },
  tags: s.tags || [],
  ai: s.ai
    ? {
        provider: s.ai.provider,
        isSample: Boolean(s.ai.isSample),
        processedAt: iso(s.ai.processedAt),
      }
    : null,
  status: s.status,
  reviewNote: s.reviewNote ?? null,
  submittedAt: iso(s.submittedAt),
  approvedAt: iso(s.approvedAt),
  plays: s.plays || 0,
  createdAt: iso(s.createdAt),
  updatedAt: iso(s.updatedAt),
});

export const archiveDetail = (s, artisan) => {
  const v = storyView(s, artisan);
  delete v.reviewNote;
  return v;
};

export const archiveItem = (s, artisan) => {
  const v = archiveDetail(s, artisan);
  delete v.text;
  delete v.transcript;
  delete v.translation;
  return v;
};

export const reviewView = (r, author) => ({
  id: r.id,
  kind: r.kind,
  author: publicUser(author),
  authorRole: r.authorRole,
  rating: r.rating,
  scores: r.scores
    ? {
        technique: r.scores.technique,
        effort: r.scores.effort,
        reliability: r.scores.reliability,
      }
    : null,
  comment: r.comment || '',
  about: r.about ? loc(r.about) : null,
  createdAt: iso(r.createdAt),
});
const reviewBy = (reviews, role, usersById) => {
  const r = reviews.find((x) => x.authorRole === role);
  return r ? reviewView(r, usersById[r.authorId]) : null;
};

export const enquiryView = (
  e,
  { buyer, artisan, craft, usersById, unread = false, reviews = [], buyerRating },
) => ({
  id: e.id,
  buyer: publicUser(buyer),
  artisan: artisanRef(artisan),
  craft: craft ? { id: craft.id, title: loc(craft.title) } : null,
  subject: e.subject,
  message: e.message,
  status: e.status,
  unread: Boolean(unread),
  replies: (e.replies || []).map((r) => {
    const author = usersById[r.authorId];
    return {
      id: r.id,
      author: publicUser(author),
      authorRole:
        r.authorId === buyer?.id
          ? 'buyer'
          : r.authorId === artisan?.userId
            ? 'artisan'
            : author?.role || 'admin',
      message: r.message,
      createdAt: iso(r.createdAt),
    };
  }),
  soldAt: iso(e.soldAt),
  reviews: {
    buyer: reviewBy(reviews, 'buyer', usersById),
    artisan: reviewBy(reviews, 'artisan', usersById),
  },
  buyerRating: buyerRating ?? ratingFrom(),
  createdAt: iso(e.createdAt),
  updatedAt: iso(e.updatedAt),
});

export const apprenticeshipView = (p, artisan, applicationsCount = 0) => ({
  id: p.id,
  artisanId: p.artisanId,
  artisan: artisanRef(artisan),
  title: p.title,
  craftType: p.craftType,
  description: p.description,
  seats: p.seats,
  durationWeeks: p.durationWeeks,
  stipend: p.stipend ?? null,
  location: p.location,
  deadline: iso(p.deadline),
  status: p.status,
  applicationsCount,
  createdAt: iso(p.createdAt),
  updatedAt: iso(p.updatedAt),
});

export const applicationView = (
  a,
  { apprenticeship, artisan, learner, usersById = {}, unread = false, reviews = [], learnerScore },
) => ({
  id: a.id,
  apprenticeshipId: a.apprenticeshipId,
  apprenticeship: apprenticeship
    ? {
        id: apprenticeship.id,
        title: apprenticeship.title,
        craftType: apprenticeship.craftType,
        artisanId: artisan?.id ?? null,
        artisanName: artisan?.name || '',
        durationWeeks: apprenticeship.durationWeeks,
      }
    : null,
  learner: publicUser(learner),
  motivation: a.motivation,
  status: a.status,
  roadmap: (a.roadmap || []).map((s) => ({
    id: s.id,
    key: s.key,
    done: Boolean(s.done),
    doneAt: iso(s.doneAt),
  })),
  certificateCode: a.certificateCode ?? null,
  messagesCount: (a.messages || []).length,
  unread: Boolean(unread),
  review: reviewBy(reviews, 'learner', usersById),
  score: reviewBy(reviews, 'artisan', usersById),
  learnerScore: learnerScore ?? ratingFrom(),
  createdAt: iso(a.createdAt),
  updatedAt: iso(a.updatedAt),
});

/** The learner-artisan chat of one application. Only those two people ever receive it. */
export const chatView = (a, { usersById, unread = false, canWrite = true }) => ({
  applicationId: a.id,
  canWrite,
  unread: Boolean(unread),
  messages: (a.messages || []).map((m) => ({
    id: m.id,
    author: publicUser(usersById[m.authorId]),
    authorRole: m.authorId === a.learnerId ? 'learner' : 'artisan',
    message: m.message,
    createdAt: iso(m.createdAt),
  })),
});

export const progressView = (p) => ({
  id: p.id,
  applicationId: p.applicationId,
  note: p.note,
  photoUrl: p.photoUrl ?? null,
  createdAt: iso(p.createdAt),
});

export const certificateView = (c) => ({
  code: c.code,
  learnerName: c.learnerName,
  artisanName: c.artisanName,
  craftType: c.craftType,
  apprenticeshipTitle: c.apprenticeshipTitle,
  durationWeeks: c.durationWeeks,
  issuedAt: iso(c.issuedAt),
});

export const flagView = (f, { reporter, targetLabel }) => ({
  id: f.id,
  targetType: f.targetType,
  targetId: f.targetId,
  targetLabel: targetLabel ?? null,
  reason: f.reason,
  reporter: publicUser(reporter),
  status: f.status,
  resolution: f.resolution ?? null,
  resolvedAt: iso(f.resolvedAt),
  createdAt: iso(f.createdAt),
});

export const auditView = (a, actor) => ({
  id: a.id,
  actor: publicUser(actor),
  action: a.action,
  targetType: a.targetType,
  targetId: a.targetId,
  details: a.details || {},
  createdAt: iso(a.createdAt),
});
