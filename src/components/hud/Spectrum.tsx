import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../../audio/AudioEngine';

const BARS = 40;
/** Bars cover speech frequencies; the top of the range is mostly silence. */
const USED_FRACTION = 0.42;

/** The real spectrum of whatever is being heard or said. Flat when there is nothing to measure. */
const Spectrum: React.FC<{ active: boolean; className?: string }> = ({ active, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const ratio = Math.min(2, window.devicePixelRatio);
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;

    let frame = 0;
    const draw = () => {
      const { width, height } = canvas;
      const { spectrum } = audioEngine;
      const step = width / BARS;
      context.clearRect(0, 0, width, height);
      for (let i = 0; i < BARS; i++) {
        // Squared spacing gives low frequencies more room, as hearing does.
        const bin = Math.floor((i / BARS) ** 2 * spectrum.length * USED_FRACTION);
        const value = active ? spectrum[bin] / 255 : 0;
        const bar = Math.max(ratio, value * height);
        context.fillStyle = `rgba(143, 211, 242, ${0.22 + value * 0.7})`;
        context.fillRect(i * step, (height - bar) / 2, Math.max(1, step - 2 * ratio), bar);
      }
      if (active) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
};

export default Spectrum;
