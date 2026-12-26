import React from 'react';

/** Optics over the scene but beneath the interface: vignette and corner marks. */
const ViewportFrame: React.FC = () => (
  <div className="pointer-events-none absolute inset-0 z-[12]" aria-hidden="true">
    <div className="vignette absolute inset-0" />
    <div className="frame-corner left-4 top-4 border-l border-t" />
    <div className="frame-corner right-4 top-4 border-r border-t" />
    <div className="frame-corner bottom-4 left-4 border-b border-l" />
    <div className="frame-corner bottom-4 right-4 border-b border-r" />
  </div>
);

export default ViewportFrame;
