import * as THREE from 'three';
import type { AssistantState } from '../types/assistant';
import type { Bands } from '../audio/bands';

/** gate: waiting for the user. booting: sequence running. ready: normal operation. */
export type BootPhase = 'gate' | 'booting' | 'ready';

export const BOOT_SECONDS = 7;

/**
 * Per-frame state shared by every part of the entity. One object, mutated in
 * place once a frame and read by each component's `useFrame`, so animation
 * never causes a React render or a per-frame allocation.
 */
export interface Drive extends Bands {
  time: number;
  /** 1 normally, near 0 when the user prefers reduced motion. */
  motion: number;
  boot: number;
  energy: number;
  /** Eased 0–1 membership of each active state. */
  attention: number;
  thought: number;
  voice: number;
  color: THREE.Color;
  pointer: THREE.Vector2;
}

export interface DriveInputs {
  state: AssistantState;
  load: number;
  phase: BootPhase;
  reducedMotion: boolean;
}

const STATE_COLOR: Record<AssistantState, THREE.Color> = {
  idle: new THREE.Color('#4fb2ee'),
  listening: new THREE.Color('#5fdcf4'),
  thinking: new THREE.Color('#7f8df2'),
  speaking: new THREE.Color('#6cc3ff'),
};

/* Heavy work runs the core warm. Blended rather than switched, so it reads as strain. */
const LOAD_COLOR = new THREE.Color('#e59a4a');

const STATE_ENERGY: Record<AssistantState, number> = {
  idle: 0.62,
  listening: 0.85,
  thinking: 1.1,
  speaking: 1,
};

const GATE_BOOT = 0.03;
const scratch = new THREE.Color();

export const createDrive = (): Drive => ({
  time: 0,
  motion: 1,
  boot: 0,
  energy: 0,
  attention: 0,
  thought: 0,
  voice: 0,
  low: 0,
  mid: 0,
  high: 0,
  level: 0,
  color: STATE_COLOR.idle.clone(),
  pointer: new THREE.Vector2(),
});

/** Progress of one part of the boot sequence, eased at both ends. */
export const stage = (boot: number, from: number, to: number) => THREE.MathUtils.smoothstep(boot, from, to);

export function updateDrive(drive: Drive, delta: number, bands: Bands, inputs: DriveInputs): void {
  const { state, load, phase, reducedMotion } = inputs;
  const damp = THREE.MathUtils.damp;

  drive.motion = reducedMotion ? 0.12 : 1;
  drive.time += delta * drive.motion;

  if (phase === 'gate') drive.boot = damp(drive.boot, GATE_BOOT, 2, delta);
  else drive.boot = Math.min(1, drive.boot + delta / (phase === 'booting' ? BOOT_SECONDS : 1.4));

  drive.attention = damp(drive.attention, state === 'listening' ? 1 : 0, 3, delta);
  drive.thought = damp(drive.thought, state === 'thinking' ? 1 : 0, 3, delta);
  drive.voice = damp(drive.voice, state === 'speaking' ? 1 : 0, 4, delta);

  drive.low = bands.low;
  drive.mid = bands.mid;
  drive.high = bands.high;
  drive.level = bands.level;

  // Two slow, unrelated periods: breathing that never visibly loops.
  const breath = Math.sin(drive.time * 0.8) * 0.05 + Math.sin(drive.time * 0.31 + 1.7) * 0.035;
  const target = STATE_ENERGY[state] + breath + bands.level * 0.45;
  drive.energy = damp(drive.energy, target * stage(drive.boot, 0.02, 0.5), 5, delta);

  scratch.copy(STATE_COLOR[state]).lerp(LOAD_COLOR, THREE.MathUtils.clamp((load - 0.6) * 1.7, 0, 0.65));
  drive.color.lerp(scratch, 1 - Math.exp(-3 * delta));
}

/** Measured by the renderer and polled by the HUD. */
export const renderStats = { fps: 0, drawCalls: 0 };
