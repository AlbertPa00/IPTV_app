import { describe, expect, it } from 'vitest';
import { bufferParamsFor, isRetriableHttpStatus, reconnectDelayMs } from '../src/features/player/playbackResilience';

describe('playbackResilience', () => {
  it('computes exponential backoff capped at 10s', () => {
    expect(reconnectDelayMs(1)).toBe(1000);
    expect(reconnectDelayMs(2)).toBe(2000);
    expect(reconnectDelayMs(3)).toBe(4000);
    expect(reconnectDelayMs(4)).toBe(8000);
    expect(reconnectDelayMs(5)).toBe(10000);
  });

  it('retries only transient HTTP statuses', () => {
    expect(isRetriableHttpStatus(502)).toBe(true);
    expect(isRetriableHttpStatus(429)).toBe(true);
    expect(isRetriableHttpStatus(408)).toBe(true);
    expect(isRetriableHttpStatus(404)).toBe(false);
    expect(isRetriableHttpStatus(403)).toBe(false);
  });

  it('orders buffer sizes low < auto < high', () => {
    const low = bufferParamsFor('low');
    const auto = bufferParamsFor('auto');
    const high = bufferParamsFor('high');
    expect(low.maxBufferLengthSec).toBeLessThan(auto.maxBufferLengthSec);
    expect(auto.maxBufferLengthSec).toBeLessThan(high.maxBufferLengthSec);
  });
});
