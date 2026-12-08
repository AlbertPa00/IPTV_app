import { searchKey } from '@/core/common/textNormalizer';
import { smartFetch } from '@/core/network/proxyUrl';
import {
  type CategoryRecord,
  type ChannelRecord,
  type ContentKind,
  db,
  requestPersistentStorage,
  type SourceRecord,
} from '@/core/storage/db';
import { playbackController, usePlaybackStore } from '@/features/player/playbackSession';
import { classifyChannel } from './m3uClassifier';
import { type ParsedChannel, parseM3uStream, parseM3uText } from './m3uParser';
import {
  authenticateXtream,
  buildXtreamLiveStreamUrl,
  buildXtreamXmltvUrl,
  fetchXtreamLiveCategories,
  fetchXtreamLiveStreams,
  normalizeXtreamBaseUrl,
} from './xtreamClient';

export const DEMO_SOURCES = {
  us: {
    name: 'Demo US (iptv-org)',
    url: 'https://iptv-org.github.io/iptv/countries/us.m3u',
  },
  es: {
    name: 'Demo España (iptv-org)',
    url: 'https://iptv-org.github.io/iptv/countries/es.m3u',
  },
} as const;

export type SyncStep = 'CONNECTING' | 'PARSING' | 'SAVING';

export interface SyncProgress {
  step: SyncStep;
  count: number;
}

function defaultNameFromUrl(url: string): string {
  try {
    return new URL(url).hostname || 'Playlist';
  } catch {
    return 'Playlist';
  }
}

async function activateSource(sourceId: number): Promise<void> {
  await db.transaction('rw', db.sources, async () => {
    const all = await db.sources.toArray();
    for (const s of all) {
      const target = s.id === sourceId ? 1 : 0;
      if (s.isActive !== target && s.id != null) {
        await db.sources.update(s.id, { isActive: target });
      }
    }
  });
}

async function persistParsedCatalog(
  sourceId: number,
  parsedChannels: ParsedChannel[],
  onProgress?: (p: SyncProgress) => void,
): Promise<number> {
  if (parsedChannels.length === 0) {
    throw new Error('EMPTY_PLAYLIST');
  }

  onProgress?.({ step: 'SAVING', count: parsedChannels.length });

  // Snapshot user customizations before replacing catalog
  const existingChannels = await db.channels.where('sourceId').equals(sourceId).toArray();
  const overrides = new Map<
    string,
    { name: string; providerName: string; isFavorite: number; hidden: number; customOrder?: number }
  >();
  for (const ch of existingChannels) {
    overrides.set(ch.externalId, {
      name: ch.name,
      providerName: ch.providerName,
      isFavorite: ch.isFavorite,
      hidden: ch.hidden,
      customOrder: ch.customOrder,
    });
  }

  const existingCategories = await db.categories.where('sourceId').equals(sourceId).toArray();
  const catOverrides = new Map<string, { name: string; providerName: string; hidden: boolean }>();
  for (const cat of existingCategories) {
    catOverrides.set(`${cat.kind}:${cat.externalId}`, {
      name: cat.name,
      providerName: cat.providerName,
      hidden: cat.hidden,
    });
  }

  // Deduplicate categories preserving provider order
  const catOrderMap = new Map<string, { externalId: string; kind: ContentKind; sortOrder: number }>();
  const classified: Array<{ parsed: ParsedChannel; kind: ContentKind }> = new Array(parsedChannels.length);

  for (let i = 0; i < parsedChannels.length; i++) {
    const p = parsedChannels[i];
    const kind = classifyChannel(p);
    classified[i] = { parsed: p, kind };
    const group = p.groupTitle?.trim() || 'General';
    const key = `${kind}:${group}`;
    if (!catOrderMap.has(key)) {
      catOrderMap.set(key, { externalId: group, kind, sortOrder: catOrderMap.size });
    }
  }

  const categoryRecords: CategoryRecord[] = Array.from(catOrderMap.entries()).map(([key, info]) => {
    const prev = catOverrides.get(key);
    const keepRename = prev && prev.name !== prev.providerName;
    return {
      sourceId,
      externalId: info.externalId,
      kind: info.kind,
      name: keepRename ? prev.name : info.externalId,
      providerName: info.externalId,
      sortOrder: info.sortOrder,
      hidden: prev?.hidden ?? false,
    };
  });

  await db.transaction('rw', db.categories, db.channels, async () => {
    await db.categories.where('sourceId').equals(sourceId).delete();
    await db.channels.where('sourceId').equals(sourceId).delete();

    const insertedCatIds = await db.categories.bulkAdd(categoryRecords, { allKeys: true });
    const catIdByKey = new Map<string, number>();
    categoryRecords.forEach((cat, idx) => {
      catIdByKey.set(`${cat.kind}:${cat.externalId}`, insertedCatIds[idx]);
    });

    // Deduplicate externalId (URL) within same source so unique index [sourceId+externalId] never throws
    const seenExternal = new Set<string>();
    const channelRecords: ChannelRecord[] = [];

    for (const { parsed: p, kind } of classified) {
      let extId = p.url;
      if (seenExternal.has(extId)) {
        extId = `${p.url}#${p.sortOrder}`;
      }
      seenExternal.add(extId);

      const group = p.groupTitle?.trim() || 'General';
      const categoryId = catIdByKey.get(`${kind}:${group}`);
      const prev = overrides.get(extId);
      const keepRename = prev && prev.name !== prev.providerName;
      const effectiveName = keepRename ? prev.name : p.name;

      channelRecords.push({
        sourceId,
        categoryId,
        externalId: extId,
        name: effectiveName,
        nameNorm: searchKey(effectiveName),
        providerName: p.name,
        providerNameNorm: searchKey(p.name),
        streamUrl: p.url,
        logoUrl: p.tvgLogo,
        tvgId: p.tvgId,
        groupTitle: group,
        kind,
        containerExt: p.containerExt,
        sortOrder: p.sortOrder,
        customOrder: prev?.customOrder,
        isFavorite: prev?.isFavorite ?? 0,
        hidden: prev?.hidden ?? 0,
        userAgent: p.userAgent,
        referrer: p.referrer,
      });
    }

    const CHUNK = 1000;
    for (let i = 0; i < channelRecords.length; i += CHUNK) {
      await db.channels.bulkAdd(channelRecords.slice(i, i + CHUNK));
    }
  });

  await db.sources.update(sourceId, { lastSyncAt: Date.now() });
  await requestPersistentStorage();
  return parsedChannels.length;
}

