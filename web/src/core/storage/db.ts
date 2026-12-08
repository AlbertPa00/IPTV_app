import Dexie, { type Table } from 'dexie';
import { searchKey } from '../common/textNormalizer';

export type SourceType = 'M3U_URL' | 'M3U_FILE' | 'XTREAM';
export type ContentKind = 'LIVE' | 'VOD' | 'SERIES';

export interface SourceRecord {
  id?: number;
  type: SourceType;
  name: string;
  url?: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  userAgent?: string;
  referrer?: string;
  epgUrl?: string;
  rawM3uText?: string;
  isActive: number; // 1 = active, 0 = inactive (IndexedDB friendly boolean index)
  lastSyncAt?: number;
}

export interface CategoryRecord {
  id?: number;
  sourceId: number;
  externalId: string;
  kind: ContentKind;
  name: string;
  providerName: string;
  sortOrder: number;
  hidden: boolean;
}

export interface ChannelRecord {
  id?: number;
  sourceId: number;
  categoryId?: number;
  externalId: string;
  name: string;
  nameNorm: string;
  providerName: string;
  providerNameNorm: string;
  streamUrl: string;
  logoUrl?: string;
  tvgId?: string;
  groupTitle?: string;
  kind: ContentKind;
  containerExt?: string;
  sortOrder: number;
  customOrder?: number;
  isFavorite: number; // 1 | 0
  hidden: number; // 1 | 0
  userAgent?: string;
  referrer?: string;
}

export interface ProgrammeRecord {
  id?: number;
  sourceId: number;
  channelKey: string;
  channelNameNorm: string;
  title: string;
  description?: string;
  startUtc: number;
  endUtc: number;
  iconUrl?: string;
}

export interface HistoryRecord {
  channelId: number;
  positionMs: number;
  durationMs: number;
  updatedAt: number;
}

class CeroCastDatabase extends Dexie {
  sources!: Table<SourceRecord, number>;
  categories!: Table<CategoryRecord, number>;
  channels!: Table<ChannelRecord, number>;
  programmes!: Table<ProgrammeRecord, number>;
  history!: Table<HistoryRecord, number>;

  constructor() {
    super('cerocast_db');
    this.version(1).stores({
      sources: '++id, type, isActive',
      categories: '++id, sourceId, &[sourceId+externalId+kind], [sourceId+kind], [sourceId+kind+sortOrder]',
      channels:
        '++id, sourceId, categoryId, &[sourceId+externalId], [sourceId+kind+sortOrder], [sourceId+kind+nameNorm], [sourceId+isFavorite], [sourceId+hidden]',
      programmes: '++id, sourceId, [sourceId+channelKey], [sourceId+channelNameNorm], [sourceId+startUtc]',
      history: 'channelId, updatedAt',
    });
  }
}

export const db = new CeroCastDatabase();

export async function requestPersistentStorage(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      await navigator.storage.persist();
    }
  } catch {
    // non-fatal
  }
}

export interface BackupPayload {
  version: 1;
  exportedAt: number;
  sources: Array<Omit<SourceRecord, 'id' | 'rawM3uText'>>;
  channelOverrides: Array<{
    sourceName: string;
    externalId: string;
    name: string;
    providerName: string;
    isFavorite: number;
    hidden: number;
    customOrder?: number;
  }>;
}

export async function exportBackupJson(): Promise<string> {
  const sources = await db.sources.toArray();
  const sourceById = new Map(sources.map((s) => [s.id!, s]));
  const channels = await db.channels.toArray();

  const channelOverrides = channels
    .filter((c) => c.isFavorite === 1 || c.hidden === 1 || c.name !== c.providerName || c.customOrder != null)
    .map((c) => ({
      sourceName: sourceById.get(c.sourceId)?.name ?? '',
      externalId: c.externalId,
      name: c.name,
      providerName: c.providerName,
      isFavorite: c.isFavorite,
      hidden: c.hidden,
      customOrder: c.customOrder,
    }))
    .filter((o) => o.sourceName);

  const payload: BackupPayload = {
    version: 1,
    exportedAt: Date.now(),
    sources: sources.map(({ id: _id, rawM3uText: _raw, ...rest }) => rest),
    channelOverrides,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importBackupJson(rawJson: string): Promise<{ sourcesAdded: number; overridesApplied: number }> {
  const parsed = JSON.parse(rawJson) as BackupPayload;
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sources)) {
    throw new Error('Invalid backup format');
  }

  let sourcesAdded = 0;
  let overridesApplied = 0;

  await db.transaction('rw', db.sources, db.channels, async () => {
    const existingSources = await db.sources.toArray();
    const byName = new Map(existingSources.map((s) => [s.name, s]));

    for (const s of parsed.sources) {
      if (!byName.has(s.name)) {
        const id = await db.sources.add({ ...s, isActive: existingSources.length === 0 && sourcesAdded === 0 ? 1 : 0 });
        byName.set(s.name, { ...s, id });
        sourcesAdded++;
      }
    }

    for (const ov of parsed.channelOverrides ?? []) {
      const src = byName.get(ov.sourceName);
      if (!src?.id) continue;
      const existing = await db.channels.where('[sourceId+externalId]').equals([src.id, ov.externalId]).first();
      if (existing?.id) {
        await db.channels.update(existing.id, {
          name: ov.name,
          nameNorm: searchKey(ov.name),
          isFavorite: ov.isFavorite,
          hidden: ov.hidden,
          customOrder: ov.customOrder,
        });
        overridesApplied++;
      }
    }
  });

  return { sourcesAdded, overridesApplied };
}
