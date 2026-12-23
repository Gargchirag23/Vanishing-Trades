import s from './Logo.module.css';

/**
 * The VanishingTrades logo, drawn in one colour (currentColor): a stitched ring, a V made of a needle and
 * its cross-stitch, and a thread tail. Pass `tagline` to print it under the name.
 */
export function LogoMark({ className = '' }) {
  return (
    <svg
      className={`${s.mark} ${className}`}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="24" cy="24" r="21" strokeWidth="2.5" strokeDasharray="5 4" />
      <path d="M14 14.5L24 33L34 14.5" strokeWidth="5" />
      <path d="M24 33c0 4.2 6.5 5.2 9.2.8" strokeWidth="2.5" />
    </svg>
  );
}

export default function Logo({ tagline, className = '' }) {
  return (
    <span className={`${s.logo} ${className}`}>
      <LogoMark />
      <span className={s.text}>
        <span className={s.word}>VanishingTrades</span>
        {tagline ? <span className={s.tagline}>{tagline}</span> : null}
      </span>
    </span>
  );
}
