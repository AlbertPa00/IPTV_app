import { describe, expect, it } from 'vitest';
import { parseM3uText } from '../src/features/source/m3uParser';

describe('parseM3uText', () => {
  it('parses BOM, url-tvg, attributes, EXTGRP, EXTVLCOPT, and commas in channel name', () => {
    const sample = `\uFEFF#EXTM3U url-tvg="https://epg.example.com/guide.xml.gz,https://backup.example.com/e.xml"
#EXTINF:-1 tvg-id="la1.es" tvg-logo="https://img.example.com/la1.png" group-title="General",La 1, HD
#EXTVLCOPT:http-user-agent=CustomUA/1.0
#EXTVLCOPT:http-referrer=https://ref.example.com/
https://cdn.example.com/live/la1.m3u8?token=abc

#EXTINF:-1,Sports Channel
#EXTGRP:Deportes
http://stream.example.com/live/101.ts`;

    const res = parseM3uText(sample);
    expect(res.epgUrl).toBe('https://epg.example.com/guide.xml.gz');
    expect(res.channels).toHaveLength(2);

    expect(res.channels[0]).toMatchObject({
      name: 'La 1, HD',
      tvgId: 'la1.es',
      tvgLogo: 'https://img.example.com/la1.png',
      groupTitle: 'General',
      userAgent: 'CustomUA/1.0',
      referrer: 'https://ref.example.com/',
      containerExt: 'm3u8',
      sortOrder: 0,
    });

    expect(res.channels[1]).toMatchObject({
      name: 'Sports Channel',
      groupTitle: 'Deportes',
      containerExt: 'ts',
      sortOrder: 1,
    });
  });

  it('keeps channel names containing quotes and falls back to tvg-name when empty', () => {
    const sample = `#EXTINF:-1 tvg-id="quote.ch",Channel "HD" News
http://cdn.example.com/quote.m3u8
#EXTINF:-1 tvg-id="fallback.ch" tvg-name="Fallback Name",
http://cdn.example.com/fallback.m3u8`;

    const res = parseM3uText(sample);
    expect(res.channels).toHaveLength(2);
    expect(res.channels[0].name).toBe('Channel "HD" News');
    expect(res.channels[1].name).toBe('Fallback Name');
  });
});
