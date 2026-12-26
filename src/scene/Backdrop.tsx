import React, { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { stage, type Drive } from './drive';
import { backdropShader } from './shaders';
import { useShaderMaterial } from './useShaderMaterial';

const centre = new THREE.Vector3();

const Backdrop: React.FC<{ drive: Drive }> = ({ drive }) => {
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAspect: { value: 1 },
      uEnergy: { value: 0 },
      uReveal: { value: 0 },
      uCentre: { value: new THREE.Vector2() },
      uColor: { value: new THREE.Color() },
    }),
    [],
  );
  const material = useShaderMaterial(backdropShader, uniforms, { depthTest: false, depthWrite: false });

  useFrame(({ camera, size }) => {
    // Keeps the halo behind the entity when panels shift the composition.
    centre.set(0, 0, 0).project(camera);
    uniforms.uCentre.value.set(centre.x, centre.y);
    uniforms.uTime.value = drive.time;
    uniforms.uAspect.value = size.width / size.height;
    uniforms.uEnergy.value = drive.energy;
    uniforms.uReveal.value = stage(drive.boot, 0, 0.4);
    uniforms.uColor.value.copy(drive.color);
  });

  return (
    <mesh material={material} frustumCulled={false} renderOrder={-1000}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
};

export default React.memo(Backdrop);
