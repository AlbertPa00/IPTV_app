import { useEffect, useState } from 'react';
import { BrandMark, Wordmark } from './BrandMark';

interface BrandSplashProps {
  onComplete: () => void;
}

export function BrandSplash({ onComplete }: BrandSplashProps) {
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setFading(true), 550);
    const doneTimer = window.setTimeout(onComplete, 810);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onComplete]);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-cinema-black transition-opacity duration-250 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center gap-4 animate-pulse">
        <BrandMark size={96} />
        <Wordmark sizeClass="text-3xl" />
      </div>
    </div>
  );
}
