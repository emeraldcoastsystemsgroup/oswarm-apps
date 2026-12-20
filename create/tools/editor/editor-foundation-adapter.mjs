import { $, state, canEdit, dirty, edit, notify, subscribe } from './editor-state.mjs';
import { saveProject } from './editor-projects.mjs';
import { prepareEditorDocument, refreshEditorDocument } from './editor-handoff.mjs';
import { worldLayer } from './group-geometry.mjs';
import { fontChoices } from './brand-editor.mjs';
import { BLEND_MODES } from './model-validation.mjs';

const selected = () => state.project.layers.find(layer => layer.id === state.selected);
const identity = () => state.id ?? `draft:${state.documentSession}`;
const CANVAS = '#canvas';
const selection = () => ({ kind: ({rect:'shape',ellipse:'shape',freehand:'drawing',path:'path',image:'image',text:'text',group:'group',adjustment:'adjustment'})[selected()?.type]??'layer', ids: selected() ? [state.selected] : [] });
const number = (key, label, value, min, max, unit = 'px') => ({ key, label, type: 'number', value, min, max, unit, step: 'any', group: 'Geometry' });
const text = (key, label, value, type = 'text') => ({ key, label, value, type, group: 'Text' });
const color = (key, label, value) => ({ key, label, value, type: /^#[a-f\d]{6}$/i.test(value) ? 'color' : 'text', group: 'Appearance' });
/** The Format pane's subject: the selected layer, or the canvas itself when nothing is selected. */
const formatSelection = () => selected() ? selection() : { kind: 'canvas', ids: [CANVAS] };

/** With nothing selected, Format edits the canvas: size and background, as Canvas settings did. */
function canvasProperties() {
  const { width, height, background } = state.project, transparent = background === 'transparent';
  return [{ ...number('width', 'Width', width, 1, 8192), group: 'Canvas', step: 1 }, { ...number('height', 'Height', height, 1, 8192), group: 'Canvas', step: 1 },
    { key: 'background', label: 'Background', type: 'color', value: transparent ? '#ffffff' : background, group: 'Canvas', disabled: transparent || !canEdit() },
    { key: 'transparent', label: 'Transparent', type: 'checkbox', value: transparent, group: 'Canvas', disabled: !canEdit() }];
}

function applyCanvasProperty(key, value, expected) {
  if (selected() || expected.documentId !== identity() || expected.revision !== state.revision || expected.selection.ids[0] !== CANVAS) throw new Error('The selection changed. Check the canvas again before editing.');
  const patch = key === 'transparent' ? { background: value ? 'transparent' : '#ffffff' } : key === 'background' ? { background: value } : { [key]: Math.round(value) };
  if (!['width', 'height', 'background', 'transparent'].includes(key)) throw new Error('This property cannot be changed on the canvas.');
  edit({ type: 'project', patch });
}

function textProperties(layer) {
  return [
    text('text', 'Text', layer.text, 'textarea'),
    { ...number('fontSize', 'Font size', layer.fontSize, 1, 1024), group: 'Text' },
    { key: 'fontFamily', label: 'Font', type: 'select', value: layer.fontFamily, group: 'Text', options: fontChoices(layer.fontFamily) },
    { key: 'fontWeight', label: 'Weight', type: 'select', value: String(layer.fontWeight), group: 'Text', options: Array.from({ length: 9 }, (_, index) => ({ value: String((index + 1) * 100), label: ({ 400: 'Regular', 700: 'Bold' })[(index + 1) * 100] ?? String((index + 1) * 100) })) },
    { key: 'align', label: 'Alignment', type: 'select', value: layer.align, group: 'Text', options: ['left', 'center', 'right'].map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) })) },
    { key: 'italic', label: 'Italic', type: 'checkbox', value: Boolean(layer.italic), group: 'Text' },
    { key: 'underline', label: 'Underline', type: 'checkbox', value: Boolean(layer.underline), group: 'Text' },
    { ...number('lineHeight', 'Line height', layer.lineHeight ?? 1.2, 0.8, 3, ''), group: 'Text', step: 0.05 },
    { ...number('letterSpacing', 'Letter spacing', layer.letterSpacing ?? 0, -10, 100, 'px'), group: 'Text', step: 0.5 },
    { ...number('strokeWidth', 'Outline width', layer.strokeWidth ?? 0, 0, 32, 'px'), group: 'Text', step: 0.5 },
    { key: 'stroke', label: 'Outline color', type: 'color', value: layer.stroke ?? '#000000', group: 'Text' },
  ];
}

