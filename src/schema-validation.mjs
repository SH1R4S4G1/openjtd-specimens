// Dependency-free evaluator for the JSON Schema vocabulary used by our contract.
// This is deliberately not a general JSON Schema implementation. Fail closed
// if the contract starts using a keyword that this evaluator does not support.
const keywords = new Set(['$schema', '$id', '$defs', '$ref', 'title', 'description',
  'type', 'const', 'enum', 'oneOf', 'properties', 'required', 'additionalProperties',
  'minProperties', 'items', 'minItems', 'maxItems', 'uniqueItems', 'minLength',
  'maxLength', 'pattern', 'minimum', 'maximum', 'multipleOf']);
// multipleOf is evaluated as value / step, which is exact only for a step that is
// a positive integer or 1/2^n (0.5, 0.25, ...); other steps (0.1) are refused.
const exactStep = step => typeof step === 'number' && Number.isFinite(step) && step > 0
  && (Number.isInteger(step) || Number.isInteger(Math.log2(1 / step)));

export function assertSupportedSchema(schema) {
  for (const key of Object.keys(schema)) {
    if (!keywords.has(key)) throw new Error(`Unsupported schema keyword: ${key}`);
  }
  if (Object.hasOwn(schema, 'multipleOf') && !exactStep(schema.multipleOf)) {
    throw new Error(`Unsupported multipleOf ${JSON.stringify(schema.multipleOf)}: only a positive integer or 1/2^n is exact.`);
  }
  for (const map of [schema.$defs, schema.properties]) {
    for (const child of Object.values(map ?? {})) assertSupportedSchema(child);
  }
  for (const child of schema.oneOf ?? []) assertSupportedSchema(child);
  if (schema.items) assertSupportedSchema(schema.items);
  if (schema.additionalProperties !== undefined && schema.additionalProperties !== false) {
    throw new Error('Only closed object schemas are supported.');
  }
}

const schemaError = (location, message) => Object.assign(new Error(`${location}: ${message}`),
  {code: 'ERR_SAMPLE_SCHEMA', path: location});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A value for an error message: JSON, with a string cut to its first 40
// characters (code points) and … after the closing quote.
export function quoteValue(value, limit = 40) {
  if (typeof value !== 'string') return JSON.stringify(value);
  const characters = [...value];
  return characters.length > limit ? `${JSON.stringify(characters.slice(0, limit).join(''))}…` : JSON.stringify(value);
}
// The first sentence of a schema description, without its final period.
const firstSentence = text => (/^.*?\.(?=\s|$)/su.exec(text)?.[0] ?? text).replace(/\.$/u, '');
// The allowed range of a length: min..max, or only the minimum when there is no maximum.
const lengthRange = (length, min = 0, max) => max === undefined ? `${length} is below the minimum ${min}` : `${length} is outside ${min}..${max}`;
const refTarget = (ref, root) => {
  const match = /^#\/\$defs\/([A-Za-z0-9_-]+)$/.exec(ref);
  return match && Object.hasOwn(root.$defs ?? {}, match[1]) ? root.$defs[match[1]] : undefined;
};

// Properties a oneOf branch fixes with const, following $ref (own properties win).
function constProperties(branch, root, seen = new Set()) {
  const result = new Map();
  for (const [name, child] of Object.entries(branch.properties ?? {})) if (Object.hasOwn(child, 'const')) result.set(name, child.const);
  const target = branch.$ref && !seen.has(branch.$ref) ? refTarget(branch.$ref, root) : undefined;
  if (target) for (const [name, value] of constProperties(target, root, new Set([...seen, branch.$ref]))) if (!result.has(name)) result.set(name, value);
  return result;
}

// The discriminator of a oneOf: the first property that every branch fixes
// with a const of its own, all different (document.kind, annotation.capability).
export function oneOfDiscriminator(branches, root) {
  const maps = branches.map(branch => constProperties(branch, root));
  for (const name of maps[0]?.keys() ?? []) {
    if (!maps.every(map => map.has(name))) continue;
    const values = maps.map(map => map.get(name));
    if (new Set(values.map(item => JSON.stringify(item))).size === values.length) return {name, values};
  }
  return undefined;
}

// A oneOf split by JSON type instead (CR-023 references): string enums and one
// object branch. Returns the object branch, or undefined for any other oneOf.
export function oneOfTypeSplit(branches, root) {
  const targets = branches.map(branch => branch.$ref ? refTarget(branch.$ref, root) ?? {} : branch);
  const objects = targets.filter(target => target.type === 'object');
  const enums = targets.filter(target => Array.isArray(target.enum) && target.enum.every(item => typeof item === 'string'));
  return objects.length === 1 && enums.length && objects.length + enums.length === targets.length ? { object: objects[0], values: enums.flatMap(target => target.enum) } : undefined;
}

// CR-053: a oneOf whose branches each have their own JSON type (one header/footer object or an array of
// two). Returns a Map from the type to its branch, or undefined for any other oneOf.
export function oneOfJsonTypes(branches, root) {
  const types = branches.map(branch => (branch.$ref ? refTarget(branch.$ref, root) ?? {} : branch).type);
  return types.every(type => typeof type === 'string') && new Set(types).size === types.length ? new Map(types.map((type, i) => [type, branches[i]])) : undefined;
}

