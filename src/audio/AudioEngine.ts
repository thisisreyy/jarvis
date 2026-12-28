import { analyseBands, follow, type Bands } from './bands';

export type AudioSource = 'none' | 'microphone' | 'voice-stream' | 'word-timing';

const FFT_SIZE = 1024;
/** How far back speech recognition can reach when it is started by a voice. */
const REWIND_SECONDS = 1;

/**
 * Owns the one AudioContext and turns whatever is currently audible into four
 * smoothed numbers the scene reads each frame.
 *
 * Deliberately outside React: these values change every frame, and routing
 * them through state would re-render the interface sixty times a second.
 */
export class AudioEngine {
  readonly bands: Bands = { low: 0, mid: 0, high: 0, level: 0 };
  /** Live spectrum for the HUD analyser. Only meaningful while a source is attached. */
  readonly spectrum = new Uint8Array(FFT_SIZE / 2);

  private readonly raw: Bands = { low: 0, mid: 0, high: 0, level: 0 };
  private readonly waveform = new Uint8Array(FFT_SIZE);
  private context: AudioContext | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  private delayed: MediaStreamAudioDestinationNode | null = null;
  /** Bumped on every start/stop so a late permission grant can tell it is stale. */
  private micRequest = 0;
  private activeOutputs = 0;
  private wordTimed = false;
  private wordPulse = 0;
  private outputEndedAt = -Infinity;

  get source(): AudioSource {
    if (this.activeOutputs > 0) return 'voice-stream';
    if (this.wordTimed) return 'word-timing';
    if (this.micNode) return 'microphone';
    return 'none';
  }

  /** True while anything this app plays is audible. */
  get outputActive(): boolean {
    return this.activeOutputs > 0 || this.wordTimed;
  }

  outputWithin(milliseconds: number): boolean {
    return this.outputActive || performance.now() - this.outputEndedAt < milliseconds;
  }

  /** A separate view of the microphone, for measurement. Null while the microphone is off. */
  tapMicrophone(): { node: AnalyserNode; disconnect: () => void } | null {
    const { micNode } = this;
    if (!micNode) return null;
    const node = micNode.context.createAnalyser();
    node.fftSize = 2048;
    micNode.connect(node);
    return {
      node,
      disconnect: () => {
        try {
          micNode.disconnect(node);
        } catch {
          // The microphone was stopped first, which already disconnected it.
        }
      },
    };
  }

  /** Must first be called from a user gesture, or the browser keeps it suspended. */
  async unlock(): Promise<AudioContext | null> {
    if (typeof AudioContext === 'undefined') return null;
    this.context ??= new AudioContext();
    if (this.context.state === 'suspended') await this.context.resume().catch(() => undefined);
    return this.context;
  }

  /** Resolves false when the microphone is unavailable or permission is refused. */
  async startMicrophone(): Promise<boolean> {
    if (this.micStream?.getAudioTracks().some((track) => track.readyState === 'live')) return true;
    // It was unplugged since.
    if (this.micNode) this.stopMicrophone();
    if (!navigator.mediaDevices?.getUserMedia) return false;

    const request = ++this.micRequest;
    let stream: MediaStream | null = null;
    try {
      const context = await this.unlock();
      if (!context) return false;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      // Listening may have been cancelled while the permission prompt was open.
      if (request !== this.micRequest) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      this.micAnalyser ??= this.createAnalyser(context);
      this.micStream = stream;
      this.micNode = context.createMediaStreamSource(stream);
      // Not connected to the destination: the user should not hear themselves.
      this.micNode.connect(this.micAnalyser);
      return true;
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      console.warn('Microphone analysis unavailable:', error);
      return false;
    }
  }

  /**
   * The microphone as it was a moment ago, so that a recogniser started once a
   * voice is noticed still hears its first word.
   */
  delayedMicrophone(): MediaStreamTrack | null {
    const { micNode } = this;
    if (!micNode) return null;
    if (this.delayed?.stream.getAudioTracks()[0]?.readyState !== 'live') {
      const context = micNode.context as AudioContext;
      const delay = context.createDelay(REWIND_SECONDS);
      delay.delayTime.value = REWIND_SECONDS;
      this.delayed = context.createMediaStreamDestination();
      micNode.connect(delay).connect(this.delayed);
    }
    return this.delayed.stream.getAudioTracks()[0] ?? null;
  }

  stopMicrophone(): void {
    this.micRequest++;
    this.delayed?.stream.getTracks().forEach((track) => track.stop());
    this.delayed = null;
    this.micNode?.disconnect();
    this.micStream?.getTracks().forEach((track) => track.stop());
    this.micNode = null;
    this.micStream = null;
  }

  /** Routes a node to the speakers through the analyser. Returns a disconnect function. */
  connectOutput(node: AudioNode): () => void {
    const context = node.context as AudioContext;
    if (!this.outputAnalyser) {
      this.outputAnalyser = this.createAnalyser(context);
      this.outputAnalyser.connect(context.destination);
    }
    node.connect(this.outputAnalyser);
    this.activeOutputs++;
    let connected = true;
    return () => {
      if (!connected) return;
      connected = false;
      this.activeOutputs--;
      this.outputEndedAt = performance.now();
      node.disconnect();
    };
  }

  /** Browser speech exposes no audio, only word boundaries. */
  setWordTimed(active: boolean): void {
    if (this.wordTimed && !active) this.outputEndedAt = performance.now();
    this.wordTimed = active;
    if (!active) this.wordPulse = 0;
  }

  pulseWord(length: number): void {
    this.wordPulse = Math.min(1, 0.45 + length * 0.06);
  }

  /** Called once per rendered frame. */
  update(delta: number): void {
    const { raw, bands } = this;
    raw.low = raw.mid = raw.high = raw.level = 0;

    const source = this.source;
    const analyser =
      source === 'voice-stream'
        ? this.outputAnalyser
        : source === 'microphone'
          ? this.micAnalyser
          : null;

    if (analyser && this.context) {
      analyser.getByteFrequencyData(this.spectrum);
      analyser.getByteTimeDomainData(this.waveform);
      analyseBands(this.spectrum, this.waveform, this.context.sampleRate, raw);
    } else {
      this.spectrum.fill(0);
      if (source === 'word-timing') {
        raw.low = raw.level = this.wordPulse;
        raw.mid = this.wordPulse * 0.7;
        raw.high = this.wordPulse * 0.35;
        this.wordPulse *= Math.exp(-7 * delta);
      }
    }

    bands.low = follow(bands.low, raw.low, delta);
    bands.mid = follow(bands.mid, raw.mid, delta);
    bands.high = follow(bands.high, raw.high, delta);
    bands.level = follow(bands.level, raw.level, delta);
  }

  private createAnalyser(context: AudioContext): AnalyserNode {
    const analyser = context.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.6;
    return analyser;
  }
}

export const audioEngine = new AudioEngine();
