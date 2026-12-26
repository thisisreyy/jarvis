import { audioEngine } from '../audio/AudioEngine';
import { splitIntoChunks } from './text';

export interface BrowserVoiceOptions {
  rate: number;
  voiceName: string;
}

export const browserVoiceAvailable = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

const PREFERRED = ['Daniel', 'Google UK English Male', 'Microsoft Ryan', 'Microsoft George', 'Arthur'];

export function chooseVoice(
  voices: readonly SpeechSynthesisVoice[],
  name: string,
): SpeechSynthesisVoice | undefined {
  return (
    voices.find((voice) => voice.name === name) ??
    PREFERRED.map((preferred) => voices.find((voice) => voice.name.includes(preferred))).find(Boolean) ??
    voices.find((voice) => voice.lang.startsWith('en-GB')) ??
    voices.find((voice) => voice.lang.startsWith('en'))
  );
}

/**
 * Built-in speech. The browser gives no access to this audio, so nothing here
 * can be spectrum-analysed; the engine's word-boundary events are the only
 * real timing available, and they are what the entity follows.
 */
export async function speakWithBrowser(
  text: string,
  { rate, voiceName }: BrowserVoiceOptions,
  signal: AbortSignal,
): Promise<void> {
  if (!browserVoiceAvailable()) throw new Error('Speech synthesis is not supported');
  speechSynthesis.cancel();
  const stop = () => speechSynthesis.cancel();
  signal.addEventListener('abort', stop);
  audioEngine.setWordTimed(true);
  try {
    for (const chunk of splitIntoChunks(text)) {
      if (signal.aborted) return;
      await speakChunk(chunk, rate, voiceName, signal);
    }
  } finally {
    signal.removeEventListener('abort', stop);
    audioEngine.setWordTimed(false);
  }
}

function speakChunk(chunk: string, rate: number, voiceName: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    const voice = chooseVoice(speechSynthesis.getVoices(), voiceName);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? 'en-GB';
    utterance.rate = rate * 0.97;
    utterance.pitch = 0.82;

    const finish = (error?: Error) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => finish();
    // Some browsers never fire onend if speech is interrupted, which would
    // leave the interface stuck in its speaking state.
    const timeout = setTimeout(() => finish(), (chunk.length * 100) / rate + 4000);

    signal.addEventListener('abort', onAbort);
    utterance.onboundary = (event) => {
      if (event.name === 'word') audioEngine.pulseWord(event.charLength || 5);
    };
    utterance.onend = () => finish();
    utterance.onerror = (event) => {
      const cancelled = event.error === 'interrupted' || event.error === 'canceled';
      finish(cancelled ? undefined : new Error(`Speech synthesis: ${event.error}`));
    };
    speechSynthesis.speak(utterance);
  });
}