// No branch matched. With a discriminator, report the error of the branch the
// value names, or list the supported values; a oneOf split by type reports the
// supported strings or the object branch's error; otherwise the caller keeps the
// general message.
function explainNoMatch(value, branches, root, location) {
  const split = oneOfTypeSplit(branches, root);
  if (split && typeof value === 'string') throw schemaError(location, `unknown value ${JSON.stringify(value)}; supported: ${split.values.join(', ')}`);
  if (split && value !== null && typeof value === 'object' && !Array.isArray(value)) { validateSchema(value, split.object, root, location); return; }
  const typed = split ? undefined : oneOfJsonTypes(branches, root);
  if (typed) { const jsonType = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value; if (typed.has(jsonType)) { validateSchema(value, typed.get(jsonType), root, location); return; } }
  const key = oneOfDiscriminator(branches, root);
  if (!key || value === null || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, key.name)) return;
  const index = key.values.findIndex(item => same(item, value[key.name]));
  if (index >= 0) { validateSchema(value, branches[index], root, location); return; }
  const label = item => typeof item === 'string' ? item : JSON.stringify(item);
  throw schemaError(`${location}.${key.name}`, `unknown ${key.name} ${JSON.stringify(value[key.name])}; supported: ${key.values.map(label).join(', ')}`);
}

export function validateSchema(value, schema, root = schema, location = '$') {
  const fail = message => { throw schemaError(location, message); };
  if (schema.$ref) {
    const target = refTarget(schema.$ref, root);
    if (!target) fail('unresolved schema reference');
    validateSchema(value, target, root, location);
  }
  if (schema.oneOf) {
    const matches = schema.oneOf.filter(branch => {
      try { validateSchema(value, branch, root, location); return true; } catch { return false; }
    });
    if (matches.length === 0) explainNoMatch(value, schema.oneOf, root, location);
    if (matches.length !== 1) fail('must match exactly one supported structure (check kind/capability, required fields, unknown fields and parameter bounds)');
  }
  if (Object.hasOwn(schema, 'const') && !same(value, schema.const)) fail(`must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some(item => same(value, item))) fail(`must be one of ${schema.enum.join(', ')}`);
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  const isType = type => type === 'null' ? value === null : type === 'array' ? Array.isArray(value)
    : type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value)
    : type === 'integer' ? Number.isInteger(value) : type === 'number' ? typeof value === 'number' && Number.isFinite(value)
    : typeof value === type;
  if (types.length && !types.some(isType)) fail(`must have type ${types.join(' or ')}`);
  if (typeof value === 'string') {
    const length = [...value].length; // JSON Schema lengths count Unicode code points.
    if (length < (schema.minLength ?? 0) || length > (schema.maxLength ?? Infinity)) fail(`string length ${lengthRange(length, schema.minLength, schema.maxLength)} (got ${quoteValue(value)})`);
    // A pattern is not readable; the description says the form when the schema has one.
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) fail(schema.description
      ? `does not match the required form: ${firstSentence(schema.description)} (got ${quoteValue(value)})`
      : `does not match the required pattern ${schema.pattern} (got ${quoteValue(value)})`);
  }
  if (typeof value === 'number' && (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))) {
    const {minimum: min, maximum: max} = schema;
    fail(`${min !== undefined && max !== undefined ? `must be between ${min} and ${max}` : min !== undefined ? `must be at least ${min}` : `must be at most ${max}`} (got ${value})`);
  }
  // The description's first sentence gives the reason, as for a pattern.
  if (typeof value === 'number' && schema.multipleOf !== undefined && !Number.isInteger(value / schema.multipleOf)) {
    fail(`must be a multiple of ${schema.multipleOf}${schema.description ? `: ${firstSentence(schema.description)}` : ''} (got ${value})`);
  }
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) fail(`array length ${lengthRange(value.length, schema.minItems, schema.maxItems)}`);
    if (schema.uniqueItems && new Set(value.map(item => JSON.stringify(item))).size !== value.length) fail('items must be unique');
    if (schema.items) for (let i = 0; i < value.length; i++) validateSchema(value[i], schema.items, root, `${location}[${i}]`);
  } else if (value !== null && typeof value === 'object') {
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) fail(`missing required field ${key}`);
    if (Object.keys(value).length < (schema.minProperties ?? 0)) fail('object must not be empty');
    for (const [key, child] of Object.entries(value)) {
      if (Object.hasOwn(schema.properties ?? {}, key)) validateSchema(child, schema.properties[key], root, `${location}.${key}`);
      else if (schema.additionalProperties === false) fail(`unknown field ${key}`);
    }
  }
}

// Node API accepts JSON data only, without invoking accessors or toJSON hooks.
export function assertJsonData(value, seen = new Set()) {
  if (value === null || ['string', 'boolean'].includes(typeof value)) return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value !== 'object' || seen.has(value)) throw new Error('Catalog must be finite, acyclic JSON data.');
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('Catalog must contain plain JSON records.');
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    if (Array.isArray(value) && key === 'length') continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new Error('Catalog must contain JSON data properties.');
    if (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key)) throw new Error('Invalid JSON array property.');
    assertJsonData(descriptor.value, seen);
  }
  if (Array.isArray(value) && Object.keys(value).length !== value.length) throw new Error('Sparse JSON arrays are not supported.');
  seen.delete(value);
}
