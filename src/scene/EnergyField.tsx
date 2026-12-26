import React, { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { stage, type Drive } from './drive';
import Instances from './Instances';
import type { Materials } from './materials';
import { particleShader, shellShader } from './shaders';
import { useShaderMaterial } from './useShaderMaterial';

const PARTICLE_COUNT = 1500;
const SHARD_COUNT = 34;

function createParticles(): THREE.BufferGeometry {
  const orbit = new Float32Array(PARTICLE_COUNT * 4);
  const seed = new Float32Array(PARTICLE_COUNT);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    // Two populations: a flattened disc around the rings and a sparse outer halo.
    const halo = i % 4 === 0;
    const radius = halo ? 3 + Math.random() * 2.6 : 1.9 + Math.pow(Math.random(), 1.6) * 1.9;
    orbit[i * 4] = radius;
    orbit[i * 4 + 1] = Math.random() * Math.PI * 2;
    orbit[i * 4 + 2] = (Math.random() - 0.5) * (halo ? 5 : 1.1);
    // Inner matter orbits faster, as it would.
    orbit[i * 4 + 3] = 0.42 / Math.pow(radius, 1.5) + 0.01;
    seed[i] = Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PARTICLE_COUNT * 3), 3));
  geometry.setAttribute('aOrbit', new THREE.BufferAttribute(orbit, 4));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  return geometry;
}

function createShards(): THREE.Matrix4[] {
  return Array.from({ length: SHARD_COUNT }, () => {
    const direction = new THREE.Vector3().randomDirection();
    const scale = 0.4 + Math.random() * 0.9;
    return new THREE.Matrix4().compose(
      direction.multiplyScalar(3.1 + Math.random() * 1.5),
      new THREE.Quaternion().random(),
      new THREE.Vector3(scale, scale, scale),
    );
  });
}

interface EnergyFieldProps {
  drive: Drive;
  materials: Materials;
}

/** Everything around the machine: particles, drifting fragments and the containment shell. */
const EnergyField: React.FC<EnergyFieldProps> = ({ drive, materials }) => {
  const shardsRef = useRef<THREE.Group>(null);
  const particles = useMemo(createParticles, []);
  const shards = useMemo(createShards, []);
  const shardGeometry = useMemo(() => new THREE.BoxGeometry(0.11, 0.045, 0.014), []);
  const gl = useThree((three) => three.gl);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uThought: { value: 0 },
      uVoice: { value: 0 },
      uLow: { value: 0 },
      uHigh: { value: 0 },
      uLevel: { value: 0 },
      uScale: { value: 1 },
      uReveal: { value: 0 },
      uColor: { value: new THREE.Color() },
    }),
    [],
  );
  const particleMaterial = useShaderMaterial(particleShader, uniforms, {
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const shellMaterial = useShaderMaterial(shellShader, uniforms, {
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  useFrame((_, delta) => {
    uniforms.uTime.value = drive.time;
    uniforms.uEnergy.value = drive.energy;
    uniforms.uThought.value = drive.thought;
    uniforms.uVoice.value = drive.voice;
    uniforms.uLow.value = drive.low;
    uniforms.uHigh.value = drive.high;
    uniforms.uLevel.value = drive.level;
    uniforms.uReveal.value = stage(drive.boot, 0.5, 0.88);
    uniforms.uColor.value.copy(drive.color);
    // Point sizes are in device pixels, so they track the drawing buffer.
    uniforms.uScale.value = gl.domElement.height * 1.3;

    if (shardsRef.current) {
      shardsRef.current.rotation.y += delta * drive.motion * (0.02 + drive.thought * 0.1);
      shardsRef.current.rotation.x = Math.sin(drive.time * 0.05) * 0.2;
      shardsRef.current.scale.setScalar(Math.max(0.001, stage(drive.boot, 0.55, 0.9)));
    }
  });

  return (
    <>
      <points geometry={particles} material={particleMaterial} frustumCulled={false} rotation={[0.32, 0, 0.16]} />
      <group ref={shardsRef}>
        <Instances geometry={shardGeometry} material={materials.titanium} matrices={shards} />
      </group>
      <mesh material={shellMaterial}>
        <sphereGeometry args={[3.02, 72, 48]} />
      </mesh>
    </>
  );
};

export default React.memo(EnergyField);
