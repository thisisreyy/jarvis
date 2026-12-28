import { useMemo } from 'react';
import * as THREE from 'three';

type Uniforms = Record<string, THREE.IUniform>;

/**
 * Built once. Passing a fresh object through JSX `args` would make R3F rebuild
 * and recompile the material on every render. Uniforms are kept by reference,
 * so several materials can share one set.
 */
export function useShaderMaterial(
  shader: { vertexShader: string; fragmentShader: string },
  uniforms: Uniforms,
  options: Omit<THREE.ShaderMaterialParameters, 'uniforms' | 'vertexShader' | 'fragmentShader'> = {},
): THREE.ShaderMaterial {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- options are static per call site
  return useMemo(() => new THREE.ShaderMaterial({ ...shader, ...options, uniforms }), [shader, uniforms]);
}
