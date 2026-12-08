import { create } from 'zustand';

export type AppLanguage = 'es' | 'en';
export type BufferProfile = 'auto' | 'low' | 'high';
export type ProxyMode = 'auto' | 'direct' | 'cf' | 'custom';

interface PrefsState {
  language: AppLanguage;
  bufferProfile: BufferProfile;
  proxyMode: ProxyMode;
  customProxyTemplate: string;
  onboardingCompleted: boolean;
  lastChannelId: number | null;
  setLanguage: (language: AppLanguage) => void;
  setBufferProfile: (profile: BufferProfile) => void;
  setProxyMode: (mode: ProxyMode) => void;
  setCustomProxyTemplate: (template: string) => void;
  setOnboardingCompleted: (done: boolean) => void;
  setLastChannelId: (channelId: number | null) => void;
}

const STORAGE_KEY = 'cerocast.prefs.v1';

function detectDefaultLanguage(): AppLanguage {
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('es')) {
    return 'es';
  }
  return 'en';
}

function loadInitial(): Omit<
  PrefsState,
  | 'setLanguage'
  | 'setBufferProfile'
  | 'setProxyMode'
  | 'setCustomProxyTemplate'
  | 'setOnboardingCompleted'
  | 'setLastChannelId'
> {
  const defaults = {
    language: detectDefaultLanguage(),
    bufferProfile: 'auto' as BufferProfile,
    proxyMode: 'auto' as ProxyMode,
    customProxyTemplate: '',
    onboardingCompleted: false,
    lastChannelId: null as number | null,
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<typeof defaults>;
    return {
      language: parsed.language === 'es' || parsed.language === 'en' ? parsed.language : defaults.language,
      bufferProfile:
        parsed.bufferProfile === 'low' || parsed.bufferProfile === 'high' || parsed.bufferProfile === 'auto'
          ? parsed.bufferProfile
          : defaults.bufferProfile,
      proxyMode:
        parsed.proxyMode === 'auto' ||
        parsed.proxyMode === 'direct' ||
        parsed.proxyMode === 'cf' ||
        parsed.proxyMode === 'custom'
          ? parsed.proxyMode
          : defaults.proxyMode,
      customProxyTemplate:
        typeof parsed.customProxyTemplate === 'string' ? parsed.customProxyTemplate : defaults.customProxyTemplate,
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
      lastChannelId: typeof parsed.lastChannelId === 'number' ? parsed.lastChannelId : null,
    };
  } catch {
    return defaults;
  }
}

function persist(state: PrefsState) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        language: state.language,
        bufferProfile: state.bufferProfile,
        proxyMode: state.proxyMode,
        customProxyTemplate: state.customProxyTemplate,
        onboardingCompleted: state.onboardingCompleted,
        lastChannelId: state.lastChannelId,
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export const usePrefsStore = create<PrefsState>((set, get) => ({
  ...loadInitial(),
  setLanguage: (language) => {
    set({ language });
    persist(get());
  },
  setBufferProfile: (bufferProfile) => {
    set({ bufferProfile });
    persist(get());
  },
  setProxyMode: (proxyMode) => {
    set({ proxyMode });
    persist(get());
  },
  setCustomProxyTemplate: (customProxyTemplate) => {
    set({ customProxyTemplate });
    persist(get());
  },
  setOnboardingCompleted: (onboardingCompleted) => {
    set({ onboardingCompleted });
    persist(get());
  },
  setLastChannelId: (lastChannelId) => {
    set({ lastChannelId });
    persist(get());
  },
}));
