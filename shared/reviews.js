// Reviews and learner scores: rules and messages shared by the browser mock and the server.
//
// A review is written once per side after a deal is done:
//   purchase  an enquiry the artisan marked as sold: buyer -> artisan, artisan -> buyer
//   course    a completed apprenticeship: learner -> artisan, artisan -> learner (a score)
// Reviews OF an artisan are public. What an artisan writes about a buyer or a learner is only
// shown to that person and to artisans dealing with them.

export const SCORE_FIELDS = ['technique', 'effort', 'reliability'];
export const MAX_PUBLIC_REVIEWS = 20;

export const REVIEW_MSG = {
  notSold: 'You can review once the artisan marks this enquiry as sold.',
  notCompleted: 'You can review once the apprenticeship is complete.',
  notScorable: 'You can score a learner once the apprenticeship is complete.',
  twice: 'You have already reviewed this.',
  scoredTwice: 'You have already scored this learner.',
  soldLocked: 'This sale already has a review, so it cannot be undone.',
  chatClosed: 'This application was declined, so the chat is closed.',
};

const oneDecimal = (n) => Math.round(n * 10) / 10;

/** Average and count from a sum of ratings: { average: 4.3 | null, count }. */
export const ratingFrom = (sum = 0, count = 0) => ({
  average: count ? oneDecimal(sum / count) : null,
  count,
});
export const ratingOf = (reviews) =>
  ratingFrom(
    reviews.reduce((n, r) => n + r.rating, 0),
    reviews.length,
  );

/** A learner's overall mark: the average of the three marks, to one decimal. */
export const scoreRating = (scores) =>
  oneDecimal(SCORE_FIELDS.reduce((n, k) => n + scores[k], 0) / SCORE_FIELDS.length);

/** Everything a stored review holds except ids and dates. */
export const reviewFields = ({ rating, comment }) => ({
  rating,
  scores: null,
  comment: comment || '',
});
export const scoreFields = ({ technique, effort, reliability, comment }) => {
  const scores = { technique, effort, reliability };
  return { rating: scoreRating(scores), scores, comment: comment || '' };
};
/** What a report about something is called in the report reviewer's list. */
export const flagLabel = (type, target) => {
  if (type === 'story') return target.title ?? null;
  if (type === 'craft') return target.title?.en ?? null;
  if (type === 'review') return target.comment || `${target.rating} / 5`;
  return target.name ?? null;
};
