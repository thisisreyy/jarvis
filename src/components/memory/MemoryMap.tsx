import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, User } from 'lucide-react';
import { fitLayout, layoutGraph, YOU } from '../../memory/graphLayout';
import { KIND_LABEL, type MemoryRecord } from '../../memory/records';
import { KIND_ICON } from './kindIcons';

interface MemoryMapProps {
  records: MemoryRecord[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}

const MAX_NODES = 60;
/** Above this, names show only around the selected or hovered record. */
const LABEL_ALL = 22;
const PADDING = { x: 58, top: 26, bottom: 76 };
const clip = (label: string) => (label.length > 18 ? `${label.slice(0, 17)}…` : label);

/** Memory as a network. Drag to pan, zoom with the buttons or a pinch, select a record to follow its links. */
const MemoryMap: React.FC<MemoryMapProps> = ({ records, selected, onSelect }) => {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [hovered, setHovered] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  const shown = useMemo(
    () =>
      [...records]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_NODES)
        // Laid out in order of age, so that editing a record does not rearrange the map.
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)),
    [records],
  );
  // Layout depends on which records exist and how they connect, not on their wording.
  const shape = shown.map((record) => `${record.id}:${record.links.join(',')}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { nodes, edges } = useMemo(() => layoutGraph(shown), [shape]);
  const positions = useMemo(
    () =>
      fitLayout(nodes, {
        width: Math.max(0, size.width - PADDING.x * 2),
        height: Math.max(0, size.height - PADDING.top - PADDING.bottom),
        cell: nodes.size <= LABEL_ALL ? { width: 104, height: 44 } : { width: 34, height: 32 },
      }),
    [nodes, size],
  );

  const place = (id: string) => {
    const position = positions.get(id)!;
    const x = PADDING.x + position.x;
    const y = PADDING.top + position.y;
    return {
      x: size.width / 2 + (x - size.width / 2) * view.zoom + view.x,
      y: size.height / 2 + (y - size.height / 2) * view.zoom + view.y,
    };
  };

  const zoomBy = (factor: number) =>
    setView((previous) => {
      const zoom = Math.min(4, Math.max(1, previous.zoom * factor));
      const change = zoom / previous.zoom;
      return zoom === 1 ? { zoom, x: 0, y: 0 } : { zoom, x: previous.x * change, y: previous.y * change };
    });

  // React's wheel listeners are passive, so preventing page zoom needs a native one.
  useEffect(() => {
    const element = frame.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  const focus = hovered ?? selected;
  const near = new Set(focus ? [focus, ...edges.filter((edge) => edge.includes(focus)).flat()] : []);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={frame}
        className={`absolute inset-0 touch-none overflow-hidden ${view.zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
        onPointerDown={(event) => (drag.current = { x: event.clientX, y: event.clientY, moved: false })}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start || event.buttons === 0) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (!start.moved && Math.hypot(dx, dy) < 4) return;
          drag.current = { x: event.clientX, y: event.clientY, moved: true };
          if (view.zoom > 1) setView((previous) => ({ ...previous, x: previous.x + dx, y: previous.y + dy }));
        }}
        onClick={() => {
          if (!drag.current?.moved) onSelect(null);
        }}
      >
        {size.width > 0 && (
          <svg width={size.width} height={size.height} role="group" aria-label="Map of what JARVIS remembers">
            {edges.map(([a, b]) => {
              const from = place(a);
              const to = place(b);
              const lit = focus !== null && (a === focus || b === focus);
              return (
                <line
                  key={`${a}-${b}`}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={lit ? '#7cc8ec' : '#a0c0d6'}
                  strokeOpacity={lit ? 0.9 : focus ? 0.12 : 0.28}
                  strokeWidth={lit ? 1.6 : 1}
                  strokeDasharray={a === YOU || b === YOU ? '2 5' : undefined}
                />
              );
            })}
            {(() => {
              const { x, y } = place(YOU);
              return (
                <g transform={`translate(${x} ${y})`} opacity={focus && !near.has(YOU) ? 0.4 : 1}>
                  <circle r={17} fill="#191d24" stroke="#c4e8f8" strokeWidth={1.5} />
                  <User x={-8} y={-8} width={16} height={16} color="#c4e8f8" strokeWidth={1.6} aria-hidden />
                  <text y={32} textAnchor="middle" className="map-label">
                    You
                  </text>
                </g>
              );
            })()}
            {shown.map((record) => {
              const { x, y } = place(record.id);
              const Icon = KIND_ICON[record.kind];
              const active = record.id === selected;
              const named = shown.length <= LABEL_ALL || near.has(record.id) || view.zoom >= 2;
              return (
                <g
                  key={record.id}
                  transform={`translate(${x} ${y})`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={active}
                  aria-label={`${KIND_LABEL[record.kind]}: ${record.label}`}
                  className="map-node"
                  opacity={focus && !near.has(record.id) ? 0.35 : record.done ? 0.6 : 1}
                  onPointerEnter={() => setHovered(record.id)}
                  onPointerLeave={() => setHovered(null)}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!drag.current?.moved) onSelect(active ? null : record.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    onSelect(active ? null : record.id);
                  }}
                >
                  <title>{`${KIND_LABEL[record.kind]}: ${record.label}`}</title>
                  <circle r={22} fill="transparent" />
                  <circle className="map-disc" r={13} fill={active ? '#7cc8ec' : '#111419'} stroke="#7cc8ec" strokeWidth={1.2} />
                  <Icon x={-6.5} y={-6.5} width={13} height={13} color={active ? '#06070a' : '#7cc8ec'} strokeWidth={1.8} aria-hidden />
                  {named && (
                    <text y={28} textAnchor="middle" className="map-label">
                      {clip(record.label)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <div className="absolute bottom-2 right-3 flex">
        <button onClick={() => zoomBy(1 / 1.5)} disabled={view.zoom === 1} aria-label="Zoom out" className="icon-button disabled:opacity-40">
          <Minus size={16} />
        </button>
        <button onClick={() => zoomBy(1.5)} disabled={view.zoom === 4} aria-label="Zoom in" className="icon-button disabled:opacity-40">
          <Plus size={16} />
        </button>
      </div>
      {records.length > MAX_NODES && (
        <p className="note pointer-events-none absolute bottom-3 left-5">
          Showing the latest {MAX_NODES} of {records.length}.
        </p>
      )}
    </div>
  );
};

export default MemoryMap;
