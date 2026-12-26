import { describe, expect, it } from 'vitest';
import { frameEntity, type Insets } from './framing';

const FOV = 38;
/** The shell's outline on screen, worked out from the camera independently of the framing code. */
function outline(width: number, height: number, insets: Insets) {
  const { distance, offsetX, offsetY } = frameEntity(width, height, insets, FOV);
  const radius = (Math.tan(Math.asin(3.02 / distance)) / Math.tan((FOV * Math.PI) / 360)) * (height / 2);
  const [x, y] = [width / 2 - offsetX, height / 2 - offsetY];
  return { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
}

describe('framing', () => {
  it.each([
    [1470, 826, { left: 312, right: 312, top: 24, bottom: 200 }],
    [1288, 723, { left: 420, right: 40, top: 24, bottom: 200 }],
    [1288, 723, { left: 420, right: 420, top: 24, bottom: 200 }],
    [390, 844, { left: 0, right: 0, top: 90, bottom: 220 }],
  ])('keeps the entity clear of the interface at %i by %i', (width, height, insets) => {
    const edge = outline(width, height, insets);
    expect(edge.left).toBeGreaterThanOrEqual(insets.left);
    expect(edge.right).toBeLessThanOrEqual(width - insets.right);
    expect(edge.top).toBeGreaterThanOrEqual(insets.top);
    expect(edge.bottom).toBeLessThanOrEqual(height - insets.bottom);
  });
});
