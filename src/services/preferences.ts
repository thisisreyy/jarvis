export interface Preferences {
  /** Play the startup sequence on load. */
  startup: boolean;
  /** Startup sound. */
  sound: boolean;
  /** Read replies aloud. */
  speak: boolean;
  rate: number;
  /** Name of a browser voice, or empty for the automatic choice. */
  browserVoice: string;
  /** Use the streamed provider voice when the server has one. */
  preferStreamed: boolean;
  /** Pressing the microphone leaves it on, rather than taking one message. */
  handsFree: boolean;
  /** The microphone was left on, so it comes back on next time. */
  micOn: boolean;
  /** Hands-free, ignore voices that do not match the user's. */
  onlyMyVoice: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  startup: true,
  sound: true,
  speak: true,
  rate: 1,
  browserVoice: '',
  preferStreamed: true,
  handsFree: true,
  micOn: false,
  onlyMyVoice: false,
};

const KEY = 'jarvis_preferences';

/** Anything missing or malformed falls back to its default. */
export function loadPreferences(): Preferences {
  const result = { ...DEFAULT_PREFERENCES };
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Preferences> | null;
    if (!stored) return result;
    for (const key of ['startup', 'sound', 'speak', 'preferStreamed', 'handsFree', 'micOn', 'onlyMyVoice'] as const) {
      const value = stored[key];
      if (typeof value === 'boolean') result[key] = value;
    }
    if (typeof stored.rate === 'number') result.rate = Math.min(1.2, Math.max(0.7, stored.rate));
    if (typeof stored.browserVoice === 'string') result.browserVoice = stored.browserVoice;
  } catch {
    // Unreadable settings are not worth failing over.
  }
  return result;
}

export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(preferences));
  } catch {
    // Private browsing or a full quota: the setting simply lasts this session.
  }
}
