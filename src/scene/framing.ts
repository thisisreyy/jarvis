/** Screen edges already taken by text and controls, in CSS pixels. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Just outside the containment shell, the largest part of the entity. */
const RADIUS = 3.1;

/**
 * Where the camera has to be for the whole entity to sit inside the space the
 * interface leaves free. Offsets are how far that space's centre is from the
 * window's, in pixels.
 */
export function frameEntity(width: number, height: number, insets: Insets, fovDegrees: number) {
  const freeWidth = Math.max(160, width - insets.left - insets.right);
  const freeHeight = Math.max(160, height - insets.top - insets.bottom);
  const radius = Math.min(freeWidth, freeHeight) / 2;
  const slope = (radius / (height / 2)) * Math.tan((fovDegrees * Math.PI) / 360);
  return {
    distance: RADIUS / Math.sin(Math.atan(slope)),
    offsetX: width / 2 - (insets.left + freeWidth / 2),
    offsetY: height / 2 - (insets.top + freeHeight / 2),
  };
}
