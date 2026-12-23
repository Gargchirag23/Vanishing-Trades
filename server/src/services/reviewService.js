// Reviews after a sale or a completed course, and artisans' scores for learners.
// The enquiry and learning services decide who may write one; this file stores and reads them.
import { Review, User } from '../models/index.js';
import { MAX_PUBLIC_REVIEWS, REVIEW_MSG } from '../../../shared/reviews.js';
import { fail, plain, toId } from '../utils/http.js';
import { PUBLIC_REVIEW, V, byIds } from './common.js';

/** Save a review. The unique index allows one per side, even for two requests at once. */
export async function addReview(review, twice = REVIEW_MSG.twice) {
  await Review.init(); // on a cold start, wait until that index exists
  try {
    return plain((await Review.create(review)).toObject());
  } catch (err) {
    if (err?.code === 11000) fail(409, twice);
    throw err;
  }
}

/** Reviews written about these enquiries or applications: a lookup by their id. */
export async function reviewsBySource(ids) {
  const list = plain(await Review.find({ sourceId: { $in: ids.map(toId) } }).lean());
  return (id) => list.filter((r) => r.sourceId === id);
}

/** The newest reviews of an artisan or a course, for everyone to read. */
export async function publicReviews(match) {
  const list = plain(
    await Review.find({ ...match, ...PUBLIC_REVIEW })
      .sort({ createdAt: -1, _id: -1 })
      .limit(MAX_PUBLIC_REVIEWS)
      .lean(),
  );
  const authors = await byIds(
    User,
    list.map((r) => r.authorId),
  );
  return list.map((r) => V.reviewView(r, authors[r.authorId]));
}