const blendLabel = value => value[0].toUpperCase() + value.slice(1).replace('-', ' ');
const blendOptions = BLEND_MODES.map(value => ({ value, label: blendLabel(value) }));

function effectProperties(layer) {
  const fields = [{ key: 'shadowEnabled', label: 'Shadow', type: 'checkbox', value: Boolean(layer.shadow), group: 'Shadow' }];
  if (layer.shadow) fields.push(
    { ...color('shadowColor', 'Shadow color', layer.shadow.color), group: 'Shadow' },
    { ...number('shadowOpacity', 'Shadow opacity', Math.round(layer.shadow.opacity * 10000) / 100, 0, 100, '%'), group: 'Shadow' },
    { ...number('shadowBlur', 'Shadow blur', layer.shadow.blur, 0, 64), group: 'Shadow' },
    { ...number('shadowX', 'Shadow X', layer.shadow.offsetX, -512, 512), group: 'Shadow' },
    { ...number('shadowY', 'Shadow Y', layer.shadow.offsetY, -512, 512), group: 'Shadow' });
  fields.push({ key: 'glowEnabled', label: 'Outer glow', type: 'checkbox', value: Boolean(layer.glow), group: 'Glow' });
  if (layer.glow) fields.push(
    { ...color('glowColor', 'Glow color', layer.glow.color), group: 'Glow' },
    { ...number('glowOpacity', 'Glow opacity', Math.round(layer.glow.opacity * 10000) / 100, 0, 100, '%'), group: 'Glow' },
    { ...number('glowBlur', 'Glow blur', layer.glow.blur, 0, 64), group: 'Glow' });
  return fields;
}

function effectPatch(layer, key, value) {
  if (key === 'blendMode') return { blendMode: value === 'normal' ? null : value };
  if (key === 'shadowEnabled') {
    if (typeof value !== 'boolean') throw Error('Choose whether to show a shadow.');
    return { shadow: value ? { color: '#000000', opacity: .3, blur: 12, offsetX: 4, offsetY: 4 } : null };
  }
  const shadowKey = { shadowColor: 'color', shadowOpacity: 'opacity', shadowBlur: 'blur', shadowX: 'offsetX', shadowY: 'offsetY' }[key];
  if (shadowKey) {
    if (!layer.shadow) throw Error('Enable the shadow first.');
    return { shadow: { ...layer.shadow, [shadowKey]: key === 'shadowOpacity' ? value / 100 : value } };
  }
  if (key === 'glowEnabled') {
    if (typeof value !== 'boolean') throw Error('Choose whether to show an outer glow.');
    return { glow: value ? { color: '#38bdf8', opacity: .75, blur: 16 } : null };
  }
  const glowKey = { glowColor: 'color', glowOpacity: 'opacity', glowBlur: 'blur' }[key];
  if (glowKey) {
    if (!layer.glow) throw Error('Enable the outer glow first.');
    return { glow: { ...layer.glow, [glowKey]: key === 'glowOpacity' ? value / 100 : value } };
  }
  return null;
}

