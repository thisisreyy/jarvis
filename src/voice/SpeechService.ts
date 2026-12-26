import { browserVoiceAvailable, speakWithBrowser } from './browserVoice';
import { speakWithStream, VoiceUnavailableError } from './streamedVoice';
import { speakingStyle, toSpeakable } from './text';

export interface SpeakOptions {
  rate: number;
  browserVoice: string;
  useStreamed: boolean;
}

export type SpeechOutcome = 'streamed' | 'browser' | 'cancelled' | 'failed';

/** Speaks one thing at a time: the provider voice first, the browser's if that cannot start. */
export class SpeechService {
  private current: AbortController | null = null;

  async speak(text: string, options: SpeakOptions): Promise<SpeechOutcome> {
    this.stop();
    const controller = new AbortController();
    this.current = controller;
    const { signal } = controller;
    const speakable = toSpeakable(text);

    try {
      if (!speakable) return 'cancelled';
      if (options.useStreamed) {
        try {
          await speakWithStream(speakable, { rate: options.rate, style: speakingStyle(speakable) }, signal);
          return signal.aborted ? 'cancelled' : 'streamed';
        } catch (error) {
          if (signal.aborted) return 'cancelled';
          // Part of it was already heard; starting over would repeat it.
          if (!(error instanceof VoiceUnavailableError)) throw error;
          console.warn('Provider voice unavailable, using the browser voice:', error.message);
        }
      }
      if (!browserVoiceAvailable()) return 'failed';
      await speakWithBrowser(speakable, { rate: options.rate, voiceName: options.browserVoice }, signal);
      return signal.aborted ? 'cancelled' : 'browser';
    } catch (error) {
      if (signal.aborted) return 'cancelled';
      console.error('Speech failed:', error);
      return 'failed';
    } finally {
      if (this.current === controller) this.current = null;
    }
  }

  stop(): void {
    this.current?.abort();
    this.current = null;
  }
}
