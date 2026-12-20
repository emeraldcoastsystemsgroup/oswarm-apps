import { traceVector, traceShape, shapeVertices } from './vector-geometry.mjs';
import { parentGroup } from './group-geometry.mjs';
import { number, validateProject } from './model-validation.mjs';

/** @description Convert canvas coordinates into the unrotated local layer rectangle.
 * @param {object} layer Normalized layer.
 * @param {{x:number,y:number}} point Canvas-space point.
 * @returns {{x:number,y:number}} Layer-local point in project pixels. */
export function worldToLayer(layer, point) {
  const angle = -layer.rotation * Math.PI / 180, x = point.x - layer.x - layer.w / 2, y = point.y - layer.y - layer.h / 2;
  const fx = layer.flipX ? -1 : 1, fy = layer.flipY ? -1 : 1;
  let lx = (x * Math.cos(angle) - y * Math.sin(angle)) * fx;
  let ly = (x * Math.sin(angle) + y * Math.cos(angle)) * fy;
  if (layer.skewX) lx -= Math.tan(layer.skewX * Math.PI / 180) * ly;
  if (layer.skewY) ly -= Math.tan(layer.skewY * Math.PI / 180) * lx;
  return { x: lx + layer.w / 2, y: ly + layer.h / 2 };
}

function painted(color) { return color !== 'transparent' && !/^#[a-f0-9]{3}0$|^#[a-f0-9]{6}00$/i.test(color); }

function rectangle(point, width, height, padding) {
  return point.x >= -padding && point.x <= width + padding && point.y >= -padding && point.y <= height + padding;
}

function ellipse(point, width, height, padding) {
  const rx = width / 2 + padding, ry = height / 2 + padding;
  return rx > 0 && ry > 0 && ((point.x - width / 2) / rx) ** 2 + ((point.y - height / 2) / ry) ** 2 <= 1;
}

function segmentDistance(point, first, last) {
  const dx = last.x - first.x, dy = last.y - first.y, squared = dx * dx + dy * dy;
  const fraction = squared ? Math.max(0, Math.min(1, ((point.x - first.x) * dx + (point.y - first.y) * dy) / squared)) : 0;
  return Math.hypot(point.x - first.x - fraction * dx, point.y - first.y - fraction * dy);
}

function strokeHit(layer, point, tolerance) {
  if (!painted(layer.stroke)) return false;
  const radius = layer.strokeWidth / 2 + tolerance, points = layer.points.map(item => ({ x: item.x * layer.w, y: item.y * layer.h }));
  return points.some((item, index) => segmentDistance(point, index ? points[index - 1] : item, item) <= radius);
}

function vectorHit(layer, point, tolerance) {
  if (typeof Path2D !== 'function') return rectangle(point, layer.w, layer.h, tolerance);
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : globalThis.document?.createElement('canvas');
  const ctx = canvas?.getContext('2d'); if (!ctx) return false;
  if (layer.clip) {
    const clip = new Path2D(); layer.clip.forEach((at, index) => index ? clip.lineTo(at.x * layer.w, at.y * layer.h) : clip.moveTo(at.x * layer.w, at.y * layer.h));
    clip.closePath(); if (!ctx.isPointInPath(clip, point.x, point.y)) return false;
  }
  const path = new Path2D(); traceVector(path, layer);
  if ((painted(layer.fill) || layer.gradient) && ctx.isPointInPath(path, point.x, point.y, layer.fillRule)) return true;
  ctx.lineWidth = layer.strokeWidth + tolerance * 2; ctx.lineCap = layer.cap; ctx.lineJoin = layer.join; ctx.setLineDash(layer.dash);
  return painted(layer.stroke) && layer.strokeWidth > 0 && ctx.isPointInStroke(path, point.x, point.y);
}

function pointInPolygon(point, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[i], b = vertices[j];
    if (((a.y > point.y) !== (b.y > point.y))
      && (point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x)) inside = !inside;
  }
  return inside;
}

