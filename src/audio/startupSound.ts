import { audioEngine } from './AudioEngine';

/**
 * Synthesised power-up: a low swell, a rising filtered breath, then a soft open
 * fifth as the interface arrives. Routed through the analyser, so the entity
 * responds to the actual sound. Returns a function that fades it out early.
 */
export async function playStartupSound(duration: number): Promise<() => void> {
  const context = await audioEngine.unlock();
  if (!context || context.state !== 'running') return () => undefined;

  const now = context.currentTime;
  const end = now + duration;
  const master = context.createGain();
  master.gain.value = 0.32;
  const release = audioEngine.connectOutput(master);

  const swell = context.createOscillator();
  const swellGain = context.createGain();
  swell.type = 'sine';
  swell.frequency.setValueAtTime(38, now);
  swell.frequency.exponentialRampToValueAtTime(82, end - 1);
  swellGain.gain.setValueAtTime(0.0001, now);
  swellGain.gain.exponentialRampToValueAtTime(0.7, now + duration * 0.55);
  swellGain.gain.exponentialRampToValueAtTime(0.0001, end);
  swell.connect(swellGain).connect(master);
  swell.start(now);
  swell.stop(end);

  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const breath = context.createBufferSource();
  breath.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 2.5;
  filter.frequency.setValueAtTime(160, now);
  filter.frequency.exponentialRampToValueAtTime(2600, now + duration * 0.75);
  const breathGain = context.createGain();
  breathGain.gain.setValueAtTime(0.0001, now);
  breathGain.gain.exponentialRampToValueAtTime(0.16, now + duration * 0.6);
  breathGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.85);
  breath.connect(filter).connect(breathGain).connect(master);
  breath.start(now);

  const chimeAt = now + duration * 0.72;
  for (const [frequency, gain] of [
    [220, 0.2],
    [330, 0.13],
    [660, 0.045],
  ]) {
    const tone = context.createOscillator();
    const toneGain = context.createGain();
    tone.frequency.value = frequency;
    toneGain.gain.setValueAtTime(0.0001, chimeAt);
    toneGain.gain.exponentialRampToValueAtTime(gain, chimeAt + 0.12);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, end + 0.6);
    tone.connect(toneGain).connect(master);
    tone.start(chimeAt);
    tone.stop(end + 0.6);
  }

  const timer = setTimeout(release, (duration + 0.7) * 1000);
  return () => {
    master.gain.setTargetAtTime(0, context.currentTime, 0.08);
    clearTimeout(timer);
    setTimeout(release, 400);
  };
}
