// Scrolling while something is dragged: the browser doesn't scroll the page when a dragged card nears its edge, so a
// mini low in the lists couldn't be dragged up onto the board. Nothing here reads the page: the pointer and the
// window's height are handed in.

/** How near the top or bottom of the window (px) the pointer scrolls the page, and how fast at the very edge. */
export const EDGE_ZONE = 90;
export const EDGE_MAX_SPEED = 40; // px a step: the browser repeats a drag's dragover about every 50 ms

/**
 * How far to scroll the page this step for a pointer at `y` in a window `height` high: up (negative) near the top,
 * down near the bottom, faster the nearer the edge, and not at all in between.
 */
export function edgeSpeed(y, height, { zone = EDGE_ZONE, max = EDGE_MAX_SPEED } = {}) {
  if (y == null || !(height > 2 * zone)) return 0;
  const near = (d) => Math.ceil(max * (1 - Math.max(0, d) / zone));
  if (y < zone) return -near(y);
  if (y > height - zone) return near(height - y);
  return 0;
}
