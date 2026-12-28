import { audioEngine } from '../audio/AudioEngine';
import { accessHeaders } from '../voiceprofile/voiceApi';
import type { SpeakingStyle } from './text';

const MIME = 'audio/mpeg';

/** Thrown when speech never started, so it is safe to say it again another way. */
export class VoiceUnavailableError extends Error {}

export interface StreamedVoiceOptions {
  rate: number;
  style: SpeakingStyle;
  /** The user's own voice. Absent for the default one. */
  voiceId?: string;
  expressiveness?: number;
  expressive?: boolean;
  accent?: string;
}

/** Asks the server for speech. Resolves only once audio is on its way. */
export async function requestSpeech(text: string, options: StreamedVoiceOptions, signal?: AbortSignal): Promise<Response> {
  const response = await fetch('/api/speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(options.voiceId ? accessHeaders() : {}) },
    body: JSON.stringify({ text, ...options }),
    signal,
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    throw new VoiceUnavailableError('Voice service unreachable');
  });
  if (!response.ok || !response.body) throw new VoiceUnavailableError(`Voice service: ${response.status}`);
  return response;
}

/**
 * Plays provider speech from `/api/speech` through the analyser. Playback
 * starts as soon as enough has arrived where the browser can stream MP3;
 * elsewhere the clip is downloaded first. Resolves with its length in seconds
 * before any change of playback rate, or 0 if it was cut short.
 */
export async function speakWithStream(
  text: string,
  options: StreamedVoiceOptions,
  signal: AbortSignal,
  playbackRate = 1,
): Promise<number> {
  const context = await audioEngine.unlock();
  if (!context || context.state !== 'running') throw new VoiceUnavailableError('Audio output is blocked');

  const response = await requestSpeech(text, options, signal);
  const audio = new Audio();
  audio.defaultPlaybackRate = playbackRate;
  audio.playbackRate = playbackRate;
  const node = context.createMediaElementSource(audio);
  const release = audioEngine.connectOutput(node);
  let url = '';
  try {
    const canStream = typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(MIME);
    let feeding: Promise<void> = Promise.resolve();
    if (canStream) {
      const source = new MediaSource();
      url = URL.createObjectURL(source);
      audio.src = url;
      feeding = feed(source, response.body!, signal);
      // Failures surface through the race below; this only marks it handled.
      feeding.catch(() => undefined);
    } else {
      url = URL.createObjectURL(await response.blob());
      audio.src = url;
    }
    await Promise.race([playToEnd(audio, signal), rejectionOnly(feeding)]);
    return audio.ended ? audio.currentTime : 0;
  } catch (error) {
    if (!signal.aborted && audio.currentTime === 0) throw new VoiceUnavailableError(String(error));
    throw error;
  } finally {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    release();
    if (url) URL.revokeObjectURL(url);
  }
}

/** Settles only if the promise fails; success is signalled by playback ending. */
const rejectionOnly = (promise: Promise<void>) =>
  new Promise<never>((_, reject) => {
    promise.catch(reject);
  });

function playToEnd(audio: HTMLAudioElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve();
    signal.addEventListener('abort', () => resolve(), { once: true });
    audio.onended = () => resolve();
    audio.onerror = () => reject(new Error(audio.error?.message || 'Audio playback failed'));
    audio.play().catch(reject);
  });
}

async function feed(source: MediaSource, body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<void> {
  if (source.readyState !== 'open') {
    await new Promise((resolve) => source.addEventListener('sourceopen', resolve, { once: true }));
  }
  const buffer = source.addSourceBuffer(MIME);
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (signal.aborted || source.readyState !== 'open') return void reader.cancel().catch(() => undefined);
    if (done) break;
    await new Promise<void>((resolve, reject) => {
      buffer.addEventListener('updateend', () => resolve(), { once: true });
      buffer.addEventListener('error', () => reject(new Error('Audio could not be decoded')), { once: true });
      buffer.appendBuffer(value as BufferSource);
    });
  }
  source.endOfStream();
}
