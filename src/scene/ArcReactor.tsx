import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { stage, type Drive } from './drive';
import { platesGeometry, radialMatrices, ringSection, strutMatrices } from './geometry';
import Instances from './Instances';
import type { Materials } from './materials';
import { coreShader, plasmaDiscShader } from './shaders';
import { useShaderMaterial } from './useShaderMaterial';

interface ArcReactorProps {
  drive: Drive;
  materials: Materials;
}

/* Depth envelope of the housing. Everything internal is placed relative to
   these so the assembly stays a solid object from any viewing angle. */
const FRONT_Z = 0.62;
const BACK_Z = -0.86;

/* The winding sits on a former ring inside the barrel, recessed behind the
   bezel so you look *into* the device rather than at a decal on its face. */
const COIL_RING_RADIUS = 2.46;
const COIL_Z = 0.05;
const FORMER_TUBE = 0.15;

const CORE_Z = 0.98;

const euler = (x: number, y: number, z: number) => new THREE.Euler(x, y, z);

function useParts() {
  return useMemo(() => {
    // Ten bundles of five turns. Each turn's axis is tangent to the ring, which
    // is what makes it read as wound wire rather than as loose rings.
    const coils = Array.from({ length: 10 }, (_, bundle) => bundle).flatMap((bundle) =>
      [-2, -1, 0, 1, 2].map((turn) => {
        const angle = (bundle / 10) * Math.PI * 2 + turn * 0.07;
        return new THREE.Matrix4().compose(
          new THREE.Vector3(Math.cos(angle) * COIL_RING_RADIUS, Math.sin(angle) * COIL_RING_RADIUS, COIL_Z),
          new THREE.Quaternion().setFromEuler(euler(0, Math.PI / 2, angle + Math.PI / 2)),
          new THREE.Vector3(1, 1, 1),
        );
      }),
    );
    const cageSolid = new THREE.IcosahedronGeometry(0.76, 0);
    const cage = strutMatrices(cageSolid);
    cageSolid.dispose();

    return {
      coils,
      cage,
      // Wire radius sits just proud of the former so each turn hugs the ring.
      coilGeometry: new THREE.TorusGeometry(FORMER_TUBE + 0.038, 0.034, 10, 26),
      plateGeometry: platesGeometry(0.34, 0.2, 0.62),
      plates: radialMatrices(12, 1.72, 0.2, (a) => euler(0, 0, a - Math.PI / 2)),
      innerPlates: radialMatrices(24, 1.27, 0.3, (a) => euler(0, 0, a)),
      innerPlateGeometry: new THREE.BoxGeometry(0.14, 0.05, 0.1),
      boltGeometry: new THREE.CylinderGeometry(0.075, 0.075, 0.09, 12),
      rearBolts: radialMatrices(16, 2.62, -0.11, () => euler(Math.PI / 2, 0, 0)),
      finGeometry: new THREE.BoxGeometry(0.42, 0.045, 0.16),
      fins: radialMatrices(36, 2.18, -0.13, (a) => euler(0, 0, a)),
      // Bars stop short of the hub: full-width spokes would overlap and z-fight.
      spokeGeometry: new THREE.BoxGeometry(0.58, 0.035, 0.02),
      spokes: radialMatrices(12, 0.58, 0, (a) => euler(0, 0, a)),
      strutGeometry: new THREE.CylinderGeometry(0.011, 0.011, 1, 6),
      portGeometry: new THREE.BoxGeometry(0.1, 0.34, 0.42),
      ports: radialMatrices(10, 3.2, -0.12, (a) => euler(0, 0, a), Math.PI / 10),
      collar: ringSection(2.7, 2.92, 0.1),
      collarTickGeometry: new THREE.BoxGeometry(0.1, 0.018, 0.02),
      collarTicks: radialMatrices(60, 2.81, 0.56, (a) => euler(0, 0, a)),
    };
  }, []);
}

const createUniforms = () => ({
  uTime: { value: 0 },
  uEnergy: { value: 0 },
  uThought: { value: 0 },
  uLow: { value: 0 },
  uHigh: { value: 0 },
  uColor: { value: new THREE.Color() },
});

