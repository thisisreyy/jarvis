import React from 'react';
import { AudioLines, MessageSquare, Network, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { PanelId } from '../types/assistant';

interface DockProps {
  open: Record<PanelId, boolean>;
  onToggle: (id: PanelId) => void;
  /** Memory decisions waiting for the user. */
  pending: number;
  /** Absent when there is no 3D scene to reset. */
  onResetView?: () => void;
}

const ITEMS = [
  { id: 'comms', label: 'Communications', Icon: MessageSquare },
  { id: 'memory', label: 'Memory', Icon: Network },
  { id: 'voice', label: 'Voice', Icon: AudioLines },
  { id: 'systems', label: 'Systems', Icon: SlidersHorizontal },
] as const;

const Dock: React.FC<DockProps> = ({ open, onToggle, pending, onResetView }) => (
  <nav aria-label="Panels" className="pointer-events-auto flex items-center gap-1">
    {ITEMS.map(({ id, label, Icon }) => (
      <button key={id} onClick={() => onToggle(id)} aria-expanded={open[id]} className="dock-item">
        <Icon size={15} strokeWidth={1.6} />
        <span className="hidden sm:inline">{label}</span>
        <span className="sr-only sm:hidden">{label}</span>
        {id === 'memory' && pending > 0 && (
          <span className="readout rounded-full bg-signal-warn px-1.5 !text-hull-950">
            {pending}
            <span className="sr-only"> waiting for your decision</span>
          </span>
        )}
      </button>
    ))}
    {onResetView && (
      <button onClick={onResetView} aria-label="Reset view" title="Reset view" className="dock-item">
        <RotateCcw size={15} strokeWidth={1.6} />
      </button>
    )}
  </nav>
);

export default Dock;
