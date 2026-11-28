import { create } from 'zustand';

const MAX_DEBUG_ENTRIES = 50;

export interface DebugErrorEntry {
  id: string;
  timestamp: string;
  source: string;
  title: string;
  message: string;
  detailText: string;
}

interface DebugLogState {
  entries: DebugErrorEntry[];
  record: (entry: Omit<DebugErrorEntry, 'id' | 'timestamp'>) => void;
  clear: () => void;
}

let sequence = 0;

/**
 * Bounded in-memory log of application errors for Debug Mode.
 *
 * Captures network failures, API errors, background job failures, and
 * unexpected exceptions so they can be inspected and copied from Settings.
 */
export const useDebugLog = create<DebugLogState>((set) => ({
  entries: [],

  record: (entry) => {
    sequence += 1;
    const next: DebugErrorEntry = {
      ...entry,
      id: `${Date.now()}-${sequence}`,
      timestamp: new Date().toISOString(),
    };

    set((state) => ({
      entries: [next, ...state.entries].slice(0, MAX_DEBUG_ENTRIES),
    }));
  },

  clear: () => set({ entries: [] }),
}));