function primitiveHit(layer, point, tolerance) {
  const kind = layer.shape ?? (layer.type === 'ellipse' ? 'ellipse' : 'rectangle');
  if (kind === 'line') {
    if (!painted(layer.stroke) || layer.strokeWidth <= 0) return false;
    return segmentDistance(point, { x: 0, y: layer.h / 2 }, { x: layer.w, y: layer.h / 2 }) <= Math.max(layer.strokeWidth, 8) / 2 + tolerance;
  }
  if (typeof Path2D === 'function') {
    const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(1,1):globalThis.document?.createElement('canvas'),ctx=canvas?.getContext('2d');
    if(ctx){const path=new Path2D();traceShape(path,layer);if(painted(layer.fill)&&ctx.isPointInPath(path,point.x,point.y))return true;ctx.lineWidth=layer.strokeWidth+2*tolerance;ctx.lineCap=layer.cap??'butt';ctx.lineJoin=layer.join??'miter';ctx.setLineDash(layer.dash??[]);return painted(layer.stroke)&&layer.strokeWidth>0&&ctx.isPointInStroke(path,point.x,point.y);}
  }
  const verts = shapeVertices(layer);
  if (verts) {
    if (painted(layer.fill) && pointInPolygon(point, verts)) return true;
    return painted(layer.stroke) && layer.strokeWidth > 0 && verts.some((v, i) => segmentDistance(point, v, verts[(i + 1) % verts.length]) <= layer.strokeWidth / 2 + tolerance);
  }
  if(kind==='rounded-rectangle'){const r=Math.min(layer.radius??12,layer.w/2,layer.h/2),distance=Math.hypot(Math.max(r-point.x,0,point.x-(layer.w-r)),Math.max(r-point.y,0,point.y-(layer.h-r)));if(painted(layer.fill)&&distance<=r&&rectangle(point,layer.w,layer.h,0))return true;return painted(layer.stroke)&&layer.strokeWidth>0&&distance<=r+layer.strokeWidth/2+tolerance&&(!rectangle(point,layer.w,layer.h,-layer.strokeWidth/2-tolerance)||distance>=r-layer.strokeWidth/2-tolerance);}
  const shape=kind==='ellipse'?ellipse:rectangle;if(painted(layer.fill)&&shape(point,layer.w,layer.h,tolerance))return true;const padding=layer.strokeWidth/2+tolerance;return painted(layer.stroke)&&layer.strokeWidth>0&&shape(point,layer.w,layer.h,padding)&&!shape(point,layer.w,layer.h,-padding);
}

function contains(layer, point, tolerance) {
  if (layer.type === 'freehand') return strokeHit(layer, point, tolerance);
  if (layer.type === 'path') return vectorHit(layer, point, tolerance);
  if (layer.type === 'group') return rectangle(point, layer.w, layer.h, tolerance);
  if (layer.type === 'image') return rectangle(point, layer.w, layer.h, tolerance);
  if (layer.type === 'text') return (painted(layer.fill) || (Boolean(layer.stroke) && layer.strokeWidth > 0)) && rectangle(point, layer.w, layer.h, tolerance);
  return primitiveHit(layer,point,tolerance);
}

/** @description Pick the uppermost painted layer; hidden, transparent and locked layers do not intercept editing.
 * @param {object} project Layered project, with bottom-to-top ordering.
 * @param {{x:number,y:number}} point Canvas-space point.
 * @param {{tolerance?:number,includeLocked?:boolean}} options Pixel tolerance and explicit locked-layer selection.
 * @returns {object|null} Independent selected layer or null; images/text use their geometric boxes. */
export function hitTest(project, point, options = {}) {
  number(point?.x, -65536, 65536, 'Pointer x'); number(point?.y, -65536, 65536, 'Pointer y');
  const tolerance = number(options.tolerance ?? 0, 0, 100, 'Hit tolerance'), normalized = validateProject(project);
  for (const layer of normalized.layers.slice().reverse()) {
    if (parentGroup(normalized, layer.id) || layer.type === 'adjustment' || !layer.visible || layer.opacity === 0 || (layer.locked && !options.includeLocked)) continue;
    if (contains(layer, worldToLayer(layer, point), tolerance)) return layer;
  }
  return null;
}
