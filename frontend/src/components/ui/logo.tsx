/**
 * MR Rokesh Mail logo: an "M" whose middle strokes form an envelope flap, plus a
 * small "delivered" dot. The glyph draws itself in once on load and the dot pings;
 * on hover the flap lifts. All motion lives in styles.css (.logo-*) and is
 * disabled under prefers-reduced-motion.
 */
export function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <svg
      className="logo-glyph"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path className="logo-base" d="M6.5 24.5h19" pathLength="1" />
      <path className="logo-m" d="M6.5 24.5V10.5l9.5 8 9.5-8v14" pathLength="1" />
      <circle className="logo-ping" cx="25.5" cy="7" r="3" />
      <circle className="logo-dot" cx="25.5" cy="7" r="2.6" />
    </svg>
  );
}

/** The brand tile (solid brand colour) with the animated glyph inside. */
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <span className="brand-mark" aria-hidden="true">
      <LogoMark size={size} />
    </span>
  );
}
