import { parseMemoryUpdate, type MemoryUpdate } from '../memory/records';
import type { ConversationTurn } from './ConversationMemoryService';
import { getDemoResponse } from './demoResponses';

export interface AssistantReply {
  text: string;
  /** model: a real reply. demo: scripted. limited: the server declined for now. */
  source: 'model' | 'demo' | 'limited';
  /** Changes the model proposes to structured memory. Only with source 'model'. */
  memory?: MemoryUpdate;
}

/** What the server says is configured. Null means it could not be reached. */
export interface ServerStatus {
  model: boolean;
  voice: boolean;
  /** A provider key exists, so a personal voice can be used even without a default one. */
  voiceKey: boolean;
  /** Who may use the personal voice: this machine, whoever has the passcode, or nobody. */
  owner: 'local' | 'passcode' | 'closed';
}

/**
 * Talks to the app's own `/api` functions, which hold the keys server-side. No
 * provider credentials exist in this bundle by design: the browser never sees
 * a key, so there is nothing here for a visitor to extract.
 */
export class AssistantService {
  async getStatus(): Promise<ServerStatus | null> {
    try {
      const response = await fetch('/api/status');
      if (!response.ok) return null;
      const data = (await response.json()) as Partial<ServerStatus>;
      return {
        model: data.model === true,
        voice: data.voice === true,
        voiceKey: data.voiceKey === true,
        owner: data.owner === 'local' || data.owner === 'passcode' ? data.owner : 'closed',
      };
    } catch {
      return null;
    }
  }

  /** Rejects only when `signal` aborts; every other failure becomes a usable reply. */
  async getChatResponse(
    message: string,
    history: ConversationTurn[] = [],
    signal?: AbortSignal,
  ): Promise<AssistantReply> {
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message, history }),
        signal,
      });

      if (response.ok) {
        const data = (await response.json()) as { reply?: string; memory?: unknown };
        if (data.reply) return { text: data.reply, source: 'model', memory: parseMemoryUpdate(data.memory) };
      }

      // A rate-limited demo should say so plainly rather than fall back
      // silently, otherwise the limit looks like the model being evasive.
      if (response.status === 429) {
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        return {
          text: data.message ?? 'Too many requests just now. Give it a moment.',
          source: 'limited',
        };
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
    // Usually a 503: no key configured, an expected state for a public demo.
    return { text: getDemoResponse(message), source: 'demo' };
  }
}
