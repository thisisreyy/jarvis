import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { audioEngine } from '../audio/AudioEngine';
import { frameEntity, type Insets } from './framing';
import { renderStats, stage, updateDrive, type Drive, type DriveInputs } from './drive';
import type { Materials } from './materials';

interface RigProps extends DriveInputs {
  drive: Drive;
  materials: Materials;
  /** Space the interface occupies, which the entity stays out of. */
  insets: Insets;
  /** Increment to glide the camera back to its starting view. */
  resetToken: number;
  children: React.ReactNode;
}

const FOV = 38;
/** Slightly off-axis, so depth is evident before anyone touches it. */
const HOME_DIRECTION = new THREE.Vector3(-0.24, 0.13, 1).normalize();

const home = new THREE.Vector3();
const spherical = new THREE.Spherical();
const homeSpherical = new THREE.Spherical();

/** Owns the frame loop's bookkeeping: shared drive, presence tilt, camera and lighting. */
const Rig: React.FC<RigProps> = ({ drive, materials, insets, resetToken, children, ...inputs }) => {
  const { camera, size, gl } = useThree();
  const tiltRef = useRef<THREE.Group>(null);
  const controlsRef = useRef<React.ElementRef<typeof OrbitControls>>(null);
  const cursorLightRef = useRef<THREE.PointLight>(null);
  const keyRef = useRef<THREE.DirectionalLight>(null);
  const rimRef = useRef<THREE.DirectionalLight>(null);
  const pointer = useRef(new THREE.Vector2());
  const offset = useRef(new THREE.Vector2());
  /** Gliding back to the starting view, or only to the right distance, keeping the user's angle. */
  const returning = useRef<'home' | 'distance' | null>('home');
  const lastReset = useRef(resetToken);
  const environmentLevel = useRef(-1);
  const baseEnvironment = useRef<Map<THREE.MeshStandardMaterial, number>>();
  const fps = useRef({ frames: 0, elapsed: 0 });

  const { distance, offsetX, offsetY } = frameEntity(size.width, size.height, insets, FOV);

  // Listened for on the window, so the entity keeps noticing the cursor while
  // it is over the interface rather than the canvas.
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointer.current.set(
        (event.clientX / window.innerWidth) * 2 - 1,
        -((event.clientY / window.innerHeight) * 2 - 1),
      );
    };
    const onLeave = () => pointer.current.set(0, 0);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  useEffect(() => {
    gl.info.autoReset = false;
  }, [gl]);

  useEffect(() => {
    if (lastReset.current === resetToken) return;
    lastReset.current = resetToken;
    returning.current = 'home';
  }, [resetToken]);

  // A new window shape or a panel opening needs a new distance, but not a new angle.
  useEffect(() => {
    returning.current ??= 'distance';
  }, [distance]);

  useFrame((_, rawDelta) => {
    // A backgrounded tab returns with a huge delta; do not leap forward.
    const delta = Math.min(rawDelta, 0.1);
    const { damp, lerp } = THREE.MathUtils;

    renderStats.drawCalls = gl.info.render.calls;
    gl.info.reset();
    fps.current.frames++;
    fps.current.elapsed += rawDelta;
    if (fps.current.elapsed >= 1) {
      renderStats.fps = Math.round(fps.current.frames / fps.current.elapsed);
      fps.current.frames = 0;
      fps.current.elapsed = 0;
    }

    audioEngine.update(delta);
    updateDrive(drive, delta, audioEngine.bands, inputs);

    // Presence: the entity turns toward the cursor, with weight.
    const presence = inputs.reducedMotion ? 0 : stage(drive.boot, 0.6, 1);
    drive.pointer.x = damp(drive.pointer.x, pointer.current.x * presence, 2.6, delta);
    drive.pointer.y = damp(drive.pointer.y, pointer.current.y * presence, 2.6, delta);
    if (tiltRef.current) {
      tiltRef.current.rotation.y = drive.pointer.x * 0.34;
      tiltRef.current.rotation.x = -drive.pointer.y * 0.24;
    }
    if (cursorLightRef.current) {
      cursorLightRef.current.position.set(drive.pointer.x * 4.5, drive.pointer.y * 3.2, 3.6);
      cursorLightRef.current.intensity = presence * 10;
    }

    // House lights come up with the sequence. Metal shows only what it
    // reflects, so the environment has to be dimmed along with the lamps.
    const lit = lerp(0.015, 1, stage(drive.boot, 0.18, 0.62));
    if (Math.abs(lit - environmentLevel.current) > 0.001) {
      environmentLevel.current = lit;
      baseEnvironment.current ??= new Map(
        Object.values(materials).map((material) => [material, material.envMapIntensity]),
      );
      baseEnvironment.current.forEach((base, material) => {
        material.envMapIntensity = base * lit;
      });
    }
    if (keyRef.current) keyRef.current.intensity = 1.1 * lit;
    if (rimRef.current) rimRef.current.intensity = 2 * lit;

    const controls = controlsRef.current;
    if (controls && returning.current) {
      const pullBack = 1 + (1 - stage(drive.boot, 0.05, 0.95)) * 0.4;
      home.copy(HOME_DIRECTION).multiplyScalar(distance * pullBack);
      if (drive.boot < 0.06) {
        camera.position.copy(home);
      } else {
        // Interpolated around the entity, so returning from behind orbits it
        // instead of flying through it.
        spherical.setFromVector3(camera.position);
        homeSpherical.setFromVector3(home);
        const turn = Math.atan2(
          Math.sin(homeSpherical.theta - spherical.theta),
          Math.cos(homeSpherical.theta - spherical.theta),
        );
        const step = 1 - Math.exp(-3.2 * delta);
        if (returning.current === 'home') {
          spherical.theta += turn * step;
          spherical.phi += (homeSpherical.phi - spherical.phi) * step;
        }
        spherical.radius += (homeSpherical.radius - spherical.radius) * step;
        camera.position.setFromSpherical(spherical);
        const remaining =
          returning.current === 'home' ? camera.position.distanceTo(home) : Math.abs(homeSpherical.radius - spherical.radius);
        if (drive.boot >= 1 && remaining < 0.01) returning.current = null;
      }
    }

    // Panels shift the lens rather than the orbit target, so the entity stays
    // the centre of rotation wherever it sits on screen.
    if (camera instanceof THREE.PerspectiveCamera) {
      offset.current.x = damp(offset.current.x, offsetX, 4, delta);
      offset.current.y = damp(offset.current.y, offsetY, 4, delta);
      camera.setViewOffset(size.width, size.height, offset.current.x, offset.current.y, size.width, size.height);
    }
  }, -2);

  return (
    <>
      <directionalLight ref={keyRef} position={[4, 6, 5]} color="#dbe8f2" />
      <directionalLight ref={rimRef} position={[-5, 2.5, -4]} color="#7fb6e0" />
      <pointLight ref={cursorLightRef} color="#a9d6f2" distance={10} decay={2} />
      <group ref={tiltRef}>{children}</group>
      {/* Panning is off so it can never be dragged out of frame; damping gives
          the weight of turning a real object over in your hands. */}
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.06}
        rotateSpeed={0.55}
        zoomSpeed={0.6}
        minDistance={4.6}
        maxDistance={distance * 1.7}
        minPolarAngle={Math.PI * 0.08}
        maxPolarAngle={Math.PI * 0.92}
        onStart={() => {
          returning.current = null;
        }}
      />
    </>
  );
};

export default Rig;
