/**
 * Case Closed mark: a keyhole on a shield-shaped badge (David's caseclosed.svg and
 * caseclosed-yerro.svg). Both versions share the same shapes and differ only in colour:
 *   dark theme  -> gold badge, black keyhole   (caseclosed-yerro.svg)
 *   light theme -> black badge, white keyhole  (caseclosed.svg)
 * public/favicon.svg holds the gold version — keep the two in step.
 */

const BADGE =
  "M62.91 0C28.06 0 0 28.06 0 62.91v87.09A150 150 0 0 0 15.07 215.52 150 150 0 0 0 150 300a150 150 0 0 0 134.93-84.48A150 150 0 0 0 300 150V62.91C300 28.06 271.94 0 237.09 0Z";
const INNER_LINE =
  "M74.36 19.71c-30.27 0-54.64 24.37-54.64 54.65v75.64a130.29 130.29 0 0 0 13.09 56.91 130.29 130.29 0 0 0 117.2 73.38 130.29 130.29 0 0 0 117.2-73.38A130.29 130.29 0 0 0 280.29 150V74.36c0-30.28-24.37-54.65-54.65-54.65Z";
const EYE =
  "M150 98.2c-19.8 0-36.58 7.97-42.41 19 5.83 11.03 22.61 19 42.41 19s36.58-7.97 42.41-19c-5.83-11.03-22.61-19-42.41-19Z";

function Mark({ base, ink, className }: { base: string; ink: string; className?: string }) {
  const line = { stroke: base, strokeWidth: 2, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 300 300" className={className} aria-hidden="true">
      <path d={BADGE} fill={base} />
      <path d={INNER_LINE} fill="none" stroke={ink} strokeWidth={4} strokeLinejoin="round" />
      <circle cx="150" cy="114.68" r="57.39" fill={ink} />
      <circle cx="150" cy="114.4" r="50.06" fill={ink} {...line} />
      <path d="M92.61 229.53h114.78L150 114.74Z" fill={ink} />
      <path d="M104.91 222.43h90.18L150 132.24Z" fill={ink} {...line} />
      <path d={EYE} fill={base} stroke={base} strokeWidth={1} />
      <circle cx="150" cy="125.89" r="20.09" fill={ink} {...line} />
    </svg>
  );
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <span className={`block ${className ?? ""}`}>
      <Mark base="#e5ac4c" ink="#000000" className="hidden size-full dark:block" />
      <Mark base="#000000" ink="#ffffff" className="block size-full dark:hidden" />
    </span>
  );
}
