import { audioEngine } from '../audio/AudioEngine';
import { decode } from './recordings';

/** Room echo can outlive the sound itself. */
const QUIET_MS = 600;

/**
 * Records the microphone for cloning. Unlike the listening microphone it asks
 * for no noise suppression or level control: those alter the voice being cloned.
 */
export class VoiceRecorder {
  analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private readonly chunks: Blob[] = [];
  private overlapped = false;
  private watch: ReturnType<typeof setInterval> | undefined;
  private cancelled = false;

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('This browser cannot record audio.');
    }
    const context = await audioEngine.unlock();
    this.stream = await navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .catch(() => {
        throw new Error('The microphone is unavailable, or permission was refused.');
      });
    // JARVIS may have been interrupted a moment ago. Starting now would spoil the whole take.
    while (!this.cancelled && audioEngine.outputWithin(QUIET_MS)) await new Promise((resolve) => setTimeout(resolve, 50));
    if (this.cancelled || !context) return this.release();

    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 2048;
    context.createMediaStreamSource(this.stream).connect(this.analyser);
    this.recorder = new MediaRecorder(this.stream, { audioBitsPerSecond: 256_000 });
    this.recorder.ondataavailable = ({ data }) => void this.chunks.push(data);
    this.watch = setInterval(() => (this.overlapped ||= audioEngine.outputWithin(QUIET_MS)), 50);
    this.recorder.start();
  }

  /** The recorded samples. Refuses anything that JARVIS may be heard in. */
  async stop(): Promise<Float32Array> {
    const { recorder } = this;
    if (!recorder || recorder.state === 'inactive') {
      this.release();
      throw new Error('Nothing was recorded.');
    }
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });
    this.release();
    if (this.overlapped) throw new Error('JARVIS made a sound during that recording, so it was discarded. Please try again.');
    return decode(new Blob(this.chunks, { type: recorder.mimeType })).catch(() => {
      throw new Error('That recording could not be read. Please try again.');
    });
  }

  cancel(): void {
    this.cancelled = true;
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.release();
  }

  private release(): void {
    clearInterval(this.watch);
    this.analyser?.disconnect();
    this.analyser = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }
}
