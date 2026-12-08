import type { BufferProfile } from '@/core/common/prefs';

export interface WebBufferParams {
  maxBufferLengthSec: number;
  maxMaxBufferLengthSec: number;
  liveSyncDurationCount: number;
  liveMaxLatencyDurationCount: number;
}

export const MAX_RECONNECT_ATTEMPTS = 5;
export const STALL_WATCHDOG_MS = 10_000;

export function bufferParamsFor(profile: BufferProfile): WebBufferParams {
  switch (profile) {
    case 'low':
      return {
        maxBufferLengthSec: 12,
        maxMaxBufferLengthSec: 20,
        liveSyncDurationCount: 2,
        liveMaxLatencyDurationCount: 5,
      };
    case 'high':
      return {
        maxBufferLengthSec: 50,
        maxMaxBufferLengthSec: 90,
        liveSyncDurationCount: 4,
        liveMaxLatencyDurationCount: 10,
      };
    case 'auto':
    default:
      return {
        maxBufferLengthSec: 30,
        maxMaxBufferLengthSec: 60,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 7,
      };
  }
}

export function isRetriableHttpStatus(status: number | null | undefined): boolean {
  if (status == null) return true;
  return status >= 500 || status === 408 || status === 429;
}

/**
 * Exponential backoff: 1s, 2s, 4s, 8s, capped at 10s (matching PlaybackResilience.kt).
 */
export function reconnectDelayMs(attempt: number): number {
  const shift = Math.max(0, Math.min(6, attempt - 1));
  return Math.min(10_000, 1_000 << shift);
}
