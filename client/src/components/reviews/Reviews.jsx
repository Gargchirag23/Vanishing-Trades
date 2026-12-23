import { useTranslation } from 'react-i18next';
import { useForm } from '../../hooks/useForm.js';
import { schemas } from '../../../../shared/validation.js';
import { SCORE_FIELDS } from '../../../../shared/reviews.js';
import { localize } from '../../i18n/index.js';
import { formatDate, formatNumber } from '../../lib/format.js';
import { FormErrors, FormField } from '../ui/Form.jsx';
import StampButton from '../ui/StampButton.jsx';
import Stars, { RatingLine, StarInput } from '../ui/Stars.jsx';
import ReportButton from '../ReportButton.jsx';
import s from './Reviews.module.css';

/** One written review or score. */
export function ReviewCard({ review, title }) {
  const { t, i18n } = useTranslation();
  return (
    <div className={s.card}>
      <p className={s.cardTitle}>{title || review.author?.name}</p>
      <p className={s.meta}>
        <Stars value={review.rating} />
        <strong>{formatNumber(review.rating, i18n.language)}</strong>
        <span className="muted">{formatDate(review.createdAt, i18n.language)}</span>
      </p>
      {review.scores && (
        <dl className={s.scores}>
          {SCORE_FIELDS.map((k) => (
            <div key={k}>
              <dt>{t(`score.${k}`)}</dt>
              <dd>
                <Stars value={review.scores[k]} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {review.comment && <p className={s.words}>{review.comment}</p>}
    </div>
  );
}

/** What buyers and learners said: on the artisan's page and on a course page. */
export function ReviewList({ reviews = [], rating, id }) {
  const { t, i18n } = useTranslation();
  return (
    <section aria-labelledby={id} className={s.section}>
      <h2 id={id} className="ink">
        {t('feedback.title')}
      </h2>
      {reviews.length === 0 ? (
        <p className="muted">{t('feedback.none')}</p>
      ) : (
        <>
          <p>
            <RatingLine rating={rating} />
          </p>
          <ul className={s.list}>
            {reviews.map((r) => (
              <li key={r.id}>
                <ReviewCard review={r} />
                {r.about && (
                  <p className={s.about}>
                    {t(r.kind === 'course' ? 'feedback.course' : 'feedback.bought', {
                      title: localize(r.about, i18n.language),
                    })}
                  </p>
                )}
                <ReportButton targetType="review" targetId={r.id} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Comment({ form }) {
  const { t } = useTranslation();
  return (
    <FormField
      label={t('feedback.comment')}
      error={form.errors.comment}
      count={form.values.comment.length}
      max={600}
    >
      <textarea rows={3} {...form.bind('comment')} />
    </FormField>
  );
}

/** Stars and a few words. onSend(values) saves; the parent then shows the review instead. */
export function ReviewForm({ title, note, onSend }) {
  const { t } = useTranslation();
  const form = useForm({ rating: null, comment: '' }, { schema: schemas.review });
  return (
    <form
      noValidate
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        form.submit(onSend);
      }}
    >
      <h3 className={s.formTitle}>{title}</h3>
      <p className={s.note}>{note}</p>
      <FormErrors message={form.message} />
      <StarInput
        label={t('feedback.rate')}
        value={form.values.rating}
        onChange={(n) => form.set('rating', n)}
        error={form.errors.rating}
      />
      <Comment form={form} />
      <StampButton type="submit" size="sm" busy={form.submitting}>
        {t('feedback.send')}
      </StampButton>
    </form>
  );
}

/** The artisan marks how well a learner did: three marks and a few words. */
export function ScoreForm({ name, onSend }) {
  const { t } = useTranslation();
  const form = useForm(
    { technique: null, effort: null, reliability: null, comment: '' },
    { schema: schemas.score },
  );
  return (
    <form
      noValidate
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        form.submit(onSend);
      }}
    >
      <h3 className={s.formTitle}>{t('score.title', { name })}</h3>
      <p className={s.note}>{t('score.note', { name })}</p>
      <FormErrors message={form.message} />
      <div className={s.marks}>
        {SCORE_FIELDS.map((k) => (
          <StarInput
            key={k}
            label={t(`score.${k}`)}
            value={form.values[k]}
            onChange={(n) => form.set(k, n)}
            error={form.errors[k]}
          />
        ))}
      </div>
      <Comment form={form} />
      <StampButton type="submit" size="sm" busy={form.submitting}>
        {t('score.send')}
      </StampButton>
    </form>
  );
}
