import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Bevelled annulus, or part of one, lying in the XY plane and centred on z = 0. */
export function ringSection(
  inner: number,
  outer: number,
  depth: number,
  start = 0,
  sweep = Math.PI * 2,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  if (sweep >= Math.PI * 2) {
    shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  } else {
    shape.absarc(0, 0, outer, start, start + sweep, false);
    shape.absarc(0, 0, inner, start + sweep, start, true);
    shape.closePath();
  }
  const bevel = Math.min(depth, outer - inner) * 0.14;
  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth,
    curveSegments: Math.max(24, Math.round((sweep / (Math.PI * 2)) * 128)),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  extruded.translate(0, 0, -depth / 2);
  // Smooth around the curve, crisp across machined edges.
  const geometry = toCreasedNormals(extruded, 0.5);
  extruded.dispose();
  return geometry;
}

/** Housing plate: bevelled so its silhouette catches a real specular edge. */
export function platesGeometry(outer: number, waist: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-waist, 0);
  shape.lineTo(waist, 0);
  shape.lineTo(outer, height);
  shape.lineTo(-outer, height);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geometry.center();
  return geometry;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Matrices that turn a unit-height cylinder into a strut along each edge of `solid`. */
export function strutMatrices(solid: THREE.BufferGeometry): THREE.Matrix4[] {
  const edges = new THREE.EdgesGeometry(solid);
  const position = edges.getAttribute('position');
  const matrices: THREE.Matrix4[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 2) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    const direction = b.clone().sub(a);
    const length = direction.length();
    matrices.push(
      new THREE.Matrix4().compose(
        a.clone().add(b).multiplyScalar(0.5),
        new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize()),
        new THREE.Vector3(1, length, 1),
      ),
    );
  }
  edges.dispose();
  return matrices;
}

/** `count` copies evenly spaced around the Z axis. */
export function radialMatrices(
  count: number,
  radius: number,
  z: number,
  rotation: (angle: number) => THREE.Euler,
  offset = 0,
): THREE.Matrix4[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = offset + (i / count) * Math.PI * 2;
    return new THREE.Matrix4().compose(
      new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, z),
      new THREE.Quaternion().setFromEuler(rotation(angle)),
      new THREE.Vector3(1, 1, 1),
    );
  });
}
