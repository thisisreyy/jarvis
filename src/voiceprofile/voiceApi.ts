import type { ServerStatus } from '../services/AssistantService';
import type { Interpretation } from './profile';

export interface CloneStatus {
  name: string;
  category: string;
  needsVerification: boolean;
  verified: boolean;
  samples: number;
  training: Record<string, string>;
  model: string;
}

/** Session storage: gone when the tab closes, so a shared machine does not keep it. */
const untilClosed = (key: string) => ({
  get: (): string => {
    try {
      return sessionStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  },
  set: (value: string) => (value ? sessionStorage.setItem(key, value) : sessionStorage.removeItem(key)),
});
const passcode = untilClosed('jarvis_owner_passcode');
const visitorKey = untilClosed('jarvis_visitor_voice_key');
export const getPasscode = passcode.get;
export const setPasscode = passcode.set;
/** A visitor's key to their own ElevenLabs account. The site owner's key never reaches the browser. */
export const getVisitorKey = visitorKey.get;
export const setVisitorKey = visitorKey.set;
export const looksLikeVoiceKey = (value: string) => /^[A-Za-z0-9_]{20,128}$/.test(value);

/** Whether this visitor may reach the personal voice at all. The server decides for certain. */
export const mayUsePersonalVoice = (server: ServerStatus | null): boolean =>
  server !== null &&
  (getVisitorKey() !== '' ||
    (server.voiceKey && (server.owner === 'local' || (server.owner === 'passcode' && getPasscode() !== ''))));

/** Ready to speak with: trained for the model in use, or for an instant clone, verified if it has to be. */
export const isReady = (status: CloneStatus): boolean =>
  status.category === 'professional' ? status.training[status.model] === 'fine_tuned' : !status.needsVerification;

export const accessHeaders = (): Record<string, string> => ({
  ...(getPasscode() && { 'x-jarvis-owner': getPasscode() }),
  ...(getVisitorKey() && { 'x-visitor-voice-key': getVisitorKey() }),
});

async function call(action: string, id: string, init: RequestInit = {}): Promise<Response> {
  const query = new URLSearchParams({ action, ...(id && { id }) });
  const response = await fetch(`/api/voice?${query}`, { ...init, headers: { ...init.headers, ...accessHeaders() } }).catch(() => {
    throw new Error('The server could not be reached.');
  });
  if (response.ok) return response;
  if (response.status === 413) throw new Error('The host rejected the upload as too large. Run JARVIS locally for this step.');
  const data = (await response.json().catch(() => ({}))) as { message?: string };
  throw new Error(data.message ?? 'That step failed.');
}

const withFiles = (field: string, files: File[], extra: Record<string, string> = {}) => {
  const body = new FormData();
  Object.entries(extra).forEach(([key, value]) => body.append(key, value));
  files.forEach((file) => body.append(field, file, file.name));
  return { method: 'POST', body };
};

/** The provider behind these is chosen by the server. Another one only has to answer the same calls. */
export const voiceApi = {
  status: async (id: string) => (await call('status', id)).json() as Promise<CloneStatus>,
  createInstant: async (name: string, files: File[]) =>
    (await call('instant', '', withFiles('files', files, { name, consent: 'own-voice' }))).json() as Promise<{
      voiceId: string;
      needsVerification: boolean;
    }>,
  createProfessional: async (name: string, language: string) =>
    (
      await call('professional', '', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, language, consent: 'own-voice' }),
      })
    ).json() as Promise<{ voiceId: string }>,
  /** One at a time, so a long set never becomes one enormous request. */
  addSample: async (id: string, file: File) => void (await call('samples', id, withFiles('files', [file]))),
  captcha: async (id: string) => (await call('captcha', id)).blob(),
  submitCaptcha: async (id: string, recording: File) => void (await call('captcha', id, withFiles('recording', [recording]))),
  train: async (id: string) => void (await call('train', id, { method: 'POST' })),
};

/** Null when there is no model or it could not answer. */
export async function interpretStyle(samples: string[]): Promise<Omit<Interpretation, 'at'> | null> {
  try {
    const response = await fetch('/api/style', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ samples }),
    });
    return response.ok ? ((await response.json()) as Omit<Interpretation, 'at'>) : null;
  } catch {
    return null;
  }
}
