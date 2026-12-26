import React, { useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { PanelId } from '../types/assistant';
import { stage, type Drive } from './drive';
import { radialMatrices, ringSection } from './geometry';
import Instances from './Instances';
import type { Materials } from './materials';
import { inlayShader } from './shaders';
import { useShaderMaterial } from './useShaderMaterial';

interface RingSpec {
  id: PanelId;
  label: string;
  radius: number;
  tilt: [number, number];
  speed: number;
  heads: number;
  /** Where the station sits on the ring, in radians. */
  station: number;
  reveal: [number, number];
}

const RINGS: RingSpec[] = [
  { id: 'comms', label: 'Communications', radius: 2.08, tilt: [0.98, 0.3], speed: 0.13, heads: 2, station: 0.5, reveal: [0.32, 0.55] },
  { id: 'memory', label: 'Memory', radius: 2.42, tilt: [-0.72, 0.5], speed: -0.1, heads: 3, station: 2.5, reveal: [0.4, 0.64] },
  { id: 'systems', label: 'Systems', radius: 2.78, tilt: [0.3, -0.62], speed: 0.07, heads: 1, station: 4.4, reveal: [0.48, 0.74] },
];

const noRotation = (a: number) => new THREE.Euler(0, 0, a);

/** Each ring is built differently, so they read as three mechanisms rather than three circles. */
const RingBody: React.FC<{ spec: RingSpec; materials: Materials }> = React.memo(({ spec, materials }) => {
  const { id, radius } = spec;
  const parts = useMemo(() => {
    if (id === 'comms') {
      return {
        solids: [{ geometry: ringSection(radius - 0.06, radius - 0.018, 0.07), material: materials.bezel }],
        repeated: {
          geometry: new THREE.BoxGeometry(0.035, 0.008, 0.05),
          material: materials.aluminium,
          matrices: radialMatrices(120, radius + 0.035, 0, noRotation),
        },
      };
    }
    if (id === 'memory') {
      const third = (Math.PI * 2) / 3;
      return {
        solids: [0, 1, 2].flatMap((i) => [
          { geometry: ringSection(radius - 0.05, radius - 0.016, 0.15, i * third, third * 0.8), material: materials.titanium },
          { geometry: ringSection(radius - 0.056, radius - 0.01, 0.17, i * third + third * 0.79, 0.04), material: materials.copper },
          { geometry: ringSection(radius - 0.056, radius - 0.01, 0.17, i * third - 0.02, 0.04), material: materials.copper },
        ]),
        repeated: {
          geometry: new THREE.BoxGeometry(0.05, 0.05, 0.05),
          material: materials.gunmetal,
          matrices: radialMatrices(18, radius + 0.03, 0, noRotation),
        },
      };
    }
    return {
      solids: [{ geometry: ringSection(radius - 0.035, radius - 0.016, 0.03), material: materials.aluminium }],
      repeated: {
        geometry: new THREE.OctahedronGeometry(0.032, 0),
        material: materials.aluminium,
        matrices: radialMatrices(36, radius + 0.03, 0, noRotation),
      },
    };
  }, [id, radius, materials]);

  return (
    <>
      {parts.solids.map(({ geometry, material }, i) => (
        <mesh key={i} geometry={geometry} material={material} />
      ))}
      <Instances {...parts.repeated} />
    </>
  );
});

interface RingProps {
  spec: RingSpec;
  drive: Drive;
  materials: Materials;
  active: boolean;
  onSelect: (id: PanelId) => void;
}

/** A pointer that moved further than this was orbiting the camera, not clicking. */
const CLICK_TOLERANCE_PX = 5;

const Ring: React.FC<RingProps> = ({ spec, drive, materials, active, onSelect }) => {
  const { radius, tilt, speed, heads, station, reveal } = spec;
  const gimbalRef = useRef<THREE.Group>(null);
  const spinRef = useRef<THREE.Group>(null);
  const stationRef = useRef<THREE.Group>(null);
  const [hovered, setHovered] = useState(false);
  const highlight = useRef(0);
  const velocity = useRef(speed);

  const uniforms = useMemo(
    () => ({
      uPhase: { value: station },
      uHeads: { value: heads },
      uEnergy: { value: 0 },
      uHover: { value: 0 },
      uMid: { value: 0 },
      uReveal: { value: 0 },
      uColor: { value: new THREE.Color() },
    }),
    [heads, station],
  );
  const inlay = useShaderMaterial(inlayShader, uniforms);
  const crystal = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#0c141b',
        metalness: 0.4,
        roughness: 0.18,
        flatShading: true,
        emissive: '#5fb4e6',
      }),
    [],
  );

  useFrame((_, delta) => {
    const { damp } = THREE.MathUtils;
    const shown = stage(drive.boot, reveal[0], reveal[1]);
    highlight.current = damp(highlight.current, hovered ? 1 : active ? 0.55 : 0, 8, delta);

    // Hovering brings a ring to rest, so its station is easy to click.
    const target = hovered ? 0 : speed * (1 + drive.thought * 5 + drive.mid * 5);
    velocity.current = damp(velocity.current, target, 4, delta);

    if (gimbalRef.current) {
      // Listening turns the rings to face the speaker; thinking opens them out.
      const spread = 1 - drive.attention * 0.62 + drive.thought * 0.12;
      const sway = Math.sin(drive.time * 0.16 + station) * 0.06;
      gimbalRef.current.rotation.x = damp(gimbalRef.current.rotation.x, tilt[0] * spread + sway, 2.5, delta);
      gimbalRef.current.rotation.y = damp(gimbalRef.current.rotation.y, tilt[1] * spread - sway, 2.5, delta);
      gimbalRef.current.scale.setScalar(Math.max(0.001, (0.72 + 0.28 * shown) * (1 + drive.mid * 0.025)));
      gimbalRef.current.visible = shown > 0.001;
    }
    if (spinRef.current) spinRef.current.rotation.z += velocity.current * delta * drive.motion;
    if (stationRef.current) {
      stationRef.current.rotation.x += delta * drive.motion * 0.5;
      stationRef.current.rotation.y += delta * drive.motion * 0.7;
      stationRef.current.scale.setScalar(shown * (1 + highlight.current * 0.35));
    }

    uniforms.uPhase.value += delta * drive.motion * (0.05 + drive.thought * 0.4 + drive.voice * 0.12);
    uniforms.uEnergy.value = drive.energy;
    uniforms.uHover.value = highlight.current;
    uniforms.uMid.value = drive.mid;
    uniforms.uReveal.value = shown;
    uniforms.uColor.value.copy(drive.color);
    crystal.emissive.copy(drive.color);
    crystal.emissiveIntensity = (0.35 + highlight.current * 1.8 + drive.mid) * shown;
  });

  const handlers = {
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      if (drive.boot > reveal[1]) setHovered(true);
    },
    onPointerOut: () => setHovered(false),
    onClick: (event: ThreeEvent<MouseEvent>) => {
      if (event.delta > CLICK_TOLERANCE_PX || drive.boot < reveal[1]) return;
      event.stopPropagation();
      onSelect(spec.id);
    },
  };

  return (
    <group ref={gimbalRef} rotation={[tilt[0], tilt[1], 0]}>
      <group ref={spinRef} {...handlers}>
        <RingBody spec={spec} materials={materials} />
        <mesh material={inlay}>
          <torusGeometry args={[radius, 0.0095, 8, 220]} />
        </mesh>
        {/* Generous unseen target: the visible ring is only a few pixels wide. */}
        <mesh visible={false}>
          <torusGeometry args={[radius, 0.09, 6, 64]} />
        </mesh>
        <group position={[Math.cos(station) * radius, Math.sin(station) * radius, 0]}>
          <group ref={stationRef}>
            <mesh material={crystal}>
              <octahedronGeometry args={[0.085, 0]} />
            </mesh>
            <mesh material={materials.aluminium}>
              <torusGeometry args={[0.145, 0.011, 10, 40]} />
            </mesh>
          </group>
          <mesh visible={false}>
            <sphereGeometry args={[0.26, 10, 8]} />
          </mesh>
          {hovered && (
            <Html center position={[0, 0.34, 0]} zIndexRange={[15, 10]} style={{ pointerEvents: 'none' }}>
              <div className="ring-label" aria-hidden="true">
                {spec.label}
              </div>
            </Html>
          )}
        </group>
      </group>
    </group>
  );
};

interface OrbitalRingsProps {
  drive: Drive;
  materials: Materials;
  activePanels: Record<PanelId, boolean>;
  onSelect: (id: PanelId) => void;
}

const OrbitalRings: React.FC<OrbitalRingsProps> = ({ drive, materials, activePanels, onSelect }) => (
  <>
    {RINGS.map((spec) => (
      <Ring
        key={spec.id}
        spec={spec}
        drive={drive}
        materials={materials}
        active={activePanels[spec.id]}
        onSelect={onSelect}
      />
    ))}
  </>
);

export default OrbitalRings;
