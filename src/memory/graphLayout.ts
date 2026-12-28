import type { MemoryRecord } from './records';

export const YOU = 'you';

export interface GraphLayout {
  /** Positions in the unit square. */
  nodes: Map<string, { x: number; y: number }>;
  edges: [string, string][];
}

/**
 * Force-directed layout, settled in one go and with no randomness, so the same
 * memory always draws the same map. Each connected group hangs off "you" by its
 * best-connected record rather than every record doing so.
 */
export function layoutGraph(records: MemoryRecord[], iterations = 260): GraphLayout {
  const ids = [YOU, ...records.map((record) => record.id)];
  const index = new Map(ids.map((id, i) => [id, i]));
  const edges: [string, string][] = [];
  const neighbours = new Map<string, string[]>(ids.map((id) => [id, []]));
  const connect = (a: string, b: string) => {
    if (neighbours.get(a)!.includes(b)) return;
    edges.push([a, b]);
    neighbours.get(a)!.push(b);
    neighbours.get(b)!.push(a);
  };
  for (const record of records) for (const link of record.links) if (index.has(link)) connect(record.id, link);

  const seen = new Set<string>([YOU]);
  for (const record of records) {
    if (seen.has(record.id)) continue;
    const group = [record.id];
    seen.add(record.id);
    for (let i = 0; i < group.length; i++) {
      for (const next of neighbours.get(group[i])!) {
        if (seen.has(next)) continue;
        seen.add(next);
        group.push(next);
      }
    }
    connect(YOU, group.reduce((best, id) => (neighbours.get(id)!.length > neighbours.get(best)!.length ? id : best)));
  }

  // Golden-angle spiral: evenly spread, and nothing starts on top of anything else.
  const x = ids.map((_, i) => Math.cos(i * 2.39996) * Math.sqrt(i));
  const y = ids.map((_, i) => Math.sin(i * 2.39996) * Math.sqrt(i));
  const pairs = edges.map(([a, b]) => [index.get(a)!, index.get(b)!]);
  const fx = new Float64Array(ids.length);
  const fy = new Float64Array(ids.length);

  for (let step = 0; step < iterations; step++) {
    fx.fill(0);
    fy.fill(0);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const dx = x[i] - x[j];
        const dy = y[i] - y[j];
        const push = 1.6 / Math.max(0.05, dx * dx + dy * dy);
        fx[i] += dx * push;
        fy[i] += dy * push;
        fx[j] -= dx * push;
        fy[j] -= dy * push;
      }
      fx[i] -= x[i] * 0.06;
      fy[i] -= y[i] * 0.06;
    }
    for (const [a, b] of pairs) {
      const dx = x[b] - x[a];
      const dy = y[b] - y[a];
      const pull = 0.35 * (1 - 1.2 / Math.max(0.1, Math.hypot(dx, dy)));
      fx[a] += dx * pull;
      fy[a] += dy * pull;
      fx[b] -= dx * pull;
      fy[b] -= dy * pull;
    }
    const heat = 0.4 * (1 - step / iterations) + 0.01;
    for (let i = 0; i < ids.length; i++) {
      const size = Math.hypot(fx[i], fy[i]);
      const move = Math.min(size * 0.3, heat) / (size || 1);
      x[i] += fx[i] * move;
      y[i] += fy[i] * move;
    }
  }

  const fit = (values: number[]) => {
    const min = Math.min(...values);
    const span = Math.max(...values) - min;
    return values.map((value) => (span < 1e-6 ? 0.5 : (value - min) / span));
  };
  const ux = fit(x);
  const uy = fit(y);
  return { nodes: new Map(ids.map((id, i) => [id, { x: ux[i], y: uy[i] }])), edges };
}

export interface Box {
  width: number;
  height: number;
  /** Space each node needs, its label included. */
  cell: { width: number; height: number };
}

/** Scales a layout to pixels, then pushes nodes apart until their labels are clear of each other. */
export function fitLayout(nodes: GraphLayout['nodes'], { width, height, cell }: Box): GraphLayout['nodes'] {
  const points = [...nodes].map(([id, { x, y }]) => ({ id, x: x * width, y: y * height }));
  for (let pass = 0; pass < 120; pass++) {
    let clear = true;
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const [a, b] = [points[i], points[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = cell.width - Math.abs(dx);
        const overlapY = cell.height - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;
        clear = false;
        // Along whichever axis needs the smaller move, relative to the cell.
        if (overlapX / cell.width < overlapY / cell.height) {
          const push = (overlapX / 2) * (dx < 0 ? -1 : 1);
          a.x -= push;
          b.x += push;
        } else {
          const push = (overlapY / 2) * (dy < 0 ? -1 : 1);
          a.y -= push;
          b.y += push;
        }
      }
    }
    for (const point of points) {
      point.x = Math.min(width, Math.max(0, point.x));
      point.y = Math.min(height, Math.max(0, point.y));
    }
    if (clear) break;
  }
  return new Map(points.map(({ id, x, y }) => [id, { x, y }]));
}
