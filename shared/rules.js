// Lifecycle rules and small pure helpers shared by the mock and the server.
import { AREA_ROLE, CERT_ALPHABET, REVIEW_AREAS } from './constants.js';

/** The review areas a role may work in: the admin all of them, a reviewer its own, others none. */
export const reviewAreasFor = (role) =>
  role === 'admin' ? [...REVIEW_AREAS] : REVIEW_AREAS.filter((a) => AREA_ROLE[a] === role);

export const STORY_EDITABLE = ['draft', 'rejected'];

const APPLICATION_MOVES = {
  applied: ['shortlisted', 'accepted', 'rejected'],
  shortlisted: ['accepted', 'rejected'],
};
export const canMoveApplication = (from, to) => (APPLICATION_MOVES[from] || []).includes(to);

/** Generate a certificate code VT-XXXX-XXXX. `rand` returns [0,1). */
export function certCode(rand = Math.random) {
  const pick = () => CERT_ALPHABET[Math.floor(rand() * CERT_ALPHABET.length)];
  const block = () => Array.from({ length: 4 }, pick).join('');
  return `VT-${block()}-${block()}`;
}
export const CERT_RE =
  /^VT-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;

/** Segment ids are reassigned seg-1..n on every write. */
export const normaliseSegments = (segs = []) =>
  segs.map((s, i) => ({
    id: `seg-${i + 1}`,
    start: typeof s.start === 'number' ? s.start : null,
    end: typeof s.end === 'number' ? s.end : null,
    text: s.text,
  }));

// Same layout as a Mongo ObjectId: 4-byte time, 5-byte process random, 3-byte counter, so ids
// made later always sort after earlier ones (the tie-break rule depends on it).
const PROCESS_RANDOM = Array.from({ length: 10 }, () =>
  Math.floor(Math.random() * 16).toString(16),
).join('');
let counter = Math.floor(Math.random() * 0xffff);
/** A new id that looks like a Mongo ObjectId and increases monotonically. */
export function newId() {
  const ts = Math.floor(Date.now() / 1000)
    .toString(16)
    .padStart(8, '0');
  counter = (counter + 1) % 0xffffff;
  return ts + PROCESS_RANDOM + counter.toString(16).padStart(6, '0');
}

/** Messages for the artisan verification flow (same text from the mock and the server). */
export const VERIFY_MSG = {
  pending: 'Your request is already waiting for an admin.',
  verified: 'Your profile is already verified.',
  nothingToDecide: 'There is no verification to decide for this artisan.',
};
export const VERIFY_LISTS = ['pending', 'verified', 'rejected', 'all'];
/** What an admin decision does to a status, or null when it is not allowed. */
export function verifyDecision(from, action) {
  if (action === 'approve') return from === 'pending' ? 'verified' : null;
  if (action === 'reject') return from === 'pending' || from === 'verified' ? 'rejected' : null;
  return null;
}
export const verifyAuditAction = (from, action) =>
  action === 'approve'
    ? 'artisan.verify'
    : from === 'verified'
      ? 'artisan.unverify'
      : 'artisan.verify_reject';

/** Which side of an enquiry a user is on: 'buyer', 'artisan', or null (admin / outsider). */
export const enquirySide = (e, userId, artisanUserId) =>
  String(e.buyerId) === String(userId)
    ? 'buyer'
    : artisanUserId && String(artisanUserId) === String(userId)
      ? 'artisan'
      : null;

/** Which side of an application a user is on: 'learner', 'artisan', or null (admin / outsider). */
export const applicationSide = (a, userId, artisanUserId) =>
  String(a.learnerId) === String(userId)
    ? 'learner'
    : artisanUserId && String(artisanUserId) === String(userId)
      ? 'artisan'
      : null;

/** The chat stays open for the whole apprenticeship and after it, but not once declined. */
export const canChat = (a) => a.status !== 'rejected';

/** True when the other side sent the last message and this side has not read it since. */
export function isChatUnread(a, side, userId) {
  const last = (a.messages || []).at(-1);
  if (!side || !last || String(last.authorId) === String(userId)) return false;
  const readAt = a.readAt?.[side];
  return !readAt || new Date(readAt).getTime() < new Date(last.createdAt).getTime();
}

/** Applications with the newest message (or, with none, the newest application) first. */
export const byLastMessage = (x, y) => {
  const at = (a) => new Date((a.messages || []).at(-1)?.createdAt || a.createdAt).getTime();
  return at(y) - at(x) || (x.id < y.id ? 1 : -1);
};

/** True when the other side wrote last and this side has not read it since. */
export function isUnread(e, side, userId) {
  if (!side) return false;
  const last = (e.replies || []).at(-1);
  if (String(last ? last.authorId : e.buyerId) === String(userId)) return false;
  const lastAt = new Date(last ? last.createdAt : e.createdAt).getTime();
  const readAt = e.readAt?.[side];
  return !readAt || new Date(readAt).getTime() < lastAt;
}
