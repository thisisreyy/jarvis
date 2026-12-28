import { audioEngine } from '../audio/AudioEngine';
import { FrameAnalyser, type Measurement } from './acoustics';

const POLL_MS = 25;
/** Room echo of JARVIS's last word can outlive the sound itself. */
const ECHO_TAIL_MS = 600;

/**
 * Evidence that audio came from the microphone. The class is not exported, only
 * its type, so nothing outside this file can present other audio as this.
 */
class MicCapture {
  private readonly origin = 'microphone';
  constructor(
    readonly measurement: Measurement | null,
    readonly prints: number[][],
    /** JARVIS made a sound while this was being captured. */
    readonly overlapped: boolean,
  ) {
    void this.origin;
  }
}
export type { MicCapture };

/** Listens alongside speech recognition and keeps numbers only: the sound itself is never stored. */
export class MicrophoneTap {
  private analyser: FrameAnalyser | null = null;
  private overlapped = false;
  private stop = () => {};

  /** The microphone must already be running. */
  start(): boolean {
    this.discard();
    const tap = audioEngine.tapMicrophone();
    if (!tap) return false;
    const { node, disconnect } = tap;
    const frame = new Float32Array(node.fftSize);
    const analyser = new FrameAnalyser(node.context.sampleRate);
    const timer = setInterval(() => {
      if (audioEngine.outputActive) this.overlapped = true;
      if (audioEngine.outputWithin(ECHO_TAIL_MS)) return;
      node.getFloatTimeDomainData(frame);
      analyser.push(frame, performance.now());
    }, POLL_MS);
    this.analyser = analyser;
    this.stop = () => {
      clearInterval(timer);
      disconnect();
    };
    return true;
  }

  finish(): MicCapture | null {
    const { analyser, overlapped } = this;
    this.discard();
    return analyser && new MicCapture(analyser.measure(), analyser.prints(), overlapped);
  }

  discard(): void {
    this.stop();
    this.stop = () => {};
    this.analyser = null;
    this.overlapped = false;
  }
}
