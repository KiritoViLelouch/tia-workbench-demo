import { createHash, randomUUID } from 'node:crypto';
import { mkdir, link, rm, open, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const taskSchema = JSON.parse(await readFile(new URL('./task-contract.schema.json', import.meta.url), 'utf8'));
const record = v => v !== null && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
export function canonical(value) {
  if (record(value)) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  if (Array.isArray(value)) return `[${Array.from(value, canonical).join(',')}]`;
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value)) return JSON.stringify(value);
  throw new TypeError('Expected JSON data');
}
export const digest = value => createHash('sha256').update(canonical(value)).digest('hex');

// Validator for the deliberately small schema vocabulary used by task-contract.schema.json.
function inspect(spec, value, path, issues) {
  const fail = key => issues.push({ path, code: key });
  if ('const' in spec && value !== spec.const) fail('const');
  if (spec.enum && !spec.enum.includes(value)) fail('enum');
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : record(value) ? 'object' : Number.isSafeInteger(value) ? 'integer' : typeof value === 'object' ? 'invalid' : typeof value;
  if (spec.type && ![spec.type].flat().includes(type)) return fail('type');
  if (type === 'string') {
    const length = [...value].length;
    if (length < spec.minLength || length > spec.maxLength || !value.trim()) fail('length');
    if (spec.pattern && !new RegExp(spec.pattern, 'u').test(value)) fail('pattern');
  }
  if (type === 'integer' && value < spec.minimum) fail('minimum');
  if (type === 'array') {
    const elements = Array.from(value);
    if (value.length < spec.minItems) fail('minItems');
    if (spec.uniqueItems && new Set(elements).size !== value.length) fail('duplicate');
    if (spec.items) elements.forEach((v, i) => inspect(spec.items, v, `${path}[${i}]`, issues));
  }
  if (type === 'object' && spec.properties) {
    for (const key of spec.required ?? []) if (!Object.hasOwn(value, key)) issues.push({path: `${path}.${key}`, code: 'required'});
    for (const [key, val] of Object.entries(value)) {
      if (Object.hasOwn(spec.properties, key)) inspect(spec.properties[key], val, `${path}.${key}`, issues);
      else if (spec.additionalProperties === false) issues.push({path: `${path}.${key}`, code: 'additionalProperty'});
    }
  }
}
export function validateTask(contract) {
  const issues = [];
  inspect(taskSchema, contract, '$', issues);
  if (issues.length) return issues;
  const target = contract.targetSelector;
  const resolved = target.bindingStatus === 'resolved';
  if (resolved ? !target.projectIdentity || !target.resolvedSoftwarePath : target.projectIdentity !== null || target.resolvedSoftwarePath !== null) issues.push({path:'$.targetSelector', code:'binding-inconsistent'});
  if (resolved && target.resolvedSoftwarePath.split(/[\\/]/u).at(-1) !== target.softwareNameHint) issues.push({path:'$.targetSelector', code:'software-hint-mismatch'});
  if (contract.constraints.designProfile === 'three-ton-8-2-8-split-at-6' && (contract.constraints.generatedUserCodeLanguage !== 'LAD' || !contract.constraints.requireCompareInstruction)) issues.push({path:'$.constraints', code:'profile-mismatch'});
  return issues;
}
function assertTask(contract) {
  const issues = validateTask(contract);
  if (issues.length) throw Object.assign(new TypeError('Invalid task contract'), {issues});
}
function assertId(taskId) {
  if (typeof taskId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/u.test(taskId) || /[\s.]/u.test(taskId) || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/iu.test(taskId)) throw new TypeError('Invalid taskId');
}
function changedFields(a,b) {
  return Object.keys(b).filter(k => k !== 'requirementRevision' && canonical(a[k]) !== canonical(b[k])).sort();
}
export class TaskStore {
  constructor(directory) { this.directory = directory; }
  async history(taskId) {
    assertId(taskId);
    const dir = join(this.directory, taskId);
    let names;
    try { names = await readdir(dir); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const revisions = names.filter(n => /^\d{16}\.json$/u.test(n)).sort();
    const rows = [];
    for (const filename of revisions) {
      const row = JSON.parse(await readFile(join(dir, filename), 'utf8'));
      const {recordDigest, ...payload} = row;
      assertTask(row.contract);
      const expected = rows.length + 1;
      if (row.contract.taskId !== taskId || row.contract.requirementRevision !== expected || Number(filename.slice(0,-5)) !== expected || row.contractDigest !== digest(row.contract) || recordDigest !== digest(payload) || row.previousRecordDigest !== (rows.at(-1)?.recordDigest ?? null)) throw new Error(`Corrupt task revision: ${taskId}/${expected}`);
      rows.push(row);
    }
    return rows;
  }
  async latest(taskId) { return (await this.history(taskId)).at(-1) ?? null; }
  async append(contract, { expectedRecordDigest = null, reason } = {}) {
    assertTask(contract); assertId(contract.taskId);
    contract = JSON.parse(canonical(contract));
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 2048) throw new TypeError('Revision reason required (max 2048 characters)');
    const head = await this.latest(contract.taskId);
    if ((head?.recordDigest ?? null) !== expectedRecordDigest || contract.requirementRevision !== (head?.contract.requirementRevision ?? 0) + 1) throw new Error('Task revision conflict');
    const diff = head ? changedFields(head.contract,contract) : Object.keys(contract).sort();
    if (!diff.length) throw new Error('Revision has no requirement change');
    const payload = {contract, reason, changedFields: diff, previousRecordDigest: expectedRecordDigest, contractDigest: digest(contract), recordedAt: new Date().toISOString()};
    const row = {...payload,recordDigest:digest(payload)};
    const dir = join(this.directory, contract.taskId);
    await mkdir(dir,{recursive:true});
    const temp = join(dir, `.pending-${randomUUID()}`);
    const final = join(dir, `${String(contract.requirementRevision).padStart(16,'0')}.json`);
    try {
      const handle = await open(temp,'wx',0o600);
      try { await handle.writeFile(`${JSON.stringify(row,null,2)}\n`,'utf8'); await handle.sync(); } finally { await handle.close(); }
      // Atomic create-only publication; a concurrent writer cannot replace the winning revision.
      try { await link(temp,final); } catch (error) { if (error.code === 'EEXIST') throw new Error('Task revision conflict',{cause:error}); throw error; }
    } finally { await rm(temp,{force:true}); }
    return row;
  }
}

