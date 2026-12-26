import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { BootPhase } from '../scene/drive';

interface BootOverlayProps {
  phase: BootPhase;
  /** Late in the sequence, once the interface has begun to appear. */
  online: boolean;
  skipInFuture: boolean;
  onSkipInFutureChange: (value: boolean) => void;
  onStart: (withSound: boolean) => void;
  onSkip: () => void;
}

const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } };

/**
 * Startup gate and captions. The first click matters: browsers refuse to play
 * sound before one, and nobody should be surprised by audio on page load.
 */
const BootOverlay: React.FC<BootOverlayProps> = ({
  phase,
  online,
  skipInFuture,
  onSkipInFutureChange,
  onStart,
  onSkip,
}) => (
  <AnimatePresence>
    {phase === 'gate' && (
      <motion.div
        key="gate"
        {...fade}
        transition={{ duration: 0.8 }}
        className="absolute inset-0 z-50 flex flex-col items-center justify-end pb-[9vh]"
      >
        <h1 className="mb-9 pl-[0.42em] font-display text-3xl font-light tracking-[0.42em] text-ink">JARVIS</h1>
        <button autoFocus onClick={() => onStart(true)} className="text-button !px-8 !py-3 !text-[0.95rem]">
          Start
        </button>
        <button onClick={() => onStart(false)} className="link-button mt-4">
          Start without sound
        </button>
        <label className="label mt-7 flex cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            checked={skipInFuture}
            onChange={(event) => onSkipInFutureChange(event.target.checked)}
            className="accent-ice"
          />
          Go straight in next time
        </label>
      </motion.div>
    )}
    {phase === 'booting' && (
      <motion.div key="booting" {...fade} className="pointer-events-none absolute inset-0 z-50">
        <button onClick={onSkip} className="link-button pointer-events-auto absolute right-8 top-8">
          Skip
        </button>
        <AnimatePresence>
          {online && (
            <motion.p
              role="status"
              initial={{ opacity: 0, letterSpacing: '0.7em' }}
              animate={{ opacity: 1, letterSpacing: '0.42em' }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-x-0 bottom-[24vh] pl-[0.42em] text-center font-display text-lg text-ink"
            >
              SYSTEMS ONLINE
            </motion.p>
          )}
        </AnimatePresence>
      </motion.div>
    )}
  </AnimatePresence>
);

export default BootOverlay;
