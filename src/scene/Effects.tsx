import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import * as THREE from 'three';

/**
 * HDR bloom, then a filmic curve. Bloom runs on linear light above a high
 * threshold, so only the emitters bleed and lit metal stays crisp.
 */
const Effects: React.FC = () => {
  const { gl, scene, camera, size, viewport } = useThree();
  const composerRef = useRef<EffectComposer | null>(null);

  useEffect(() => {
    const composer = new EffectComposer(gl, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: Math.min(2, gl.capabilities.maxSamples),
    });
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(
      new EffectPass(
        camera,
        new BloomEffect({
          mipmapBlur: true,
          intensity: 0.75,
          radius: 0.72,
          luminanceThreshold: 0.8,
          luminanceSmoothing: 0.4,
        }),
        new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
      ),
    );
    composerRef.current = composer;
    return () => {
      composerRef.current = null;
      composer.dispose();
      // The composer turns this off; plain rendering needs it back.
      gl.autoClear = true;
    };
  }, [gl, scene, camera]);

  useEffect(() => {
    composerRef.current?.setSize(size.width, size.height, false);
  }, [gl, scene, camera, size, viewport.dpr]);

  // A positive priority hands rendering to this component instead of R3F.
  useFrame((_, delta) => composerRef.current?.render(delta), 1);

  return null;
};

export default Effects;
