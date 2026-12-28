import { audioEngine } from '../audio/AudioEngine';

let stopCurrent = () => {};

/**
 * Plays a clip through the output analyser: the entity follows it, and the
 * learning pipeline knows the app is making a sound. One clip at a time.
 */
export async function playClip(blob: Blob, onEnd: () => void): Promise<() => void> {
  stopCurrent();
  const context = await audioEngine.unlock();
  if (!context) throw new Error('Audio output is unavailable.');
  const source = context.createBufferSource();
  source.buffer = await context.decodeAudioData(await blob.arrayBuffer());
  stopCurrent();
  const release = audioEngine.connectOutput(source);
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    release();
    onEnd();
  };
  source.onended = finish;
  source.start();
  stopCurrent = () => {
    if (ended) return;
    source.stop();
    finish();
  };
  return stopCurrent;
}
