import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../lib/format.js';
import s from './Stars.module.css';

const FIVE = [1, 2, 3, 4, 5];
const Star = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z" />
  </svg>
);

/** Five stars filled to `value` (tenths too), read out as "4.5 out of 5". */
export default function Stars({ value }) {
  const { t, i18n } = useTranslation();
  return (
    <span
      className={s.stars}
      role="img"
      aria-label={t('feedback.outOf', { n: formatNumber(value, i18n.language) })}
    >
      {FIVE.map((n) => (
        <Star key={n} />
      ))}
      <span className={s.fill} style={{ width: `${(value / 5) * 100}%` }}>
        {FIVE.map((n) => (
          <Star key={n} />
        ))}
      </span>
    </span>
  );
}

/** Stars, the average and how many reviews it comes from; nothing when there are none. */
export function RatingLine({ rating, label }) {
  const { t, i18n } = useTranslation();
  if (!rating?.count) return null;
  return (
    <span className={s.line}>
      {label && <span>{label}</span>}
      <Stars value={rating.average} />
      <strong>{formatNumber(rating.average, i18n.language)}</strong>
      <span className="muted">{t('feedback.count', { count: rating.count })}</span>
    </span>
  );
}

/** Pick 1 to 5 stars: a group of radio buttons, so arrow keys work. */
export function StarInput({ label, value, onChange, error }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  return (
    <fieldset className={s.input} aria-describedby={error ? `${id}-err` : undefined}>
      <legend>
        {label} <span className={s.req}>{t('form.required')}</span>
      </legend>
      <div className={s.pickRow}>
        {FIVE.map((n) => (
          <label key={n} className={s.pick} data-on={n <= (value || 0)}>
            <input
              type="radio"
              className="visually-hidden"
              name={id}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
            />
            <Star />
            <span className="visually-hidden">
              {t('feedback.outOf', { n: formatNumber(n, i18n.language) })}
            </span>
          </label>
        ))}
      </div>
      <p id={`${id}-err`} className={s.error} aria-live="polite">
        {error || ''}
      </p>
    </fieldset>
  );
}
