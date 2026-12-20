
export const MIN_TOUCH_ZOOM = 0.1;
export const MAX_TOUCH_ZOOM = 8;

/** Clamp a continuous canvas zoom factor into supported bounds. */
export function clampZoomScale(scale, min = MIN_TOUCH_ZOOM, max = MAX_TOUCH_ZOOM) {
  const n = Number(scale);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.max(min, Math.min(max, n));
}

/** Compute the fit-to-viewport scale matching fitCanvas without changing document coordinates. */
export function computeFitScale(viewportWidth, viewportHeight, projectWidth, projectHeight, hasRulers = false) {
  const pad = hasRulers ? 84 : 60;
  const availW = Math.max(1, Number(viewportWidth || 0) - pad);
  const availH = Math.max(1, Number(viewportHeight || 0) - pad);
  const w = Math.max(1, Number(projectWidth || 1));
  const h = Math.max(1, Number(projectHeight || 1));
  return Math.max(0.01, Math.min(availW / w, availH / h, 1));
}

/** Measure midpoint and inter-finger distance for two active pointers. */
export function twoPointerMetrics(a, b) {
  const ax = Number(a?.x || 0), ay = Number(a?.y || 0);
  const bx = Number(b?.x || 0), by = Number(b?.y || 0);
  return {
    centerX: (ax + bx) / 2,
    centerY: (ay + by) / 2,
    distance: Math.hypot(bx - ax, by - ay),
  };
}

/** Return true when a second simultaneous touch/pointer must cancel any single-finger canvas edit. */
export function shouldCancelSinglePointerGesture(activePointerCount) {
  return Number(activePointerCount || 0) >= 2;
}

/**
 * Compute updated zoom scale and viewport scroll offsets for a two-finger pinch and pan gesture,
 * pinning the canvas pixel under the initial pinch midpoint beneath the moving fingers.
 */
export function computePinchPanFrame(start, current) {
  const baseScale = clampZoomScale(start?.scale ?? 1);
  const startDist = Math.max(1, Number(start?.distance || 1));
  const currDist = Math.max(1, Number(current?.distance || startDist));
  const scale = clampZoomScale(baseScale * (currDist / startDist));
  const ratio = scale / baseScale;
  const vLeft = Number(start?.viewportLeft || 0);
  const vTop = Number(start?.viewportTop || 0);
  const anchorX = Number(start?.scrollLeft || 0) + (Number(start?.centerX || 0) - vLeft);
  const anchorY = Number(start?.scrollTop || 0) + (Number(start?.centerY || 0) - vTop);
  const scrollLeft = Math.max(0, Math.round(anchorX * ratio - (Number(current?.centerX || 0) - vLeft)));
  const scrollTop = Math.max(0, Math.round(anchorY * ratio - (Number(current?.centerY || 0) - vTop)));
  return { scale, scrollLeft, scrollTop };
}

/** Compute updated zoom scale and scroll offsets for Ctrl/Cmd + wheel zoom around a pointer. */
export function computeWheelZoomFrame(start, clientX, clientY, deltaY) {
  const baseScale = clampZoomScale(start?.scale ?? 1);
  const factor = Math.exp(-Math.max(-240, Math.min(240, Number(deltaY || 0))) * 0.0025);
  const scale = clampZoomScale(baseScale * factor);
  const ratio = scale / baseScale;
  const vLeft = Number(start?.viewportLeft || 0);
  const vTop = Number(start?.viewportTop || 0);
  const anchorX = Number(start?.scrollLeft || 0) + (Number(clientX || 0) - vLeft);
  const anchorY = Number(start?.scrollTop || 0) + (Number(clientY || 0) - vTop);
  return {
    scale,
    scrollLeft: Math.max(0, Math.round(anchorX * ratio - (Number(clientX || 0) - vLeft))),
    scrollTop: Math.max(0, Math.round(anchorY * ratio - (Number(clientY || 0) - vTop))),
  };
}

/** Format a live zoom scale as a readable percentage label for the zoom control. */
export function formatZoomPercent(scale) {
  return `${Math.max(1, Math.round(clampZoomScale(scale) * 100))}%`;
}