export async function addM3uUrlSource(
  name: string | undefined,
  url: string,
  onProgress?: (p: SyncProgress) => void,
): Promise<number> {
  const cleanUrl = url.trim();
  onProgress?.({ step: 'CONNECTING', count: 0 });
  const res = await smartFetch(cleanUrl);
  if (!res.ok) throw new Error(`HTTP_${res.status}`);

  const parsedChannels: ParsedChannel[] = [];
  let epgUrl: string | undefined;

  if (res.body) {
    await parseM3uStream(
      res.body,
      (batch) => {
        for (const ch of batch) parsedChannels.push(ch);
        onProgress?.({ step: 'PARSING', count: parsedChannels.length });
      },
      (u) => {
        if (!epgUrl) epgUrl = u;
      },
    );
  } else {
    const text = await res.text();
    const parsed = parseM3uText(text);
    epgUrl = parsed.epgUrl;
    for (const ch of parsed.channels) parsedChannels.push(ch);
  }

  if (parsedChannels.length === 0) {
    throw new Error('EMPTY_PLAYLIST');
  }

  const sourceId = await db.sources.add({
    type: 'M3U_URL',
    name: name?.trim() || defaultNameFromUrl(cleanUrl),
    url: cleanUrl,
    epgUrl,
    isActive: 0,
    lastSyncAt: Date.now(),
  });

  try {
    await persistParsedCatalog(sourceId, parsedChannels, onProgress);
    await activateSource(sourceId);
    return sourceId;
  } catch (err) {
    await deleteSource(sourceId);
    throw err;
  }
}

export async function addM3uFileSource(
  name: string | undefined,
  file: File,
  onProgress?: (p: SyncProgress) => void,
): Promise<number> {
  onProgress?.({ step: 'PARSING', count: 0 });
  const text = await file.text();
  const { epgUrl, channels } = parseM3uText(text);
  if (channels.length === 0) {
    throw new Error('EMPTY_PLAYLIST');
  }

  const sourceId = await db.sources.add({
    type: 'M3U_FILE',
    name: name?.trim() || file.name.replace(/\.(m3u8?|txt)$/i, '') || 'Local M3U',
    epgUrl,
    rawM3uText: text,
    isActive: 0,
    lastSyncAt: Date.now(),
  });

  try {
    await persistParsedCatalog(sourceId, channels, onProgress);
    await activateSource(sourceId);
    return sourceId;
  } catch (err) {
    await deleteSource(sourceId);
    throw err;
  }
}