const ArcReactor: React.FC<ArcReactorProps> = ({ drive, materials }) => {
  const bodyRef = useRef<THREE.Group>(null);
  const shroudRef = useRef<THREE.Group>(null);
  const cageRef = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Group>(null);
  const keyLightRef = useRef<THREE.PointLight>(null);
  const rearLightRef = useRef<THREE.PointLight>(null);
  const parts = useParts();
  // Shared by every emissive surface, so the whole device brightens as one.
  const uniforms = useMemo(createUniforms, []);
  const coreMaterial = useShaderMaterial(coreShader, uniforms);
  const discMaterial = useShaderMaterial(plasmaDiscShader, uniforms);
  const shroudAngle = useRef(0);

  useFrame((_, delta) => {
    const { time, motion, energy, thought, boot } = drive;

    uniforms.uTime.value = time;
    uniforms.uEnergy.value = energy;
    uniforms.uThought.value = thought;
    uniforms.uLow.value = drive.low;
    uniforms.uHigh.value = drive.high;
    uniforms.uColor.value.copy(drive.color);

    // Slow, constant-rate rotation. Real machinery does not ease in and out.
    if (bodyRef.current) bodyRef.current.rotation.z = time * 0.04;
    // Integrated rather than derived from time, so a speed change never jumps.
    shroudAngle.current -= delta * motion * (0.08 + thought * 0.5 + drive.mid * 0.5);
    if (shroudRef.current) shroudRef.current.rotation.z = shroudAngle.current;
    if (cageRef.current) {
      cageRef.current.rotation.x += delta * motion * (0.12 + thought * 0.7);
      cageRef.current.rotation.y += delta * motion * (0.17 + thought * 0.9);
    }
    // The core ignites first, as a point, then grows to its working size.
    if (coreRef.current) {
      const ignition = stage(boot, 0, 0.3);
      coreRef.current.scale.setScalar(0.2 + ignition * (0.8 + drive.low * 0.1));
    }

    if (keyLightRef.current) {
      keyLightRef.current.intensity = energy * 3.6;
      keyLightRef.current.color.copy(drive.color);
    }
    if (rearLightRef.current) {
      rearLightRef.current.intensity = energy * 5;
      rearLightRef.current.color.copy(drive.color);
    }
  });

  return (
    <group ref={bodyRef} scale={0.54}>
      {/* Front bezel, sitting proud of the housing lip. */}
      <mesh position={[0, 0, FRONT_Z]} material={materials.bezel}>
        <torusGeometry args={[3.1, 0.2, 24, 128]} />
      </mesh>
      <mesh position={[0, 0, 0.5]} geometry={parts.collar} material={materials.gunmetal} />
      <Instances geometry={parts.collarTickGeometry} material={materials.aluminium} matrices={parts.collarTicks} />

      {/* Housing barrel. The device is a cylinder with real depth, not a disc:
          this wall is what you see when orbiting to the side. */}
      <mesh
        position={[0, 0, (FRONT_Z + BACK_Z) / 2]}
        rotation={[Math.PI / 2, 0, 0]}
        material={materials.barrel}
      >
        <cylinderGeometry args={[3.16, 3.16, FRONT_Z - BACK_Z, 96, 1, true]} />
      </mesh>
      {[0.22, 0.86].map((t) => (
        <mesh key={t} position={[0, 0, FRONT_Z - (FRONT_Z - BACK_Z) * t]} material={materials.titanium}>
          <torusGeometry args={[3.19, 0.045, 12, 96]} />
        </mesh>
      ))}
      <Instances geometry={parts.portGeometry} material={materials.gunmetal} matrices={parts.ports} />

      {/* Recessed interior floor. */}
      <mesh position={[0, 0, BACK_Z + 0.12]} rotation={[Math.PI / 2, 0, 0]} material={materials.interior}>
        <cylinderGeometry args={[3.14, 3.14, 0.16, 96]} />
      </mesh>

      {/* Rear face: closing plate, cooling fins, exhaust ring, mounting boss
          and bolts, so orbiting all the way round finds a finished back. */}
      <group position={[0, 0, BACK_Z]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={materials.casing}>
          <cylinderGeometry args={[3.16, 3.16, 0.14, 96]} />
        </mesh>
        <Instances geometry={parts.finGeometry} material={materials.gunmetal} matrices={parts.fins} />
        <mesh position={[0, 0, -0.24]} rotation={[Math.PI / 2, 0, 0]} material={materials.casing}>
          {/* Laid on its side, the cylinder's top faces forward: the narrow end goes at the back. */}
          <cylinderGeometry args={[1.9, 1.5, 0.42, 64]} />
        </mesh>
        <mesh position={[0, 0, -0.5]} rotation={[Math.PI / 2, 0, 0]} material={materials.aluminium}>
          <cylinderGeometry args={[0.62, 0.62, 0.2, 48]} />
        </mesh>
        <mesh position={[0, 0, -0.455]} rotation={[0, Math.PI, 0]} scale={1.15} material={discMaterial}>
          <ringGeometry args={[0.72, 0.9, 64]} />
        </mesh>
        <Instances geometry={parts.boltGeometry} material={materials.aluminium} matrices={parts.rearBolts} />
        <pointLight ref={rearLightRef} position={[0, 0, -2.6]} distance={9} decay={2} />
      </group>

      {/* Former ring and its copper winding. */}
      <mesh position={[0, 0, COIL_Z]} material={materials.gunmetal}>
        <torusGeometry args={[COIL_RING_RADIUS, FORMER_TUBE, 16, 96]} />
      </mesh>
      <Instances geometry={parts.coilGeometry} material={materials.copper} matrices={parts.coils} />

      {/* Counter-rotating shroud of bevelled plates. */}
      <group ref={shroudRef}>
        <Instances geometry={parts.plateGeometry} material={materials.plate} matrices={parts.plates} />
      </group>
      <Instances geometry={parts.innerPlateGeometry} material={materials.copper} matrices={parts.innerPlates} />

      {/* Containment ring around the emitter. */}
      <mesh position={[0, 0, 0.24]} material={materials.gunmetal}>
        <torusGeometry args={[1.12, 0.075, 20, 96]} />
      </mesh>

      {/* Emitter face. Tone mapping stays on so highlights roll off rather than clip. */}
      <mesh position={[0, 0, 0.26]} material={discMaterial}>
        <circleGeometry args={[0.98, 96]} />
      </mesh>

      {/* Emitter grille: dark spokes and a hub, so it reads as a structured
          aperture instead of a glowing hole. */}
      <group position={[0, 0, 0.3]}>
        <Instances geometry={parts.spokeGeometry} material={materials.gunmetal} matrices={parts.spokes} />
        <mesh rotation={[Math.PI / 2, 0, 0]} material={materials.gunmetal}>
          <cylinderGeometry args={[0.2, 0.2, 0.05, 32]} />
        </mesh>
        <mesh material={materials.gunmetal}>
          <torusGeometry args={[0.55, 0.03, 12, 64]} />
        </mesh>
      </group>

      {/* Protective glass over the emitter. */}
      <mesh position={[0, 0, 0.37]} material={materials.glass}>
        <circleGeometry args={[1.08, 64]} />
      </mesh>

      {/* The core itself, suspended ahead of the housing inside its cage. */}
      <group ref={coreRef} position={[0, 0, CORE_Z]}>
        <mesh material={coreMaterial}>
          <icosahedronGeometry args={[0.5, 24]} />
        </mesh>
        <group ref={cageRef}>
          <Instances geometry={parts.strutGeometry} material={materials.aluminium} matrices={parts.cage} />
        </group>
      </group>

      {/* Light the core throws onto its own housing. */}
      <pointLight ref={keyLightRef} position={[0, 0, 1.6]} distance={9} decay={2} />
    </group>
  );
};

export default React.memo(ArcReactor);
