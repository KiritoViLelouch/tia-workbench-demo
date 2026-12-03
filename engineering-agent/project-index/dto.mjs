import {createHash} from 'node:crypto';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const text = v => typeof v === 'string' && v.trim().length > 0 && !v.includes('\0');
export const path = v => text(v) && v.split(/[\\/]/u).every(p => text(p) && p !== '.' && p !== '..');
const own = (o, k) => Object.hasOwn(o, k);
const fail = (at, message) => { throw new TypeError(`${at}: ${message}`); };

// Return canonical JSON only from frozen data. In particular, do not invoke a getter or toJSON.
export function frozenCanonical(value, at = '$', ancestors = new WeakSet()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== 'object' || !Object.isFrozen(value)) fail(at, 'expected deeply frozen JSON data');
  const array = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) fail(at, 'unsupported DTO prototype');
  if (ancestors.has(value)) fail(at, 'cyclic DTO');
  const keys = Reflect.ownKeys(value);
  if (keys.some(k => typeof k !== 'string')) fail(at, 'symbol keys are not JSON data');
  if (array && (keys.length !== value.length + 1 || keys.some((k, i) => k !== 'length' && k !== String(i)))) fail(at, 'expected a dense JSON array');
  ancestors.add(value);
  const entry = k => {
    const d = Object.getOwnPropertyDescriptor(value, k);
    if (!d.enumerable || !own(d, 'value')) fail(`${at}.${k}`, 'expected enumerable data property');
    return frozenCanonical(d.value, `${at}.${k}`, ancestors);
  };
  const json = array ? `[${keys.filter(k => k !== 'length').map(entry).join(',')}]`
    : `{${keys.sort().map(k => `${JSON.stringify(k)}:${entry(k)}`).join(',')}}`;
  ancestors.delete(value);
  return json;
}

const naturalNumber = v => Number.isSafeInteger(v) && v >= 0;
const coverage = v => ['complete', 'partial', 'unknown'].includes(v);
const source = v => text(v) || object(v) && Object.keys(v).length > 0;
const is = expected => v => v === expected;
const optional = check => v => v === undefined || check(v);
const shape = (v, at, fields) => {
  if (!object(v)) fail(at, 'expected DTO object');
  for (const k of Object.keys(v)) if (!own(fields, k)) fail(`${at}.${k}`, 'unrecognized DTO field');
  for (const [k, ok] of Object.entries(fields)) {
    if (!ok(own(v, k) ? v[k] : undefined, `${at}.${k}`)) fail(`${at}.${k}`, 'missing or invalid DTO field');
  }
  return true;
};
const list = check => (v, at) => {
  if (!Array.isArray(v)) fail(at, 'expected DTO array');
  v.forEach((item, i) => check(item, `${at}[${i}]`));
  return true;
};
const fields = spec => (v, at) => shape(v, at, spec);
// Pass locations through nested field validators (including optional facets).
const fieldShape = shape;
const opt = check => (v, at) => v === undefined || check(v, at);
const facet = entries => fields({coverage, entries: list(entries), source});

const destination = (v, at) => {
  const kind = v?.kind;
  const spec = {
    address: {address: text}, symbol: {symbolPath: text},
    'non-output': {reason: text}, unknown: {reason: text, possibleAddresses: opt(list(text))},
    indirect: {reason: text, possibleAddresses: opt(list(text))},
  };
  if (!own(spec, kind)) fail(at, 'invalid destination kind');
  return fieldShape(v, at, {kind: is(kind), ...spec[kind]});
};
const binding = (v, at) => {
  const kind = v?.kind;
  const spec = {
    address: {address: text}, alias: {symbolPath: text}, 'non-output': {reason: text}, unknown: {reason: text},
  };
  if (!own(spec, kind)) fail(at, 'invalid tag binding kind');
  return fieldShape(v, at, {kind: is(kind), ...spec[kind]});
};
const call = (v, at) => {
  const kind = v?.kind;
  if (kind === 'direct') return shape(v, at, {kind: is(kind), blockPath: path, source});
  if (kind === 'unknown' || kind === 'indirect') return shape(v, at, {kind: is(kind), reason: text, source});
  return fail(at, 'invalid call kind');
};
const write = fields({id: text, destination, source});
const writeFacet = (v, at) => {
  facet(write)(v, at);
  const ids = new Set();
  for (const site of v.entries) {
    if (ids.has(site.id)) fail(at, `duplicate write id: ${site.id}`);
    ids.add(site.id);
  }
  return true;
};
const member = fields({name: text, section: text, dataType: v => v === null || text(v), typePath: optional(path), source: optional(source)});
const block = fields({
  blockPath: path, source, kind: optional(text), number: optional(naturalNumber), language: optional(text),
  interface: opt(facet(member)), calls: opt(facet(call)), writes: opt(writeFacet),
});
const plc = fields({
  softwarePath: path, source, devicePath: optional(path),
  blocks: facet(block), entrypoints: facet(fields({blockPath: path, source})),
  tags: facet(fields({symbolPath: text, dataType: optional(text), binding, source})),
});
const snapshot = fields({
  schemaVersion: is('1.0'), projectIdentity: text, revision: optional(naturalNumber),
  baselineManifestSha256: optional(v => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v)),
  source, softwareCoverage: coverage, plcs: list(plc),
});
export function snapshotDigest(dto) {
  const json = frozenCanonical(dto);
  snapshot(dto, '$');
  return createHash('sha256').update(json).digest('hex');
}
