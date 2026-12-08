import { useState } from 'react';

interface ChannelLogoProps {
  src?: string | null;
  name: string;
  sizeClass?: string;
}

export function ChannelLogo({ src, name, sizeClass = 'w-11 h-11' }: ChannelLogoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = Boolean(src) && failedSrc === src;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase() || '?';

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} shrink-0 rounded-lg bg-graphite-light border border-white/10 flex items-center justify-center text-xs font-semibold text-muted-text select-none`}
      >
        {initials}
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} shrink-0 rounded-lg bg-graphite-light border border-white/10 overflow-hidden flex items-center justify-center p-1`}
    >
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(src)}
        className="w-full h-full object-contain"
      />
    </div>
  );
}
