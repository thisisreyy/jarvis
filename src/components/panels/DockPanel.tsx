import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';

interface DockPanelProps {
  title: string;
  side: 'left' | 'right';
  /** Extra room on large screens. */
  wide?: boolean;
  onClose: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/** A glass slab docked beside the entity. A sheet over the lower screen on small displays. */
const DockPanel: React.FC<DockPanelProps> = ({ title, side, wide, onClose, actions, children }) => {
  const ref = useRef<HTMLElement>(null);
  const direction = side === 'left' ? -1 : 1;

  // Focus follows the panel in, and returns to whatever opened it.
  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <motion.section
      ref={ref}
      tabIndex={-1}
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
      className={`dock-panel panel ${wide ? 'dock-panel-wide' : ''} ${side === 'left' ? 'lg:left-7' : 'lg:right-7'}`}
      initial={{ opacity: 0, x: 40 * direction, rotateY: -14 * direction }}
      animate={{ opacity: 1, x: 0, rotateY: -3 * direction }}
      exit={{ opacity: 0, x: 30 * direction, rotateY: -10 * direction }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      style={{ transformPerspective: 1300, transformOrigin: side === 'left' ? '0% 50%' : '100% 50%' }}
    >
      <header className="flex items-center gap-1 px-5 pb-3 pt-4">
        <h2 className="flex-1 font-display text-lg font-medium text-ink">{title}</h2>
        {actions}
        <button onClick={onClose} aria-label={`Close ${title}`} className="icon-button">
          <X size={16} strokeWidth={1.6} />
        </button>
      </header>
      {children}
    </motion.section>
  );
};

export default DockPanel;
