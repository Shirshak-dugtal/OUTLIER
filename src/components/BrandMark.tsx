/**
 * The OUTLIER mark: a tight cluster of players, plus the one dot that is not
 * in it. The cluster is muted, the outlier is the brand accent.
 */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span className={`brand-mark ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 32 32" role="presentation" focusable="false">
        <g fill="currentColor" opacity="0.5">
          <circle cx="9.5" cy="21" r="2.1" />
          <circle cx="15.5" cy="23.5" r="2.1" />
          <circle cx="11" cy="27" r="2.1" />
          <circle cx="17" cy="17" r="2.1" />
        </g>
        <circle cx="24.5" cy="9.5" r="3.2" />
      </svg>
    </span>
  );
}
