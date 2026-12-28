import { onlyCues, withoutCues } from '../voiceprofile/delivery';
import type { PersonalDelivery } from '../voiceprofile/personalise';
import { browserVoiceAvailable, speakWithBrowser } from './browserVoice';
import { speakWithStream, VoiceUnavailableError } from './streamedVoice';
import { speakingStyle, toSpeakable } from './text';

export interface SpeakOptions {
  rate: number;
  browserVoice: string;
  useStreamed: boolean;
  /** The user's own voice, to be used instead of the provider's default. */
  personal?: PersonalDelivery & {
    /** Called with how fast the voice spoke when the whole reply was heard. */
    onPace: (wordsPerMinute: number) => void;
  };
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
    const cued = toSpeakable(text);
    const speakable = withoutCues(cued);

    try {
      if (!speakable) return 'cancelled';
      if (options.useStreamed) {
        try {
          const { personal } = options;
          const rate = Math.min(1.2, Math.max(0.7, options.rate * (personal?.rate ?? 1)));
          const seconds = await speakWithStream(
            personal?.expressive ? onlyCues(cued) : speakable,
            {
              rate: personal?.expressive ? 1 : rate,
              style: speakingStyle(speakable),
              voiceId: personal?.voiceId,
              expressiveness: personal?.expressiveness,
              expressive: personal?.expressive,
              accent: personal?.accent,
            },
            signal,
            // The expressive model cannot change its speed, so the player does.
            personal?.expressive ? rate : 1,
          );
          const words = speakable.split(' ').length;
          if (seconds > 0 && words >= 8) personal?.onPace(words / (seconds / 60) / (personal.expressive ? 1 : rate));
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
