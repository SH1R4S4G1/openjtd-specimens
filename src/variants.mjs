// CR-018: variants of a Sample Catalog sample. A sample with `variants` stands for the
// combinations of its axes: each combination is the sample with every axis value set at
// the axis path, and an id made from idPattern and the value labels. An optional control
// is the sample with some paths set or removed. The expanded samples are ordinary samples:
// the compiler validates each against the Schema and the semantic checks as usual.
const ID = /^[a-z][a-z0-9-]*$/;
export const VARIANT_LIMITS = Object.freeze({axes:4, values:50, samples:200});
const PARAGRAPH_ELEMENTS = ['headerFooter','columns','paragraphFormats','frames','notes','styles'];

// "document.frames[0].placement.horizontal.distanceChars" → ['document','frames',0,'placement',…]
export function parsePath(path) {
  if (typeof path !== 'string' || !/^document(\.[A-Za-z][A-Za-z0-9]*|\[\d{1,2}\])+$/.test(path)) return null;
  return [...path.matchAll(/([A-Za-z][A-Za-z0-9]*)|\[(\d+)\]/g)].map(m => m[1] ?? Number(m[2]));
}
function walk(root, keys, create) {
  let node = root;
  for (const [i, key] of keys.slice(0, -1).entries()) {
    const next = keys[i + 1];
    if (node[key] === undefined && create && typeof key === 'string' && typeof next === 'string') node[key] = {};
    node = node[key];
    if (node === null || typeof node !== 'object' || (typeof next === 'number') !== Array.isArray(node)) return null;
  }
  return node;
}
function setAt(root, keys, value) {
  const parent = walk(root, keys, true), last = keys.at(-1);
  if (!parent || (typeof last === 'number' && last >= parent.length)) return false;
  parent[last] = structuredClone(value); return true;
}
function removeAt(root, keys) {
  const parent = walk(root, keys, false), last = keys.at(-1);
  if (!parent || !Object.hasOwn(parent, last)) return false;
  if (Array.isArray(parent)) parent.splice(last, 1); else delete parent[last];
  return true;
}
// A label for the id: numbers keep their digits (0.5 → 0p5, -2 → m2), strings and booleans as they are.
function label(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).replace('-', 'm').replace('.', 'p');
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'string' && ID.test(value)) return value;
  return null;
}
// A paragraphs document left without any element is the same body as a text document.
function asText(document) {
  if (document?.kind !== 'paragraphs' || PARAGRAPH_ELEMENTS.some(key => document[key] !== undefined)) return document;
  const {kind, pageBreaks, ...rest} = document;
  return {kind:'text', ...rest};
}

/** Expands the samples of a catalog whose Schema has been validated. Returns the samples and, by id, where each came from. */
export function expandVariants(samples, fail) {
  const out = [], origin = new Map();
  for (const sample of samples) {
    if (!sample.variants) { out.push(sample); continue; }
    const {variants, ...base} = sample, where = `${sample.id}.variants`;
    const axes = variants.axes.map((axis, a) => {
      const keys = parsePath(axis.path);
      if (!keys) fail(sample.id, `${where}.axes[${a}].path: ${JSON.stringify(axis.path)} is not a path under document (keys and [index], such as document.frames[0].placement.horizontal.distanceChars)`);
      if (axis.labels && axis.labels.length !== axis.values.length) fail(sample.id, `${where}.axes[${a}]: labels need one entry per value (${axis.labels.length} labels for ${axis.values.length} values)`);
      const labels = axis.values.map((value, v) => axis.labels?.[v] ?? label(value));
      const missing = labels.findIndex(l => l === null);
      if (missing >= 0) fail(sample.id, `${where}.axes[${a}]: value ${JSON.stringify(axis.values[missing])} has no label for the id; give labels`);
      if (!variants.idPattern.includes(`{${axis.name}}`)) fail(sample.id, `${where}.idPattern must contain {${axis.name}}`);
      return {...axis, keys, labels};
    });
    const names = axes.map(axis => axis.name);
    if (new Set(names).size !== names.length) fail(sample.id, `${where}.axes: axis names must be unique`);
    const unknown = [...variants.idPattern.matchAll(/\{([^}]*)\}/g)].map(m => m[1]).filter(name => !names.includes(name));
    if (unknown.length) fail(sample.id, `${where}.idPattern names ${unknown.map(n => `{${n}}`).join(', ')}, which is not an axis`);
    // Combinations in axis order, the last axis fastest.
    let combos = [[]];
    for (const axis of axes) combos = combos.flatMap(combo => axis.values.map((_, v) => [...combo, v]));
    if (combos.length > VARIANT_LIMITS.samples) fail(sample.id, `${where} expands to ${combos.length} samples; at most ${VARIANT_LIMITS.samples}`);
    for (const combo of combos) {
      const id = axes.reduce((pattern, axis, a) => pattern.replaceAll(`{${axis.name}}`, axis.labels[combo[a]]), variants.idPattern);
      if (!ID.test(id) || id.length > 60) fail(sample.id, `${where}: the id ${JSON.stringify(id)} made from idPattern is not a sample id (a lowercase letter a-z first, then a-z, 0-9 or hyphens, at most 60)`);
      const variant = structuredClone(base); variant.id = id;
      const values = {};
      for (const [a, axis] of axes.entries()) {
        const value = axis.values[combo[a]];
        if (!setAt(variant, axis.keys, value)) fail(sample.id, `${where}.axes[${a}].path: ${axis.path} does not lead to a field of the sample (a missing list entry or a value that is not an object)`);
        values[axis.name] = value;
        variant.expected = [...(variant.expected ?? []), {property:`variant.${axis.name}`, value:typeof value === 'object' && value !== null ? JSON.stringify(value) : value}];
      }
      out.push(variant); origin.set(id, {of:sample.id, values});
    }
    if (variants.control) {
      const {id, set = [], remove = []} = variants.control, control = structuredClone(base);
      control.id = id;
      for (const [k, item] of set.entries()) { const keys = parsePath(item.path); if (!keys || !setAt(control, keys, item.value)) fail(sample.id, `${where}.control.set[${k}].path: ${JSON.stringify(item.path)} does not lead to a field of the sample`); }
      for (const [k, path] of remove.entries()) { const keys = parsePath(path); if (!keys || !removeAt(control, keys)) fail(sample.id, `${where}.control.remove[${k}]: ${JSON.stringify(path)} is not a field of the sample`); }
      control.document = asText(control.document);
      if (control.document.kind === 'text' && sample.document.kind === 'paragraphs' && !control.feature?.startsWith('plain')) control.feature = 'plain-text';
      control.expected = [...(control.expected ?? []), {property:'variant.control', value:true}];
      out.push(control); origin.set(id, {of:sample.id, control:true});
    }
  }
  return {samples:out, origin};
}
