interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 40, className = '' }: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 108 108"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
    >
      <path fill="#DC2626" d="M54,18a36,36 0 1,0 0.01,0z" />
      <path
        fill="#FFFFFF"
        d="M49.5,39.9L72.5,52.1Q76,54 72.5,55.9L49.5,68.1Q46,70 46,66L46,42Q46,38 49.5,39.9z"
      />
    </svg>
  );
}

export function Wordmark({ sizeClass = 'text-2xl' }: { sizeClass?: string }) {
  return (
    <span className={`font-bold tracking-tight ${sizeClass}`}>
      <span className="text-white">Cero</span>
      <span className="text-carmine">Cast</span>
    </span>
  );
}
