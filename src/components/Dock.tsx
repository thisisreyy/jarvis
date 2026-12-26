import React from 'react';
import { MessageSquare, Network, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { PanelId } from '../types/assistant';

interface DockProps {
  open: Record<PanelId, boolean>;
  onToggle: (id: PanelId) => void;
  /** Absent when there is no 3D scene to reset. */
  onResetView?: () => void;
}

const ITEMS = [
  { id: 'comms', label: 'Communications', Icon: MessageSquare },
  { id: 'memory', label: 'Memory', Icon: Network },
  { id: 'systems', label: 'Systems', Icon: SlidersHorizontal },
] as const;

const Dock: React.FC<DockProps> = ({ open, onToggle, onResetView }) => (
  <nav aria-label="Panels" className="pointer-events-auto flex items-center gap-1">
    {ITEMS.map(({ id, label, Icon }) => (
      <button key={id} onClick={() => onToggle(id)} aria-expanded={open[id]} className="dock-item">
        <Icon size={15} strokeWidth={1.6} />
        <span className="hidden sm:inline">{label}</span>
        <span className="sr-only sm:hidden">{label}</span>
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