/** Expose only properties the current renderer and immutable model actually support. */
export function createLayerProperties() {
  const layer = selected(); if (!layer) return canvasProperties();
  const fields = [text('name', 'Layer name', layer.name)];
  if (layer.type !== 'adjustment') fields.push(
    number('x', 'X', layer.x, -32768, 32768), number('y', 'Y', layer.y, -32768, 32768),
    number('w', 'Width', layer.w, .1, 32768), number('h', 'Height', layer.h, .1, 32768),
    number('rotation', 'Rotation', layer.rotation, -360, 360, '°'));
  fields.push({ ...number('opacity', 'Opacity', Math.round(layer.opacity * 10000) / 100, 0, 100, '%'), group: 'Appearance' });
  if (layer.type !== 'adjustment') fields.push({ key: 'blendMode', label: 'Blend mode', type: 'select', value: layer.blendMode ?? 'normal', group: 'Appearance', options: blendOptions });
  if (['rect', 'ellipse', 'text', 'path'].includes(layer.type)) fields.push(color('fill', 'Color', layer.fill));
  if (['rect', 'ellipse', 'freehand', 'path'].includes(layer.type)) fields.push(
    color('stroke', 'Outline color', layer.stroke),
    { ...number('strokeWidth', 'Outline weight', layer.strokeWidth, layer.type === 'freehand' ? .1 : 0, 512), group: 'Appearance' });
  if (['rect','ellipse'].includes(layer.type)) {
    const shape=layer.shape??(layer.type==='ellipse'?'ellipse':'rectangle');
    fields.push({key:'shape',label:'Shape',type:'select',value:shape,group:'Appearance',options:[['rectangle','Rectangle'],['rounded-rectangle','Rounded rectangle'],['ellipse','Ellipse'],['triangle','Triangle'],['diamond','Diamond'],['line','Line'],['arrow','Arrow'],['polygon','Polygon'],['star','Star']].map(([value,label])=>({value,label}))});
    if(shape==='rounded-rectangle')fields.push({...number('radius','Corner radius',layer.radius??12,0,4096),group:'Appearance'});
    if(shape==='polygon')fields.push({...number('sides','Sides',layer.sides??6,3,24,''),group:'Appearance',step:1});
    if(shape==='star')fields.push(
      {...number('starPoints','Points',layer.starPoints??5,3,24,''),group:'Appearance',step:1},
      {...number('innerRadius','Inner radius',Math.round((layer.innerRadius??0.45)*100),10,90,'%'),group:'Appearance',step:1});
  }
  if (['rect','ellipse','freehand','path'].includes(layer.type)) fields.push(
    {key:'dash',label:'Dash pattern',type:'text',value:(layer.dash??[]).join(', '),group:'Outline'},
    {key:'cap',label:'Line cap',type:'select',value:layer.cap??(layer.type==='freehand'?'round':'butt'),group:'Outline',options:['butt','round','square'].map(value=>({value,label:value}))},
    {key:'join',label:'Line join',type:'select',value:layer.join??(layer.type==='freehand'?'round':'miter'),group:'Outline',options:['miter','round','bevel'].map(value=>({value,label:value}))});
  if (layer.type !== 'adjustment') fields.push(...effectProperties(layer));
  if (layer.type === 'text') fields.push(...textProperties(layer));
  const locked = worldLayer(state.project, layer).locked;
  return fields.map(field => ({ ...field, disabled: locked }));
}

/** Keep the same domain command path and group scaling rules as the existing inspector. */
export function applyLayerProperty(key, value, expected) {
  if (expected?.selection?.ids?.[0] === CANVAS) return applyCanvasProperty(key, value, expected);
  const layer = selected();
  if (!layer || expected.documentId !== identity() || expected.revision !== state.revision ||
      expected.selection.ids.length !== 1 || expected.selection.ids[0] !== layer.id) throw new Error('The selected layer changed. Select it again before editing.');
  const field = createLayerProperties().find(property => property.key === key);
  if (!field || field.disabled) throw new Error('This property cannot be changed on the selected layer.');
  let patch = effectPatch(layer, key, value) ?? { [key]: key === 'opacity' || key === 'innerRadius' ? value / 100 : key === 'fontWeight' ? Number(value) : value };
  if (key === 'shape' && value === 'line' && (!layer.strokeWidth || layer.stroke === 'transparent')) {
    patch = { shape: 'line', stroke: layer.fill && layer.fill !== 'transparent' ? layer.fill : '#7c3aed', strokeWidth: 4 };
  }
  if (key === 'sides' || key === 'starPoints') patch = { [key]: Math.round(Number(value)) };
  if (layer.type === 'text' && key === 'stroke') patch = { stroke: value, ...(layer.strokeWidth > 0 ? {} : { strokeWidth: 2 }) };
  if (layer.type === 'text' && key === 'strokeWidth') patch = value > 0 ? { strokeWidth: value, ...(layer.stroke ? {} : { stroke: '#000000' }) } : { strokeWidth: 0 };
  if (key === 'dash') { if (typeof value !== 'string' || value.length > 160) throw Error('Use at most 16 positive dash lengths separated by commas.'); patch = { dash: value.trim() ? value.trim().split(/[\s,]+/).map(Number) : [] }; }
  if (layer.type === 'group') {
    if (key === 'w') patch.h = value * layer.baseHeight / layer.baseWidth;
    else if (key === 'h') patch.w = value * layer.baseWidth / layer.baseHeight;
  }
  edit({ type: 'update', id: layer.id, patch });
}

