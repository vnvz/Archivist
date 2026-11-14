/** Emblema do app (o mesmo desenho do favicon): carta com um losango. Decorativo; cor = `color`. */
export function BrandMark({ className }: { readonly className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect
        x="9"
        y="5"
        width="14"
        height="22"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="M16 10l3.4 6-3.4 6-3.4-6z" fill="currentColor" />
    </svg>
  );
}
