import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type RootState, type ThreeEvent } from '@react-three/fiber';
import { Environment, Lightformer, PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import ErrorBoundary from '../components/ErrorBoundary';
import ReactorFallback from '../components/ReactorFallback';
import { isWebGLAvailable } from '../lib/webgl';
import type { AssistantState, PanelId } from '../types/assistant';
import ArcReactor from './ArcReactor';
import Backdrop from './Backdrop';
import { createDrive, type BootPhase } from './drive';
import Effects from './Effects';
import EnergyField from './EnergyField';
import { createMaterials } from './materials';
import type { Insets } from './framing';
import OrbitalRings from './OrbitalRings';
import Rig from './Rig';

interface ReactorSceneProps {
  state: AssistantState;
  load: number;
  phase: BootPhase;
  reducedMotion: boolean;
  insets: Insets;
  resetToken: number;
  activePanels: Record<PanelId, boolean>;
  onSelectPanel: (id: PanelId) => void;
}

/** Highest first. Sustained low frame rates step down. */
const QUALITY = [
  // Not 2: with multisampling the difference is hard to see, and it drops an
  // M2 below 50 fps on a 1440x900 Retina window.
  { maxDpr: 1.5, effects: true },
  { maxDpr: 1.15, effects: true },
  { maxDpr: 1, effects: false },
] as const;

/** A passing load spike should not cost a whole session its quality, but nor may it flicker. */
const MAX_RECOVERIES = 2;

/** Frame rates that trigger stepping down and up, for 60 Hz and faster displays. */
const fpsBounds = (refreshRate: number): [number, number] => (refreshRate > 100 ? [50, 90] : [45, 57]);

const blockPointer = (event: ThreeEvent<MouseEvent>) => event.stopPropagation();

/* Local image-based lighting. Lightformers build the environment in-scene, so
   reflections are real and nothing is fetched at runtime. Metal has no diffuse
   colour of its own, so these have to be bright or the housing renders black. */
const Studio = React.memo(() => (
  <Environment resolution={256} frames={1}>
    <Lightformer intensity={5} position={[0, 5, 3]} scale={[9, 1.6, 1]} color="#eef3f8" />
    <Lightformer intensity={3} position={[-6, 0, 2]} scale={[1.4, 7, 1]} color="#a9c6dc" />
    <Lightformer intensity={2.2} position={[6, 1, -2]} scale={[1.8, 6, 1]} color="#c9d2dc" />
    <Lightformer intensity={0.9} position={[0, -5, 1]} scale={[8, 2, 1]} color="#54606d" />
    <Lightformer intensity={0.9} form="ring" position={[0, 0, 6]} scale={3.4} color="#7ea8c4" />
    {/* Without a source behind it, orbiting round the back finds an unlit disc. */}
    <Lightformer intensity={3} position={[0, 2, -6]} scale={[9, 3.4, 1]} color="#9fb2c4" />
    <Lightformer intensity={1.8} position={[-4, -2, -5]} scale={[3, 5, 1]} color="#6d7f92" />
  </Environment>
));

const ReactorScene: React.FC<ReactorSceneProps> = ({
  state,
  load,
  phase,
  reducedMotion,
  insets,
  resetToken,
  activePanels,
  onSelectPanel,
}) => {
  // Checked before mounting: Three throws outright when it cannot create a
  // context, so a designed fallback beats relying on the error boundary.
  const [supported] = useState(isWebGLAvailable);
  const [contextLost, setContextLost] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [quality, setQuality] = useState(0);
  const recoveries = useRef(0);
  const [visible, setVisible] = useState(!document.hidden);
  const drive = useMemo(createDrive, []);
  // Rebuilt with the canvas: GPU resources do not survive a lost context.
  const materials = useMemo(createMaterials, [generation]);
  const liveCanvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  const handleCreated = useCallback(({ gl }: RootState) => {
    // Applies only when effects are off; otherwise the composer does this.
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.05;

    // A driver reset can take the canvas away after it has rendered. The dead
    // canvas stays mounted, because only it can receive the restore event.
    const canvas = gl.domElement;
    liveCanvas.current = canvas;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      // R3F also drops the context when it tears a canvas down.
      if (liveCanvas.current !== canvas) return;
      console.warn('WebGL context lost; showing the static reactor.');
      setContextLost(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (liveCanvas.current !== canvas) return;
      liveCanvas.current = null;
      setGeneration((value) => value + 1);
      setContextLost(false);
    });
  }, []);

  if (!supported) return <ReactorFallback />;

  const settings = QUALITY[quality];

  return (
    <ErrorBoundary label="ReactorScene" fallback={<ReactorFallback reason="The 3D scene failed to start." />}>
      <div
        className={`absolute inset-0 z-10 cursor-grab active:cursor-grabbing ${contextLost ? 'invisible' : ''}`}
      >
        <Canvas
          key={generation}
          dpr={[1, settings.maxDpr]}
          frameloop={visible ? 'always' : 'never'}
          camera={{ position: [-2.4, 1.3, 10], fov: 38, near: 0.1, far: 60 }}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          onCreated={handleCreated}
        >
          <color attach="background" args={['#020304']} />
          <Suspense fallback={null}>
            <Studio />
            <Backdrop drive={drive} />
            <Rig
              drive={drive}
              materials={materials}
              state={state}
              load={load}
              phase={phase}
              reducedMotion={reducedMotion}
              insets={insets}
              resetToken={resetToken}
            >
              <ArcReactor drive={drive} materials={materials} />
              {/* The housing is solid: a ring passing behind it is not hoverable. */}
              <mesh visible={false} onPointerOver={blockPointer} onClick={blockPointer}>
                <sphereGeometry args={[1.6, 16, 12]} />
              </mesh>
              <OrbitalRings
                drive={drive}
                materials={materials}
                activePanels={activePanels}
                onSelect={onSelectPanel}
              />
              <EnergyField drive={drive} materials={materials} />
            </Rig>
            {settings.effects && <Effects />}
            {/* Shader compilation stalls the first frames; judging those would
                demote capable machines. */}
            {phase === 'ready' && visible && (
              <PerformanceMonitor
                key={quality}
                bounds={fpsBounds}
                onDecline={() => setQuality((level) => Math.min(QUALITY.length - 1, level + 1))}
                onIncline={() => {
                  if (quality === 0 || recoveries.current >= MAX_RECOVERIES) return;
                  recoveries.current++;
                  setQuality(quality - 1);
                }}
              />
            )}
          </Suspense>
        </Canvas>
      </div>
      {contextLost && <ReactorFallback reason="The graphics context was lost." />}
    </ErrorBoundary>
  );
};

export default ReactorScene;
