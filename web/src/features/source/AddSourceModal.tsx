import { useRef, useState } from 'react';
import { Eye, EyeOff, FileUp, Loader2, Play, Upload, X } from 'lucide-react';
import { useT } from '@/core/common/i18n';
import { usePrefsStore } from '@/core/common/prefs';
import { BrandMark, Wordmark } from '@/core/designsystem/BrandMark';
import {
  addM3uFileSource,
  addM3uUrlSource,
  addXtreamSource,
  DEMO_SOURCES,
  type SyncProgress,
} from './sourceRepository';

interface AddSourceModalProps {
  isOnboarding?: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function AddSourceModal({ isOnboarding = false, onClose, onSuccess }: AddSourceModalProps) {
  const tr = useT();
  const setOnboardingCompleted = usePrefsStore((s) => s.setOnboardingCompleted);

  const [tab, setTab] = useState<'M3U' | 'XTREAM'>('M3U');
  const [listName, setListName] = useState('');
  const [listUrl, setListUrl] = useState('');
  const [server, setServer] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const mapError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === 'EMPTY_PLAYLIST') return tr('errEmptyList');
    if (msg === 'INVALID_CREDENTIALS' || msg.startsWith('ACCOUNT_INACTIVE')) return tr('errCredentials');
    if (msg.startsWith('HTTP_')) return `${tr('errHttp')} (${msg.replace('_', ' ')})`;
    return tr('errNetworkFetch');
  };

  const finishSuccess = () => {
    setOnboardingCompleted(true);
    onSuccess();
  };

  const handleImportM3uUrl = async () => {
    if (busy) return;
    if (!listUrl.trim().startsWith('http://') && !listUrl.trim().startsWith('https://')) {
      setErrorMsg(tr('errInvalidUrl'));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await addM3uUrlSource(listName, listUrl, setProgress);
      finishSuccess();
    } catch (err) {
      setErrorMsg(mapError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await addM3uFileSource(listName, file, setProgress);
      finishSuccess();
    } catch (err) {
      setErrorMsg(mapError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportDemo = async (preset: 'us' | 'es') => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const demo = DEMO_SOURCES[preset];
      await addM3uUrlSource(demo.name, demo.url, setProgress);
      finishSuccess();
    } catch (err) {
      setErrorMsg(mapError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportXtream = async () => {
    if (busy) return;
    if (!server.trim() || !username.trim() || !password.trim()) {
      setErrorMsg(tr('errCredentials'));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await addXtreamSource(listName, server, username, password, setProgress);
      finishSuccess();
    } catch (err) {
      setErrorMsg(mapError(err));
    } finally {
      setBusy(false);
    }
  };

  const progressText =
    progress?.step === 'CONNECTING'
      ? tr('syncConnecting')
      : progress?.step === 'PARSING'
        ? `${tr('syncParsing')} (${progress.count})`
        : progress?.step === 'SAVING'
          ? `${tr('syncSaving')} (${progress.count})`
          : tr('importing');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl bg-graphite border border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <BrandMark size={32} />
            <div>
              {isOnboarding ? (
                <div className="flex items-center gap-2">
                  <Wordmark sizeClass="text-xl" />
                </div>
              ) : (
                <h2 className="text-lg font-semibold text-white">{tr('addSource')}</h2>
              )}
            </div>
          </div>
          {!isOnboarding && (
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-muted-text hover:text-white hover:bg-graphite-light"
              aria-label={tr('cancel')}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="p-6 space-y-5">
          {isOnboarding && (
            <div className="space-y-2">
              <h1 className="text-xl font-semibold text-white">{tr('onboardingTitle')}</h1>
              <p className="text-sm text-muted-text leading-relaxed">{tr('onboardingSubtitle')}</p>
            </div>
          )}

          {/* Quick Demo Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleImportDemo('us')}
              className="flex items-center justify-center gap-2 rounded-xl bg-carmine/15 hover:bg-carmine/25 border border-carmine/40 text-white px-3.5 py-2.5 text-sm font-medium transition disabled:opacity-50"
            >
              <Play className="w-4 h-4 text-carmine fill-carmine" />
              {tr('tryDemoUs')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleImportDemo('es')}
              className="flex items-center justify-center gap-2 rounded-xl bg-graphite-light hover:bg-white/10 border border-white/10 text-white px-3.5 py-2.5 text-sm font-medium transition disabled:opacity-50"
            >
              <Play className="w-4 h-4 text-carmine" />
              {tr('tryDemoEs')}
            </button>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 rounded-xl bg-cinema-black p-1 border border-white/10">
            <button
              type="button"
              onClick={() => {
                setTab('M3U');
                setErrorMsg(null);
              }}
              className={`py-2 rounded-lg text-sm font-medium transition ${
                tab === 'M3U' ? 'bg-graphite-light text-white shadow' : 'text-muted-text hover:text-white'
              }`}
            >
              {tr('tabM3u')}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('XTREAM');
                setErrorMsg(null);
              }}
              className={`py-2 rounded-lg text-sm font-medium transition ${
                tab === 'XTREAM' ? 'bg-graphite-light text-white shadow' : 'text-muted-text hover:text-white'
              }`}
            >
              {tr('tabXtream')}
            </button>
          </div>

          <div className="space-y-3">
            <input
              type="text"
              value={listName}
              onChange={(e) => setListName(e.target.value)}
              placeholder={tr('sourceNameOptional')}
              disabled={busy}
              className="w-full rounded-xl bg-cinema-black border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
            />

            {tab === 'M3U' ? (
              <>
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-muted-text">{tr('m3uUrlLabel')}</label>
                  <input
                    type="url"
                    value={listUrl}
                    onChange={(e) => setListUrl(e.target.value)}
                    placeholder="https://..."
                    disabled={busy}
                    className="w-full rounded-xl bg-cinema-black border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-muted-text">{tr('m3uFileLabel')}</label>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) void handleImportFile(file);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`cursor-pointer rounded-xl border border-dashed px-4 py-5 flex flex-col items-center justify-center gap-2 text-center transition ${
                      dragActive
                        ? 'border-carmine bg-carmine/10'
                        : 'border-white/15 bg-cinema-black/60 hover:border-white/30'
                    }`}
                  >
                    {dragActive ? (
                      <FileUp className="w-6 h-6 text-carmine" />
                    ) : (
                      <Upload className="w-5 h-5 text-muted-text" />
                    )}
                    <span className="text-xs text-muted-text">{tr('dropM3uHint')}</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".m3u,.m3u8,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleImportFile(file);
                      }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <input
                  type="text"
                  value={server}
                  onChange={(e) => setServer(e.target.value)}
                  placeholder={tr('xtreamServerLabel')}
                  disabled={busy}
                  className="w-full rounded-xl bg-cinema-black border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
                />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={tr('xtreamUserLabel')}
                  disabled={busy}
                  className="w-full rounded-xl bg-cinema-black border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
                />
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={tr('xtreamPassLabel')}
                    disabled={busy}
                    className="w-full rounded-xl bg-cinema-black border border-white/10 pl-3.5 pr-10 py-2.5 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-text hover:text-white"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-carmine-container/60 border border-carmine/50 px-3.5 py-2.5 text-xs text-error-dark">
              {errorMsg}
            </div>
          )}

          {busy && (
            <div className="flex items-center gap-2.5 text-sm text-muted-text">
              <Loader2 className="w-4 h-4 text-carmine animate-spin" />
              <span>{progressText}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            {isOnboarding ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setOnboardingCompleted(true);
                  onClose();
                }}
                className="text-sm text-muted-text hover:text-white px-2 py-2"
              >
                {tr('skipExplore')}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="text-sm text-muted-text hover:text-white px-3 py-2 rounded-xl hover:bg-graphite-light"
              >
                {tr('cancel')}
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void (tab === 'M3U' ? handleImportM3uUrl() : handleImportXtream())}
              className="rounded-xl bg-carmine hover:bg-red-500 text-white font-semibold px-5 py-2.5 text-sm transition disabled:opacity-50"
            >
              {busy ? tr('importing') : tr('importBtn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
