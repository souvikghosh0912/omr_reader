import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { UserSettings } from '../types/api';

const SETTINGS_KEY = 'omr.settings';

interface AppSettingsState {
  settings: UserSettings;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  update: (patch: Partial<UserSettings>) => Promise<void>;
  setTheme: (theme: UserSettings['theme']) => Promise<void>;
  toggleMoreSettings: () => Promise<void>;
  toggleDebugMode: () => Promise<void>;
}

export const DEFAULT_APP_SETTINGS: UserSettings = {
  theme: 'system',
  moreSettingsEnabled: false,
  debugMode: false,
  defaultAnswerOptions: ['A', 'B', 'C', 'D'],
  markingScheme: { correct: 1, incorrect: 0, unanswered: 0 },
  scannerPreferences: {},
};

/**
 * The user's preferences.
 *
 * The settings are cached locally so the theme can be applied before the
 * first network request completes, and they are pushed to the server when
 * the app is online.
 */
export const useAppSettings = create<AppSettingsState>((set, get) => ({
  settings: DEFAULT_APP_SETTINGS,
  hydrated: false,

  hydrate: async () => {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      set({ hydrated: true });
      return;
    }

    try {
      const stored = JSON.parse(raw) as Partial<UserSettings>;
      set({
        settings: { ...DEFAULT_APP_SETTINGS, ...stored },
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  update: async (patch: Partial<UserSettings>) => {
    const next = { ...get().settings, ...patch };
    set({ settings: next });
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  },

  setTheme: async (theme: UserSettings['theme']) => {
    await get().update({ theme });
  },

  toggleMoreSettings: async () => {
    await get().update({ moreSettingsEnabled: !get().settings.moreSettingsEnabled });
  },

  toggleDebugMode: async () => {
    await get().update({ debugMode: !get().settings.debugMode });
  },
}));
