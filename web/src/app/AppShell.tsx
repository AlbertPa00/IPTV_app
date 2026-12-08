import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, Pause, Play, Settings, Square, Tv } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '@/core/common/i18n';
import { usePrefsStore } from '@/core/common/prefs';
import { BrandMark, Wordmark } from '@/core/designsystem/BrandMark';
import { BrandSplash } from '@/core/designsystem/BrandSplash';
import { ChannelLogo } from '@/core/designsystem/ChannelLogo';
import { probeCfProxy } from '@/core/network/proxyUrl';
import { db } from '@/core/storage/db';
import { LiveTvView } from '@/features/catalog/LiveTvView';
import { GuideView } from '@/features/epg/GuideView';
import { PlayerOverlay } from '@/features/player/PlayerView';
import { playbackController, usePlaybackStore } from '@/features/player/playbackSession';
import { AddSourceModal } from '@/features/source/AddSourceModal';
import { SettingsView } from '@/features/source/SettingsView';

type TabRoute = 'live' | 'guide' | 'settings';

export function AppShell() {
  const tr = useT();
  const onboardingCompleted = usePrefsStore((s) => s.onboardingCompleted);

  const [splashDone, setSplashDone] = useState(false);
  const [activeTab, setActiveTab] = useState<TabRoute>('live');
  const [visitedTabs, setVisitedTabs] = useState<Set<TabRoute>>(() => new Set(['live']));
  const [showAddSource, setShowAddSource] = useState(false);

  const sourcesCount = useLiveQuery(() => db.sources.count(), [], undefined);
  const playback = usePlaybackStore();
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    void probeCfProxy();
  }, []);

  useEffect(() => {
    if (videoRef.current) {
      playbackController.attachVideoElement(videoRef.current);
    }
  }, []);

  const switchTab = (tab: TabRoute) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
  };

  const handleSplashComplete = useCallback(() => {
    setSplashDone(true);
  }, []);

  const showOnboarding = splashDone && sourcesCount === 0 && !onboardingCompleted;

  const videoObjectClass =
    playback.aspectMode === 'cover'
      ? 'object-cover'
      : playback.aspectMode === 'zoom'
        ? 'object-cover scale-110'
        : 'object-contain';

  const navItems: Array<{ id: TabRoute; label: string; icon: typeof Tv }> = [
    { id: 'live', label: tr('navLive'), icon: Tv },
    { id: 'guide', label: tr('navGuide'), icon: CalendarDays },
    { id: 'settings', label: tr('navSettings'), icon: Settings },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden bg-cinema-black text-white flex flex-col md:flex-row">
      {!splashDone && <BrandSplash onComplete={handleSplashComplete} />}

      {/* Desktop / Large-Screen Left Navigation Rail */}
      <aside className="hidden md:flex w-60 shrink-0 bg-graphite border-r border-white/10 flex-col justify-between p-3">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2 pt-2">
            <BrandMark size={32} />
            <Wordmark sizeClass="text-lg" />
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                    active
                      ? 'bg-carmine text-white shadow-sm'
                      : 'text-muted-text hover:text-white hover:bg-graphite-light'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Pinned "Now Playing" Mini-Player Card (mirrors Android TV rail shortcut) */}
        {playback.channel && (
          <div className="rounded-xl bg-cinema-black border border-white/10 p-3 space-y-2.5">
            <button
              type="button"
              onClick={() => playbackController.openPlayerScreen(true)}
              className="w-full flex items-center gap-2.5 text-left group"
            >
              <ChannelLogo src={playback.channel.logoUrl} name={playback.channel.name} sizeClass="w-9 h-9" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase tracking-wider text-carmine font-semibold">{tr('nowPlaying')}</p>
                <p className="text-xs font-medium text-white truncate group-hover:underline">
                  {playback.channel.name}
                </p>
              </div>
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => playbackController.togglePlayPause()}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-graphite-light hover:bg-white/15 py-1.5 text-xs text-white"
              >
                {playback.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => playbackController.stop()}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-graphite-light hover:bg-white/15 px-3 py-1.5 text-xs text-muted-text hover:text-white"
                title={tr('stopPlayback')}
              >
                <Square className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area (preserves visited tab state) */}
      <main className="flex-1 min-w-0 h-full relative overflow-hidden">
        <div className={activeTab === 'live' ? 'h-full' : 'hidden'}>
          <LiveTvView onOpenAddSource={() => setShowAddSource(true)} />
        </div>
        {visitedTabs.has('guide') && (
          <div className={activeTab === 'guide' ? 'h-full' : 'hidden'}>
            <GuideView />
          </div>
        )}
        {visitedTabs.has('settings') && (
          <div className={activeTab === 'settings' ? 'h-full' : 'hidden'}>
            <SettingsView onOpenAddSource={() => setShowAddSource(true)} />
          </div>
        )}
      </main>

      {/* Mobile Mini-Player + Bottom Bar */}
      {playback.channel && !playback.isPlayerOpen && (
        <div className="md:hidden fixed bottom-16 inset-x-2 z-20 rounded-xl bg-graphite/95 backdrop-blur border border-white/15 px-3 py-2 flex items-center gap-3 shadow-xl">
          <button
            type="button"
            onClick={() => playbackController.openPlayerScreen(true)}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
          >
            <ChannelLogo src={playback.channel.logoUrl} name={playback.channel.name} sizeClass="w-8 h-8" />
            <div className="min-w-0">
              <p className="text-[10px] text-carmine font-semibold uppercase">{tr('nowPlaying')}</p>
              <p className="text-xs font-medium text-white truncate">{playback.channel.name}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => playbackController.togglePlayPause()}
            className="p-2 rounded-lg bg-graphite-light text-white"
          >
            {playback.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => playbackController.stop()}
            className="p-2 rounded-lg bg-graphite-light text-muted-text hover:text-white"
          >
            <Square className="w-4 h-4" />
          </button>
        </div>
      )}

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-20 h-16 bg-graphite border-t border-white/10 grid grid-cols-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                active ? 'text-carmine' : 'text-muted-text'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Persistent Singleton <video> Host */}
      <div
        className={
          playback.channel && playback.isPlayerOpen
            ? 'fixed inset-0 z-20 bg-black flex items-center justify-center'
            : 'fixed w-px h-px opacity-0 pointer-events-none -left-full'
        }
      >
        <video ref={videoRef} playsInline className={`w-full h-full ${videoObjectClass}`} />
      </div>

      <PlayerOverlay />

      {(showOnboarding || showAddSource) && (
        <AddSourceModal
          isOnboarding={showOnboarding && !showAddSource}
          onClose={() => setShowAddSource(false)}
          onSuccess={() => {
            setShowAddSource(false);
            switchTab('live');
          }}
        />
      )}
    </div>
  );
}
