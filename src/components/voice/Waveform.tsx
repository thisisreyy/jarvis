import React, { useEffect, useRef } from 'react';

const HISTORY = 96;

/** Loudness over the last few seconds, straight from a microphone. */
export const LiveWaveform: React.FC<{ analyser: AnalyserNode }> = ({ analyser }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const paint = canvas?.getContext('2d');
    if (!canvas || !paint) return;
    const ratio = Math.min(2, window.devicePixelRatio);
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    const samples = new Float32Array(analyser.fftSize);
    const history: number[] = Array.from({ length: HISTORY }, () => 0);
    const id = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value));
      history.push(peak);
      history.shift();
      paint.clearRect(0, 0, canvas.width, canvas.height);
      paint.fillStyle = '#a596dc';
      const step = canvas.width / HISTORY;
      history.forEach((value, i) => {
        const height = Math.max(ratio, Math.sqrt(value) * canvas.height * 0.95);
        paint.fillRect(i * step, (canvas.height - height) / 2, step * 0.55, height);
      });
    }, 40);
    return () => clearInterval(id);
  }, [analyser]);
  return <canvas ref={ref} role="img" aria-label="Microphone level" className="h-14 w-full" />;
};

export const StillWaveform: React.FC<{ peaks: number[]; tone?: 'ice' | 'iris'; className?: string }> = ({
  peaks,
  tone = 'ice',
  className = 'h-8',
}) => (
  <svg viewBox={`0 0 ${peaks.length} 20`} preserveAspectRatio="none" aria-hidden className={`w-full ${className}`}>
    {peaks.map((peak, i) => {
      const height = Math.max(0.8, peak * 19);
      return (
        <rect key={i} x={i + 0.2} y={10 - height / 2} width={0.6} height={height} className={tone === 'iris' ? 'fill-iris' : 'fill-ice'} />
      );
    })}
  </svg>
);