export function checkCandidate(contract, observation) {
  assertTask(contract);
  const issues = [];
  const add = (code, state = 'FAIL') => issues.push({code,state});
  if (!record(observation)) throw new TypeError('Candidate observation must be an object');
  const {targetSelector: target, constraints: c} = contract;
  if (observation.contractDigest !== digest(contract)) add('contract-drift');
  if (target.bindingStatus !== 'resolved') add('target-unresolved','INCONCLUSIVE');
  else if (observation.projectIdentity !== target.projectIdentity || observation.softwarePath !== target.resolvedSoftwarePath) add('wrong-target');
  if (observation.operationScope !== c.operationScope || observation.hostRestart !== false || observation.runtimeTarget !== 'none' && observation.runtimeTarget !== 'simulator') add('out-of-scope');
  if (!Array.isArray(observation.changedSoftwarePaths) || observation.coverage !== 'complete') add('impact-coverage-missing','INCONCLUSIVE');
  if (target.bindingStatus === 'resolved' && Array.isArray(observation.changedSoftwarePaths) && !observation.changedSoftwarePaths.includes(target.resolvedSoftwarePath)) add('target-change-unobserved','INCONCLUSIVE');
  if (Array.isArray(observation.changedSoftwarePaths) && observation.changedSoftwarePaths.some(p => typeof p !== 'string' || p !== target.resolvedSoftwarePath || c.preserveSoftwareNameHints.includes(p.split(/[\\/]/u).at(-1)))) add('unexpected-software-change');
  if (!Array.isArray(observation.affectedUserBlocks) || !observation.affectedUserBlocks.length || observation.affectedUserBlocks.some(b => !record(b) || typeof b.language !== 'string')) add('block-coverage-missing','INCONCLUSIVE');
  if (Array.isArray(observation.affectedUserBlocks) && observation.affectedUserBlocks.some(b => typeof b?.language === 'string' && b.language !== c.generatedUserCodeLanguage)) add('language-drift');
  if (c.requireCompareInstruction && observation.comparePresent !== true) add('compare-missing',observation.comparePresent === false ? 'FAIL' : 'INCONCLUSIVE');
  if (observation.designProfile !== c.designProfile) add('design-profile-drift', observation.designProfile == null ? 'INCONCLUSIVE' : 'FAIL');
  if (c.designProfile === 'three-ton-8-2-8-split-at-6') {
    if (observation.timerPresetsMs === undefined || observation.compareBoundaryMs === undefined) add('design-facts-missing','INCONCLUSIVE');
    else if (canonical(observation.timerPresetsMs) !== '[8000,2000,8000]' || observation.compareBoundaryMs !== 6000) add('three-ton-profile-drift');
  }
  return {state: issues.some(i => i.state === 'FAIL') ? 'FAIL' : issues.length ? 'INCONCLUSIVE' : 'PASS', issues, scope:'submitted-observations-only'};
}
