import { useEffect, useState } from 'react';

// Global 30-second clock tick shared across all visible progress bars so channel rows don't create timers per row.
let currentMinuteMs = Date.now();
const listeners = new Set<(now: number) => void>();
let intervalId: number | null = null;

function subscribeClock(cb: (now: number) => void): () => void {
  listeners.add(cb);
  if (intervalId === null && typeof window !== 'undefined') {
    intervalId = window.setInterval(() => {
      currentMinuteMs = Date.now();
      listeners.forEach((fn) => fn(currentMinuteMs));
    }, 30_000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && intervalId !== null && typeof window !== 'undefined') {
      window.clearInterval(intervalId);
      intervalId = null;
    }
  };
}

export function useClockTick(): number {
  const [now, setNow] = useState(currentMinuteMs);
  useEffect(() => subscribeClock(setNow), []);
  return now;
}

export function ProgramProgressBar({ startUtc, endUtc }: { startUtc: number; endUtc: number }) {
  const now = useClockTick();
  const duration = endUtc - startUtc;
  if (duration <= 0) return null;
  const pct = Math.max(0, Math.min(100, ((now - startUtc) / duration) * 100));

  return (
    <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
      <div className="h-full bg-carmine transition-[width] duration-300" style={{ width: `${pct}%` }} />
    </div>
  );
}
