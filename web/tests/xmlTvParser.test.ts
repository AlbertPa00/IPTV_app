import { describe, expect, it } from 'vitest';
import { parseXmlTvStream, parseXmlTvUtcMillis, type XmlTvProgramme } from '../src/features/epg/xmlTvParser';

describe('parseXmlTvUtcMillis', () => {
  it('parses XMLTV timestamps with timezone offsets', () => {
    expect(parseXmlTvUtcMillis('20261208143000 +0100')).toBe(Date.UTC(2026, 11, 8, 13, 30, 0));
    expect(parseXmlTvUtcMillis('20261208143000 -0200')).toBe(Date.UTC(2026, 11, 8, 16, 30, 0));
    expect(parseXmlTvUtcMillis('bad')).toBeNull();
  });
});

describe('parseXmlTvStream', () => {
  it('parses channels and programmes in chunks', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <channel id="la1.es"><display-name>La 1 España</display-name></channel>
  <programme start="20261208140000 +0000" stop="20261208150000 +0000" channel="la1.es">
    <title>Telediario &amp; Deportes</title>
    <desc>Noticias de hoy</desc>
    <icon src="https://img.example.com/td.png" />
  </programme>
</tv>`;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(xml));
        controller.close();
      },
    });

    const items: XmlTvProgramme[] = [];
    const total = await parseXmlTvStream(stream, (batch) => {
      items.push(...batch);
    });

    expect(total).toBe(1);
    expect(items[0]).toMatchObject({
      channelKey: 'la1.es',
      channelNameNorm: 'la 1 espana',
      title: 'Telediario & Deportes',
      description: 'Noticias de hoy',
      iconUrl: 'https://img.example.com/td.png',
      startUtc: Date.UTC(2026, 11, 8, 14, 0, 0),
      endUtc: Date.UTC(2026, 11, 8, 15, 0, 0),
    });
  });

  it('handles self-closing <channel/>, <channels> wrapper, non-double-unescaping, and high code points', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <channels>
    <channel id="self.ch" />
    <channel id="real.ch"><display-name>Real Channel</display-name></channel>
  </channels>
  <programme start="20261208160000 +0000" stop="20261208170000 +0000" channel="self.ch">
    <title>Literal &amp;lt;tag&amp;gt; &#x1F4FA;</title>
  </programme>
  <programme start="20261208170000 +0000" stop="20261208180000 +0000" channel="real.ch">
    <title>Second Show</title>
  </programme>
</tv>`;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(xml));
        controller.close();
      },
    });

    const items: XmlTvProgramme[] = [];
    const total = await parseXmlTvStream(stream, (batch) => {
      items.push(...batch);
    });

    expect(total).toBe(2);
    expect(items[0]).toMatchObject({
      channelKey: 'self.ch',
      channelNameNorm: 'self.ch',
      title: 'Literal &lt;tag&gt; \u{1F4FA}',
    });
    expect(items[1]).toMatchObject({
      channelKey: 'real.ch',
      channelNameNorm: 'real channel',
      title: 'Second Show',
    });
  });
});
