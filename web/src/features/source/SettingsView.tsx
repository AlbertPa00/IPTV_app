import { useLiveQuery } from 'dexie-react-hooks';
import { Download, Eye, Globe, HardDrive, Plus, RefreshCw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/core/common/i18n';
import { type BufferProfile, type ProxyMode, usePrefsStore } from '@/core/common/prefs';
import { probeCfProxy } from '@/core/network/proxyUrl';
import { db, exportBackupJson, importBackupJson, type SourceRecord } from '@/core/storage/db';
import { deleteSource, resyncSource, setActiveSource } from './sourceRepository';

interface SettingsViewProps {
  onOpenAddSource: () => void;
}

export function SettingsView({ onOpenAddSource }: SettingsViewProps) {
  const tr = useT();
  const prefs = usePrefsStore();

  const sources = useLiveQuery(() => db.sources.toArray(), [], [] as SourceRecord[]);
  const channelCounts = useLiveQuery(async () => {
    const all = await db.channels.toArray();
    const counts = new Map<number, number>();
    let hiddenCount = 0;
    for (const c of all) {
      counts.set(c.sourceId, (counts.get(c.sourceId) ?? 0) + 1);
      if (c.hidden === 1) hiddenCount++;
    }
    return { counts, hiddenCount };
  }, [], { counts: new Map<number, number>(), hiddenCount: 0 });

  const [cfAvailable, setCfAvailable] = useState<boolean | null>(null);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void probeCfProxy().then(setCfAvailable);
  }, []);

  const handleResync = async (src: SourceRecord) => {
    if (!src.id || syncingId != null) return;
    setSyncingId(src.id);
    setStatusBanner(null);
    try {
      const count = await resyncSource(src);
      setStatusBanner(`${src.name}: ${count} ${tr('channelsCount')}`);
    } catch {
      setStatusBanner(tr('errNetworkFetch'));
    } finally {
      setSyncingId(null);
    }
  };

  const handleRestoreHidden = async () => {
    await db.channels.filter((c) => c.hidden === 1).modify({ hidden: 0 });
    setStatusBanner(tr('restoreHiddenBtn'));
  };

  const handleExportBackup = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cerocast-backup-${new Date().toISOString().slice(0, 10)}.cerocast.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      await importBackupJson(text);
      setStatusBanner(tr('backupRestored'));
    } catch {
      setStatusBanner(tr('errGeneric'));
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 md:px-8 py-6 max-w-4xl mx-auto space-y-6 pb-28 md:pb-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-white">{tr('navSettings')}</h1>
        <button
          onClick={onOpenAddSource}
          className="inline-flex items-center gap-2 rounded-xl bg-carmine hover:bg-red-500 text-white text-sm font-semibold px-4 py-2 transition"
        >
          <Plus className="w-4 h-4" />
          {tr('addSource')}
        </button>
      </div>

      {statusBanner && (
        <div className="rounded-xl bg-graphite-light border border-white/10 px-4 py-3 text-sm text-white flex items-center justify-between">
          <span>{statusBanner}</span>
          <button onClick={() => setStatusBanner(null)} className="text-xs text-muted-text hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* Sources */}
      <section className="rounded-2xl bg-graphite border border-white/10 p-5 space-y-4">
        <h2 className="text-base font-semibold text-white">{tr('settingsSources')}</h2>
        {sources.length === 0 ? (
          <p className="text-sm text-muted-text">{tr('noSourcesBody')}</p>
        ) : (
          <div className="space-y-3">
            {sources.map((src) => {
              const count = src.id ? channelCounts.counts.get(src.id) ?? 0 : 0;
              const isSyncing = syncingId === src.id;
              return (
                <div
                  key={src.id}
                  className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                    src.isActive === 1
                      ? 'bg-graphite-light/80 border-carmine/60'
                      : 'bg-cinema-black/60 border-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => src.id && void setActiveSource(src.id)}
                    className="text-left flex-1 min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-white truncate">{src.name}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-muted-text">
                        {src.type}
                      </span>
                      {src.isActive === 1 && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-carmine/20 text-carmine font-semibold">
                          {tr('activeBadge')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-text mt-1">
                      {count} {tr('channelsCount')} · {tr('lastSync')}:{' '}
                      {src.lastSyncAt ? new Date(src.lastSyncAt).toLocaleString() : tr('never')}
                    </div>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={() => void handleResync(src)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-graphite hover:bg-white/10 border border-white/10 px-3 py-1.5 text-xs text-white transition disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      {tr('syncNow')}
                    </button>
                    {confirmDeleteId === src.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (src.id) void deleteSource(src.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded-lg bg-carmine hover:bg-red-500 px-2.5 py-1.5 text-xs font-semibold text-white"
                        >
                          {tr('delete')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-muted-text hover:text-white"
                        >
                          {tr('cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(src.id ?? null)}
                        className="p-2 rounded-lg text-muted-text hover:text-error-dark hover:bg-white/5"
                        aria-label={tr('delete')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Network & Cloudflare Proxy */}
      <section className="rounded-2xl bg-graphite border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-carmine" />
            {tr('settingsNetwork')}
          </h2>
          {cfAvailable !== null && (
            <span
              className={`text-xs px-2.5 py-1 rounded-full ${
                cfAvailable ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-muted-text'
              }`}
            >
              {cfAvailable ? tr('proxyStatusAvailable') : tr('proxyStatusUnavailable')}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <label className="block text-xs text-muted-text">{tr('proxyModeLabel')}</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(
              [
                ['auto', tr('proxyAuto')],
                ['direct', tr('proxyDirect')],
                ['cf', tr('proxyCf')],
                ['custom', tr('proxyCustom')],
              ] as Array<[ProxyMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => prefs.setProxyMode(mode)}
                className={`text-left rounded-xl border px-3.5 py-2.5 text-sm transition ${
                  prefs.proxyMode === mode
                    ? 'bg-carmine/15 border-carmine text-white'
                    : 'bg-cinema-black/60 border-white/10 text-muted-text hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {prefs.proxyMode === 'custom' && (
          <input
            type="url"
            value={prefs.customProxyTemplate}
            onChange={(e) => prefs.setCustomProxyTemplate(e.target.value)}
            placeholder={tr('proxyTemplatePlaceholder')}
            className="w-full rounded-xl bg-cinema-black border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
          />
        )}
      </section>

      {/* Playback Buffer & Language */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-graphite border border-white/10 p-5 space-y-3">
          <h2 className="text-base font-semibold text-white">{tr('settingsPlayback')}</h2>
          <label className="block text-xs text-muted-text">{tr('bufferProfileLabel')}</label>
          <div className="space-y-2">
            {(
              [
                ['auto', tr('bufferAuto')],
                ['low', tr('bufferLow')],
                ['high', tr('bufferHigh')],
              ] as Array<[BufferProfile, string]>
            ).map(([profile, label]) => (
              <button
                key={profile}
                type="button"
                onClick={() => prefs.setBufferProfile(profile)}
                className={`w-full text-left rounded-xl border px-3.5 py-2 text-sm transition ${
                  prefs.bufferProfile === profile
                    ? 'bg-carmine/15 border-carmine text-white'
                    : 'bg-cinema-black/60 border-white/10 text-muted-text hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-graphite border border-white/10 p-5 space-y-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-carmine" />
            {tr('settingsLanguage')}
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => prefs.setLanguage('es')}
              className={`rounded-xl border px-3.5 py-2 text-sm transition ${
                prefs.language === 'es'
                  ? 'bg-carmine/15 border-carmine text-white'
                  : 'bg-cinema-black/60 border-white/10 text-muted-text hover:text-white'
              }`}
            >
              Español
            </button>
            <button
              type="button"
              onClick={() => prefs.setLanguage('en')}
              className={`rounded-xl border px-3.5 py-2 text-sm transition ${
                prefs.language === 'en'
                  ? 'bg-carmine/15 border-carmine text-white'
                  : 'bg-cinema-black/60 border-white/10 text-muted-text hover:text-white'
              }`}
            >
              English
            </button>
          </div>

          <div className="pt-2 border-t border-white/10 flex items-center justify-between">
            <span className="text-sm text-muted-text flex items-center gap-2">
              <Eye className="w-4 h-4" />
              {tr('settingsHidden')}: {channelCounts.hiddenCount}
            </span>
            <button
              type="button"
              disabled={channelCounts.hiddenCount === 0}
              onClick={() => void handleRestoreHidden()}
              className="text-xs font-medium text-carmine hover:underline disabled:opacity-40"
            >
              {tr('restoreHiddenBtn')}
            </button>
          </div>
        </section>
      </div>

      {/* Backup */}
      <section className="rounded-2xl bg-graphite border border-white/10 p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-base font-semibold text-white">
          <HardDrive className="w-4 h-4 text-carmine" />
          {tr('settingsBackup')}
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-graphite-light hover:bg-white/10 border border-white/10 px-3.5 py-2 text-sm text-white transition"
          >
            <Download className="w-4 h-4" />
            {tr('exportBackup')}
          </button>
          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-graphite-light hover:bg-white/10 border border-white/10 px-3.5 py-2 text-sm text-white transition"
          >
            <Upload className="w-4 h-4" />
            {tr('importBackup')}
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleImportBackup(f);
            }}
          />
        </div>
      </section>
    </div>
  );
}
