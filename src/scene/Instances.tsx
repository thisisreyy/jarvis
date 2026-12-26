import React, { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';

interface InstancesProps {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrices: THREE.Matrix4[];
}

/** Repeated static parts drawn in a single call. */
const Instances: React.FC<InstancesProps> = ({ geometry, material, matrices }) => {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices]);

  return <instancedMesh ref={ref} args={[geometry, material, matrices.length]} />;
};

export default Instances;