export async function addXtreamSource(
  name: string | undefined,
  server: string,
  username: string,
  password: string,
  onProgress?: (p: SyncProgress) => void,
): Promise<number> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  onProgress?.({ step: 'CONNECTING', count: 0 });
  const { baseUrl, host, port } = normalizeXtreamBaseUrl(server.trim());
  await authenticateXtream(baseUrl, cleanUser, cleanPass);

  onProgress?.({ step: 'PARSING', count: 0 });
  const [categories, streams] = await Promise.all([
    fetchXtreamLiveCategories(baseUrl, cleanUser, cleanPass),
    fetchXtreamLiveStreams(baseUrl, cleanUser, cleanPass),
  ]);

  const catNameById = new Map(categories.map((c) => [c.category_id, c.category_name]));
  const parsedChannels: ParsedChannel[] = [];
  streams.forEach((s, idx) => {
    if (!s.stream_id || !s.name) return;
    parsedChannels.push({
      name: s.name,
      url: buildXtreamLiveStreamUrl(baseUrl, cleanUser, cleanPass, s.stream_id, 'm3u8'),
      tvgId: s.epg_channel_id || undefined,
      tvgLogo: s.stream_icon || undefined,
      groupTitle: (s.category_id ? catNameById.get(s.category_id) : undefined) || 'General',
      contentType: 'live',
      containerExt: 'm3u8',
      sortOrder: idx,
    });
  });

  if (parsedChannels.length === 0) {
    throw new Error('EMPTY_PLAYLIST');
  }

  const sourceId = await db.sources.add({
    type: 'XTREAM',
    name: name?.trim() || host,
    url: baseUrl,
    host,
    port,
    username: cleanUser,
    password: cleanPass,
    epgUrl: buildXtreamXmltvUrl(baseUrl, cleanUser, cleanPass),
    isActive: 0,
    lastSyncAt: Date.now(),
  });

  try {
    await persistParsedCatalog(sourceId, parsedChannels, onProgress);
    await activateSource(sourceId);
    return sourceId;
  } catch (err) {
    await deleteSource(sourceId);
    throw err;
  }
}

export async function resyncSource(source: SourceRecord, onProgress?: (p: SyncProgress) => void): Promise<number> {
  if (!source.id) return 0;

  if (source.type === 'M3U_FILE' && source.rawM3uText) {
    onProgress?.({ step: 'PARSING', count: 0 });
    const { epgUrl, channels } = parseM3uText(source.rawM3uText);
    if (epgUrl && !source.epgUrl) {
      await db.sources.update(source.id, { epgUrl });
    }
    return persistParsedCatalog(source.id, channels, onProgress);
  }

  if (source.type === 'M3U_URL' && source.url) {
    onProgress?.({ step: 'CONNECTING', count: 0 });
    const res = await smartFetch(source.url);
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const parsedChannels: ParsedChannel[] = [];
    let epgUrl: string | undefined;
    if (res.body) {
      await parseM3uStream(
        res.body,
        (batch) => {
          for (const ch of batch) parsedChannels.push(ch);
          onProgress?.({ step: 'PARSING', count: parsedChannels.length });
        },
        (u) => {
          if (!epgUrl) epgUrl = u;
        },
      );
    } else {
      const parsed = parseM3uText(await res.text());
      epgUrl = parsed.epgUrl;
      for (const ch of parsed.channels) parsedChannels.push(ch);
    }
    if (epgUrl) await db.sources.update(source.id, { epgUrl });
    return persistParsedCatalog(source.id, parsedChannels, onProgress);
  }

  if (source.type === 'XTREAM' && source.url && source.username && source.password) {
    onProgress?.({ step: 'CONNECTING', count: 0 });
    await authenticateXtream(source.url, source.username, source.password);
    onProgress?.({ step: 'PARSING', count: 0 });
    const [categories, streams] = await Promise.all([
      fetchXtreamLiveCategories(source.url, source.username, source.password),
      fetchXtreamLiveStreams(source.url, source.username, source.password),
    ]);
    const catNameById = new Map(categories.map((c) => [c.category_id, c.category_name]));
    const parsedChannels: ParsedChannel[] = [];
    streams.forEach((s, idx) => {
      if (!s.stream_id || !s.name) return;
      parsedChannels.push({
        name: s.name,
        url: buildXtreamLiveStreamUrl(source.url!, source.username!, source.password!, s.stream_id, 'm3u8'),
        tvgId: s.epg_channel_id || undefined,
        tvgLogo: s.stream_icon || undefined,
        groupTitle: (s.category_id ? catNameById.get(s.category_id) : undefined) || 'General',
        contentType: 'live',
        containerExt: 'm3u8',
        sortOrder: idx,
      });
    });
    return persistParsedCatalog(source.id, parsedChannels, onProgress);
  }

  throw new Error('UNSUPPORTED_SOURCE');
}

export async function setActiveSource(sourceId: number): Promise<void> {
  await activateSource(sourceId);
}

export async function deleteSource(sourceId: number): Promise<void> {
  if (usePlaybackStore.getState().channel?.sourceId === sourceId) {
    playbackController.stop();
  }
  await db.transaction('rw', db.sources, db.categories, db.channels, db.programmes, db.history, async () => {
    const channelIds = await db.channels.where('sourceId').equals(sourceId).primaryKeys();
    if (channelIds.length > 0) {
      await db.history.bulkDelete(channelIds);
    }
    await db.programmes.where('sourceId').equals(sourceId).delete();
    await db.channels.where('sourceId').equals(sourceId).delete();
    await db.categories.where('sourceId').equals(sourceId).delete();
    await db.sources.delete(sourceId);

    const remaining = await db.sources.toArray();
    if (remaining.length > 0 && !remaining.some((s) => s.isActive === 1)) {
      const firstId = remaining[0].id;
      if (firstId != null) await db.sources.update(firstId, { isActive: 1 });
    }
  });
}
