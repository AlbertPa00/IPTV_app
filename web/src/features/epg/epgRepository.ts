import { smartFetch } from '@/core/network/proxyUrl';
import { type ChannelRecord, db, type ProgrammeRecord } from '@/core/storage/db';
import { parseXmlTvStream, type XmlTvProgramme } from './xmlTvParser';

export interface NowNextProgramme {
  current?: ProgrammeRecord;
  next?: ProgrammeRecord;
}

async function maybeGunzipStream(stream: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
  const reader = stream.getReader();
  const first = await reader.read();
  if (first.done || !first.value) {
    reader.releaseLock();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.close();
      },
    });
  }
  let firstChunk = first.value;
  if (firstChunk.byteLength === 1 && firstChunk[0] === 0x1f) {
    const second = await reader.read();
    if (!second.done && second.value) {
      const combined = new Uint8Array(1 + second.value.byteLength);
      combined[0] = firstChunk[0];
      combined.set(second.value, 1);
      firstChunk = combined;
    }
  }
  // Inspect magic bytes (0x1f 0x8b) so already browser-decompressed Content-Encoding: gzip streams aren't double-gunzipped
  const isGzip = firstChunk.byteLength >= 2 && firstChunk[0] === 0x1f && firstChunk[1] === 0x8b;
  const replayStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(firstChunk);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        reader.releaseLock();
        return;
      }
      controller.enqueue(value);
    },
    async cancel(reason) {
      await reader.cancel(reason);
      reader.releaseLock();
    },
  });
  if (!isGzip || typeof DecompressionStream === 'undefined') {
    return replayStream;
  }
  try {
    return replayStream.pipeThrough(
      new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>,
    );
  } catch {
    return replayStream;
  }
}

function buildMatcher(channels: ChannelRecord[]) {
  const byTvgId = new Set<string>();
  const byNameNorm = new Set<string>();
  for (const ch of channels) {
    if (ch.kind !== 'LIVE') continue;
    if (ch.tvgId?.trim()) byTvgId.add(ch.tvgId.trim().toLowerCase());
    if (ch.providerNameNorm) byNameNorm.add(ch.providerNameNorm);
  }
  return (p: XmlTvProgramme) =>
    byTvgId.has(p.channelKey.toLowerCase()) || byNameNorm.has(p.channelNameNorm);
}

export async function syncEpgFromStream(
  sourceId: number,
  stream: ReadableStream<Uint8Array>,
  _urlOrName: string,
  _contentEncoding?: string | null,
  onProgress?: (imported: number) => void,
): Promise<number> {
  const channels = await db.channels.where('sourceId').equals(sourceId).toArray();
  const matches = buildMatcher(channels);
  await db.programmes.where('sourceId').equals(sourceId).delete();

  const decodedStream = await maybeGunzipStream(stream);
  let imported = 0;

  await parseXmlTvStream(decodedStream, async (batch) => {
    const matched: ProgrammeRecord[] = [];
    for (const item of batch) {
      if (matches(item)) {
        matched.push({
          sourceId,
          channelKey: item.channelKey,
          channelNameNorm: item.channelNameNorm,
          title: item.title,
          description: item.description,
          startUtc: item.startUtc,
          endUtc: item.endUtc,
          iconUrl: item.iconUrl,
        });
      }
    }
    if (matched.length > 0) {
      await db.programmes.bulkAdd(matched);
      imported += matched.length;
      onProgress?.(imported);
    }
  });

  return imported;
}

export async function syncActiveSourceEpg(
  overrideUrl?: string,
  onProgress?: (imported: number) => void,
): Promise<number> {
  const source = await db.sources.where('isActive').equals(1).first();
  if (!source?.id) throw new Error('NO_SOURCE');
  const epgUrl = (overrideUrl?.trim() || source.epgUrl)?.trim();
  if (!epgUrl) throw new Error('NO_EPG_URL');

  if (overrideUrl?.trim() && overrideUrl.trim() !== source.epgUrl) {
    await db.sources.update(source.id, { epgUrl: overrideUrl.trim() });
  }

  const res = await smartFetch(epgUrl);
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  if (!res.body) throw new Error('EMPTY_BODY');

  return syncEpgFromStream(source.id, res.body, epgUrl, res.headers.get('content-encoding'), onProgress);
}

export async function syncEpgFromFile(
  file: File,
  onProgress?: (imported: number) => void,
): Promise<number> {
  const source = await db.sources.where('isActive').equals(1).first();
  if (!source?.id) throw new Error('NO_SOURCE');
  return syncEpgFromStream(source.id, file.stream(), file.name, null, onProgress);
}

/**
 * Loads Now & Next programme slots for all live channels of a source in a single range pass.
 */
export async function loadNowNextMap(
  sourceId: number,
  channels: ChannelRecord[],
  nowMs = Date.now(),
): Promise<Map<number, NowNextProgramme>> {
  const result = new Map<number, NowNextProgramme>();
  if (channels.length === 0) return result;

  // Query programmes starting within [now - 12h, now + 12h] for fast index scan
  const windowStart = nowMs - 12 * 3600_000;
  const windowEnd = nowMs + 12 * 3600_000;

  const programmes = await db.programmes
    .where('[sourceId+startUtc]')
    .between([sourceId, windowStart], [sourceId, windowEnd], true, true)
    .toArray();

  if (programmes.length === 0) return result;

  const byKey = new Map<string, ProgrammeRecord[]>();
  const byName = new Map<string, ProgrammeRecord[]>();

  for (const p of programmes) {
    if (p.endUtc <= nowMs) continue;
    const k = p.channelKey.toLowerCase();
    const listK = byKey.get(k);
    if (listK) listK.push(p);
    else byKey.set(k, [p]);

    const n = p.channelNameNorm;
    const listN = byName.get(n);
    if (listN) listN.push(p);
    else byName.set(n, [p]);
  }

  for (const ch of channels) {
    if (ch.id == null) continue;
    const candidates =
      (ch.tvgId ? byKey.get(ch.tvgId.trim().toLowerCase()) : undefined) ??
      byName.get(ch.providerNameNorm);
    if (!candidates || candidates.length === 0) continue;

    let current: ProgrammeRecord | undefined;
    let next: ProgrammeRecord | undefined;

    for (const p of candidates) {
      if (p.startUtc <= nowMs && p.endUtc > nowMs) {
        current = p;
      } else if (p.startUtc > nowMs) {
        if (!next || p.startUtc < next.startUtc) {
          next = p;
        }
      }
    }

    if (current || next) {
      result.set(ch.id, { current, next });
    }
  }

  return result;
}