function editorState() {
  return { documentId: identity(), revision: state.revision, title: state.project.name,
    selection:selection(), dirty: dirty(), busy: state.loading || state.saving, readOnly: !canEdit(),
    canUndo: state.history.canUndo(), canRedo: state.history.canRedo(),
    status: $('saveStatus').textContent, error: $('editorError').textContent };
}

/** The application retains its model, authority, renderer, advanced tools and AI handoff. */
export async function bindEditorFoundation() {
  const { createEditorFoundation } = await import('/shared/ui/js/editor-foundation.js');
  const {createEditorAssistant}=await import('/shared/ui/js/editor-assistant.js');
  const root = document.querySelector('.editor-workspace'), navigation = root.querySelector('.tool-panel');
  const inspector = root.querySelector('.inspector-panel');
  const layers = inspector.querySelector('section'); layers.classList.add('create-foundation-layers'); navigation.prepend(layers);
  const assistant=createEditorAssistant({app:'create',bot:'create-editor',title:'Create AI partner',root,prepare:async()=>({...await prepareEditorDocument(),selection:selection()}),refresh:refreshEditorDocument,getState:editorState});
  const help = assistant.element.querySelector('.ef-assistant-help'); if (help) help.textContent = 'Ask about this image or request a change. Your draft is saved before each message.';
  assistant.element.querySelector('.ef-assistant-log')?.setAttribute('aria-label', 'Image conversation');
  const releaseAssistant=subscribe(()=>assistant.refresh());
  const foundation = createEditorFoundation({ root, ai:assistant.element, navigation, navigationLabel: 'Layers', viewport: root.querySelector('.canvas-panel'), inspector,
    header: document.querySelector('.editor-header'),
    getState: editorState, getSelection: formatSelection, getProperties: createLayerProperties, applyProperty: applyLayerProperty,
    subscribe, actions: { undo: () => $('undo').click(), redo: () => $('redo').click(), save: () => saveProject() } });
  // The canvas keeps its column: the concierge opens from its one entry (the Today bar's Concierge, or the pane bar) instead of starting open.
  root.querySelector('[data-editor-foundation]')?.dispatchEvent(new CustomEvent('editor-concierge:hide'));
  const flipControls = $('flipControls'), textAlignControls = $('textAlignControls'), transformControls = $('transformControls'), commonProperties = root.querySelector('.ef-common-properties');
  const flipMarker = flipControls && commonProperties ? document.createComment('flip controls original position') : null;
  const alignMarker = textAlignControls && commonProperties ? document.createComment('text align controls original position') : null;
  const transformMarker = transformControls && commonProperties ? document.createComment('transform controls original position') : null;
  if (flipMarker) { flipControls.before(flipMarker); commonProperties.after(flipControls); }
  if (alignMarker) { textAlignControls.before(alignMarker); (flipMarker ? flipControls : commonProperties).after(textAlignControls); }
  if (transformMarker) { transformControls.before(transformMarker); (alignMarker ? textAlignControls : flipMarker ? flipControls : commonProperties).after(transformControls); }
  if (document.activeElement?.closest?.('.ef-panes')) document.activeElement.blur();
  state.foundation = foundation;
  const pendingFields = () => notify();
  root.addEventListener('editor-foundation:draft', pendingFields);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) { if (transformMarker?.parentNode) transformMarker.replaceWith(transformControls); if (alignMarker?.parentNode) alignMarker.replaceWith(textAlignControls); if (flipMarker?.parentNode) flipMarker.replaceWith(flipControls); root.removeEventListener('editor-foundation:draft', pendingFields);releaseAssistant();assistant.destroy(); foundation.destroy(); }
  }, { once: true });
  return foundation;
}
