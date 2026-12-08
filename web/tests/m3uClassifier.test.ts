import { describe, expect, it } from 'vitest';
import { classifyChannel } from '../src/features/source/m3uClassifier';

describe('classifyChannel', () => {
  it('keeps Serie A live football classified as LIVE', () => {
    expect(
      classifyChannel({
        name: 'DAZN Serie A',
        groupTitle: 'Italia Serie A',
        url: 'https://cdn.example.com/live/seriea.m3u8',
      }),
    ).toBe('LIVE');
  });

  it('classifies series by episode pattern, /series/ path, or Series group', () => {
    expect(
      classifyChannel({
        name: 'Breaking Bad S01E02',
        groupTitle: 'General',
        url: 'https://cdn.example.com/stream/123.mp4',
      }),
    ).toBe('SERIES');

    expect(
      classifyChannel({
        name: 'Show Ep 1',
        groupTitle: 'General',
        url: 'https://cdn.example.com/series/user/pass/99.mp4',
      }),
    ).toBe('SERIES');
  });

  it('classifies VOD by explicit type, /movie/ path, or Cine group', () => {
    expect(
      classifyChannel({
        name: 'Inception',
        groupTitle: 'Cine Estrenos',
        url: 'https://cdn.example.com/123.mp4',
      }),
    ).toBe('VOD');

    expect(
      classifyChannel({
        name: 'Action Film',
        groupTitle: 'General',
        url: 'https://cdn.example.com/movie/u/p/55.mkv',
      }),
    ).toBe('VOD');
  });
});
