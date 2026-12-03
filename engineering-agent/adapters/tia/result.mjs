import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

// Offline wire/result adapter. The caller owns I/O, timeouts, readback and receipt persistence.
export const RPC_REQUEST_CONTENT_TYPE = 'application/json; charset=utf-8';
export const TIA_SCHEMA_VERSION = 'tia-mcp-response-v1';
export const IMPORT_READBACK = 'import-readback';
export const SAVE_REOPEN_READBACK = 'save-reopen-readback';

const owns = (obj, key) => Object.hasOwn(obj, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const rpcId = value => typeof value === 'string' || Number.isSafeInteger(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const readEffects = new Set(['pure', 'snapshot-read']);
const writeEffects = new Set(['session-change', 'project-write', 'filesystem-write', 'runtime-write', 'process-lifecycle']);
const preDispatchRpcErrors = new Set([-32700, -32600, -32601, -32602]);
const checkStatuses = new Set(['PASS', 'FAIL', 'INCONCLUSIVE', 'SKIPPED', 'NOT_RUN']);
const secretKey = /^(?:xapikey|apikey|httpapikey|tiamcp(?:httpapi)?key|password|passwd|pwd|authorization|proxyauthorization|cookie|setcookie|mcp(?:sessionid|token)|sessiontoken|accesstoken|refreshtoken|authtoken|token|clientsecret|secret|credentials)$/i;
const secretLabels = /(?:authorization|proxy[-_]?authorization|x[-_]?api[-_]?key|(?:http[-_]?)?api[-_]?key|tia[-_]?mcp[-_]?(?:http[-_]?api[-_]?)?key|mcp[-_]?session[-_]?id|(?:access|refresh|auth|session)[-_]?token|token|password|passwd|pwd|client[-_]?secret|set[-_]?cookie|cookie|credentials|secret)/i.source;
const assignment = new RegExp(`(\\b(?:${secretLabels})\\b["']?[^\\S\\r\\n]*[:=][^\\S\\r\\n]*).*$`, 'gim');
const REDACTED = '[REDACTED]';

export function encodeRpcRequest(envelope) {
  if (!record(envelope) || envelope.jsonrpc !== '2.0' || typeof envelope.method !== 'string' ||
      !envelope.method || (owns(envelope, 'id') && !rpcId(envelope.id))) {
    throw new TypeError('Expected a JSON-RPC 2.0 request or notification with a string or safe integer id');
  }
  return Buffer.from(JSON.stringify(envelope), 'utf8');
}

function redactor(values) {
  const variants = new Set();
  for (const value of Array.isArray(values) ? values : []) {
    if (typeof value !== 'string' || !value) continue;
    variants.add(value);
    variants.add(Buffer.from(value).toString('base64'));
    try {
      const encoded = encodeURIComponent(value);
      variants.add(encoded);
      variants.add(encoded.replace(/%[\dA-F]{2}/g, match => match.toLowerCase()));
      variants.add(new URLSearchParams([['k', value]]).toString().slice(2));
    } catch { /* malformed Unicode still has a literal form */ }
    const escaped = JSON.stringify(value).slice(1, -1);
    variants.add(escaped);
    variants.add(JSON.stringify(escaped).slice(1, -1));
  }
  const literals = [...variants].sort((a, b) => b.length - a.length);
  function prose(text) {
    for (const literal of literals) text = text.replaceAll(literal, REDACTED);
    return text
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`)
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, `$1${REDACTED}@`)
      .replace(assignment, `$1${REDACTED}`);
  }
  function clean(value, seen = new WeakSet(), depth = 0) {
    if (depth > 100) return '[DEPTH OMITTED]';
    if (typeof value === 'string') {
      if (/^[\s\uFEFF]*[{[]/.test(value)) {
        try {
          const parsed = JSON.parse(value.replace(/^\uFEFF/, ''));
          const cleaned = clean(parsed, seen, depth + 1);
          return isDeepStrictEqual(parsed, cleaned) ? value : JSON.stringify(cleaned);
        } catch { /* malformed/partial material uses prose redaction */ }
      }
      return prose(value);
    }
    if (value === null || ['boolean', 'number'].includes(typeof value)) return value;
    if (typeof value !== 'object') return null;
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    const out = Array.isArray(value) ? value.map(item => clean(item, seen, depth + 1)) :
      Object.fromEntries(Object.entries(value).map(([key, entry]) => [prose(key),
        secretKey.test(key.replace(/[^a-z0-9]/gi, '')) ? REDACTED : clean(entry, seen, depth + 1)]));
    seen.delete(value);
    return out;
  }
  return clean;
}

function parseJson(text) {
  const lossy = new WeakSet();
  const value = JSON.parse(text, function (key, item, context) {
    // A rounded JSON number must never match a pending integer id.
    if (key === 'id' && typeof item === 'number' &&
        (!Number.isSafeInteger(item) || (context?.source !== undefined && context.source !== String(item)))) {
      lossy.add(this);
    }
    return item;
  });
  // JSON.parse otherwise silently accepts repeated fields; an overwritten id or verdict is ambiguous.
  const levels = [];
  for (const token of text.matchAll(/("(?:[^"\\]|\\[\s\S])*"|[{}\[\]])\s*(:)?/g)) {
    const symbol = token[1];
    if (symbol === '{') levels.push(new Set());
    else if (symbol === '[') levels.push(null);
    else if (symbol === '}' || symbol === ']') levels.pop();
    else if (token[2]) {
      const key = JSON.parse(symbol);
      const seen = levels.at(-1);
      if (seen.has(key)) throw new SyntaxError('Duplicate JSON object field');
      seen.add(key);
    }
  }
  return { value, lossy };
}

function readCapture(body, contentType, bodyFormat, redact) {
  const bytes = body instanceof Uint8Array ? body : null;
  const header = typeof contentType === 'string' ? contentType : null;
  const declaredCharset = /(?:^|;)\s*charset\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(header ?? '');
  const mediaType = header?.split(';', 1)[0].trim().toLowerCase();
  const wire = {
    format: bodyFormat ?? (mediaType === 'text/event-stream' ? 'sse' :
      ['application/x-ndjson', 'application/ndjson'].includes(mediaType) ? 'ndjson' : 'json'),
    source: typeof body === 'string' ? 'decoded-text' : body instanceof Uint8Array ? 'bytes' : 'absent',
    contentType: contentType ?? null,
    charset: declaredCharset ? (declaredCharset[1] ?? declaredCharset[2]).toLowerCase() : null,
    decoding: typeof body === 'string' ? 'caller-decoded' : 'utf-8-fatal',
    byteLength: body instanceof Uint8Array ? bytes.byteLength : null,
    sha256: body instanceof Uint8Array ? createHash('sha256').update(bytes).digest('hex') : null,
    bom: null,
  };
  const issues = [];
  const messages = [];
  const raw = { text: null, sanitized: true };
  if (wire.source === 'absent') return { wire, raw, messages, issues };
  let text;
  try {
    text = typeof body === 'string' ? body : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    issues.push({ layer: 'transport', code: 'invalid-utf8' });
    return { wire, raw, messages, issues };
  }
  wire.bom = text.startsWith('\uFEFF');
  if (wire.bom) text = text.slice(1);
  if (wire.charset !== null && !['utf-8', 'utf8'].includes(wire.charset)) {
    issues.push({ layer: 'transport', code: 'unsupported-charset', charset: wire.charset });
  }
  const parseFrame = (data, frame) => {
    try {
      const { value, lossy } = parseJson(data);
      if (Array.isArray(value)) {
        if (!value.length) issues.push({ layer: 'json-rpc', code: 'empty-batch', frame });
        value.forEach(message => messages.push({ message, lossy: lossy.has(message), frame }));
      } else {
        messages.push({ message: value, lossy: lossy.has(value), frame });
      }
    } catch {
      issues.push({ layer: 'json-rpc', code: 'malformed-json', frame });
    }
    return redact(data);
  };
  if (wire.format === 'sse') {
    const lines = text.split(/\r\n|\r|\n/);
    const terminated = /[\r\n]$/.test(text);
    if (terminated) lines.pop(); // a line terminator isn't a second (empty) line
    const sanitized = [];
    let data = [], fields = [], frame = 0;
    for (const line of lines) {
      if (line === '') {
        frame++;
        sanitized.push(...fields);
        if (data.length) sanitized.push(...parseFrame(data.join('\n'), frame).split('\n').map(part => `data: ${part}`));
        sanitized.push('');
        data = []; fields = [];
      } else if (line === 'data' || line.startsWith('data:')) {
        data.push(line === 'data' ? '' : line.slice(5).replace(/^ /, ''));
      } else {
        fields.push(redact(line));
      }
    }
    if (data.length) {
      sanitized.push(...fields, ...redact(data.join('\n')).split('\n').map(part => `data: ${part}`));
      issues.push({ layer: 'json-rpc', code: 'incomplete-sse-event', frame: frame + 1 });
    } else {
      sanitized.push(...fields);
    }
    raw.text = sanitized.join('\n') + (terminated ? '\n' : '');
  } else if (wire.format === 'ndjson') {
    raw.text = text.split(/\r\n|\r|\n/).map((line, frame) => line.trim() ? parseFrame(line, frame + 1) : line).join('\n');
  } else if (wire.format === 'json') {
    raw.text = text.trim() ? parseFrame(text, 1) : text;
  } else {
    issues.push({ layer: 'transport', code: 'unsupported-framing' });
    raw.text = redact(text);
  }
  return { wire, raw, messages, issues };
}

function correlate(messages, requestId) {
  const notifications = [], serverRequests = [], unmatchedResponses = [], candidates = [], issues = [];
  for (const { message, frame, lossy } of messages) {
    const fail = code => issues.push({ layer: 'json-rpc', code, frame });
    if (!record(message) || message.jsonrpc !== '2.0') { fail('invalid-envelope'); continue; }
    if (owns(message, 'method')) {
      if (typeof message.method !== 'string' || !message.method || owns(message, 'result') || owns(message, 'error') ||
          (owns(message, 'id') && (!rpcId(message.id) || lossy))) { fail('invalid-server-message'); continue; }
      (owns(message, 'id') ? serverRequests : notifications).push(message);
    } else if (lossy || !owns(message, 'id') || (!rpcId(message.id) && message.id !== null) ||
               owns(message, 'result') === owns(message, 'error') ||
               (owns(message, 'error') && (!record(message.error) || !Number.isSafeInteger(message.error.code) ||
                 typeof message.error.message !== 'string')) || (message.id === null && !owns(message, 'error'))) {
      fail('invalid-response');
    } else if (message.id === requestId) {
      candidates.push(message);
    } else {
      unmatchedResponses.push(message);
    }
  }
  if (candidates.length !== 1) issues.push({ layer: 'json-rpc', code: candidates.length ? 'duplicate-response-id' : 'missing-response-id' });
  return { notifications, serverRequests, unmatchedResponses, response: candidates.length === 1 ? candidates[0] : null, issues };
}

function businessSamples(content, structured) {
  const objects = [];
  const texts = content.filter(item => item?.type === 'text' && typeof item.text === 'string').map(item => item.text);
  const objectFrom = text => {
    try { const { value } = parseJson(text.replace(/^\uFEFF/, '')); return record(value) ? value : null; }
    catch { return null; }
  };
  for (const text of texts) {
    const value = objectFrom(text);
    if (value) objects.push(value);
  }
  if (!objects.length && texts.length > 1) {
    // Joining arbitrary stdout isn't a success criterion; only complete JSON enters schema checks.
    const value = objectFrom(texts.join(''));
    if (value) objects.push(value);
  }
  if (structured !== undefined) {
    return [structured, ...objects.filter(value => record(value.meta) && (owns(value.meta, 'success') || owns(value.meta, 'truncated')))];
  }
  return objects;
}

const succeeded = (extra = {}) => ({ outcome: 'succeeded', ...extra });
const failed = (code, details) => ({ outcome: 'failed', code, details });
const gap = (code, details) => ({ outcome: 'unknown', code, details });
function compileRule(value, success) {
  const { state, errorCount, errors } = value;
  if (!['Success', 'Warning', 'Error'].includes(state) || !count(errorCount) || (owns(value, 'errors') && !Array.isArray(errors))) {
    return gap('compile-schema-gap', { state, errorCount });
  }
  if (success !== (state !== 'Error') || (errorCount > 0) !== (state === 'Error') ||
      (errorCount === 0 && Array.isArray(errors) && errors.length > 0)) {
    return gap('compile-contradiction', { state, errorCount, success });
  }
  if (!success) return failed('compile-errors', { state, errorCount, errors });
  if (owns(value.meta, 'diagnosticsComplete') && typeof value.meta.diagnosticsComplete !== 'boolean') {
    return gap('compile-schema-gap');
  }
  if (value.meta.diagnosticsComplete === false) return { outcome: 'partial', code: 'compile-diagnostics-incomplete' };
  return succeeded();
}

function metaRule(value, success) {
  return success ? succeeded() : failed('tool-reported-failure');
}
const builtins = new Map([
  ['CompileAndDiagnosePlc', compileRule], ['CompileAndDiagnoseHmi', compileRule], ['CompileSoftware', compileRule],
  ['ImportBlock', metaRule], ['ImportFromDocuments', metaRule], ['GenerateBlocksFromExternalSource', metaRule],
  ['SaveProject', metaRule], ['SaveAsProject', metaRule],
  ['GetState', (value, success) => !success ? failed('tool-reported-failure') :
    typeof value.isConnected === 'boolean' ? succeeded() : gap('get-state-schema-gap')],
  ['GetBlocks', (value, success) => {
    if (!success) return failed('tool-reported-failure');
    if (!Array.isArray(value.items)) return gap('enumeration-schema-gap');
    if (value.nextCursor != null || value.meta.nextCursor != null || value.meta.eof === false) {
      return { outcome: 'partial', code: 'enumeration-incomplete', details: { nextCursor: value.nextCursor ?? value.meta.nextCursor } };
    }
    return succeeded(); // one complete GetBlocks response; not proof of an unscoped project inventory
  }],
]);
const requiredByTool = new Map([
  ['ImportBlock', [IMPORT_READBACK]], ['ImportFromDocuments', [IMPORT_READBACK]],
  ['GenerateBlocksFromExternalSource', [IMPORT_READBACK]],
  ['SaveProject', [SAVE_REOPEN_READBACK]], ['SaveAsProject', [SAVE_REOPEN_READBACK]],
]);

function checkBusiness(value, toolName, version, rules) {
  if (!record(value)) return gap('business-payload-missing');
  if (record(value.meta) && value.meta.truncated === true) {
    const { exportId, offset, returned, totalLength, nextOffset, eof } = value.meta;
    return { outcome: 'partial', code: 'truncated-response', details: { exportId, offset, returned, totalLength, nextOffset, eof } };
  }
  const builtin = version === TIA_SCHEMA_VERSION ? builtins.get(toolName) : undefined;
  const custom = rules instanceof Map ? rules.get(`${version}:${toolName}`) : undefined;
  if (!builtin && typeof custom === 'function') {
    try {
      const verdict = custom(structuredClone(value));
      if (record(verdict) && ['succeeded', 'failed', 'partial', 'unknown'].includes(verdict.outcome)) return verdict;
    } catch { /* arbitrary checker exception text is not needed in evidence */ }
    return gap('invalid-business-checker-result');
  }
  if (version !== TIA_SCHEMA_VERSION) return gap('business-schema-unregistered');
  if (!record(value.meta) || typeof value.meta.success !== 'boolean' ||
      (owns(value.meta, 'truncated') && typeof value.meta.truncated !== 'boolean')) return gap('business-schema-gap');
  const { success } = value.meta;
  for (const field of ['success', 'ok']) {
    if (owns(value, field) && value[field] !== success) return gap('business-contradiction', { field });
  }
  if (builtin) return builtin(value, success);
  // meta.success=false is part of the common bridge failure envelope. A positive flag alone is never enough.
  return success ? gap('business-schema-unregistered') : failed('tool-reported-failure');
}

function stateFor(outcome, effectState, delivery, readOnly, canReadRetry = true) {
  const uncertain = effectState === 'unknown' || effectState === 'partial';
  return {
    outcome, effectState,
    operationState: delivery !== 'not-sent' && uncertain ? 'reconciling' : 'terminal',
    retryAdvice: uncertain ? 'reconcile-first' : readOnly && canReadRetry ? 'read-only-retry' : 'never-auto-retry',
  };
}

// `observed` must represent an actual readback/observation, not the mutation request itself.
export function comparePostcondition(id, expected, actual, { observed = true, layer = 'postcondition', required = true } = {}) {
  return { id, layer, required, expected, actual,
    status: !observed || actual === undefined ? 'INCONCLUSIVE' : isDeepStrictEqual(expected, actual) ? 'PASS' : 'FAIL' };
}

function postconditions(result, checks, redact, previous = []) {
  const required = new Set(result.requiredPostconditionIds);
  const all = new Map(previous.map(check => [check.id, check]));
  const seen = new Set();
  for (const item of Array.isArray(checks) ? checks : []) {
    const validId = record(item) && typeof item.id === 'string' && item.id.length > 0;
    const id = validId ? item.id : `invalid-check-${all.size}`;
    let status = validId && checkStatuses.has(item.status) && !seen.has(id) ? item.status : 'INCONCLUSIVE';
    const hasPair = record(item) && owns(item, 'expected') && owns(item, 'actual') &&
      item.expected !== undefined && item.actual !== undefined;
    if (status === 'PASS' && ((required.has(id) && !hasPair) ||
        (hasPair && !isDeepStrictEqual(item.expected, item.actual)))) status = hasPair ? 'FAIL' : 'INCONCLUSIVE';
    if (status === 'PASS' && id === IMPORT_READBACK && (!record(item.expected) || item.expected.exists !== true ||
        typeof item.expected.type !== 'string' || !item.expected.type.trim())) status = 'INCONCLUSIVE';
    if (status === 'PASS' && id === SAVE_REOPEN_READBACK &&
        (!record(item.expected) || typeof item.expected.revision !== 'string' || !item.expected.revision.trim())) status = 'INCONCLUSIVE';
    seen.add(id);
    const layer = item?.layer === 'acceptance' ? 'acceptance' : 'postcondition';
    // Comparing happens before redaction so two distinct secret-bearing values can't become a match.
    const check = redact({ ...item });
    all.set(id, { ...check, id, status, layer, required: required.has(id) || all.get(id)?.required === true || item?.required !== false });
  }
  for (const id of required) if (!all.has(id)) all.set(id, { id, layer: 'postcondition', required: true, status: 'NOT_RUN' });
  const postconditionChecks = [...all.values()];
  const blocked = postconditionChecks.filter(check => check.required && check.status !== 'PASS');
  const execution = result.execution;
  const diagnostics = [...result.executionDiagnostics, ...blocked.map(check => ({
    layer: check.layer, code: check.status === 'FAIL' ? 'check-failed' : 'check-not-proven', checkId: check.id, status: check.status,
  }))];
  if (execution.outcome !== 'succeeded' || !blocked.length) {
    return { ...result, ...execution, diagnostics, postconditionChecks, failureLayer: result.executionFailureLayer };
  }
  const failure = blocked.find(check => check.status === 'FAIL');
  return { ...result, ...execution, outcome: failure ? 'failed' : 'partial',
    retryAdvice: execution.effectState === 'none' ? 'never-auto-retry' : 'reconcile-first',
    failureLayer: failure?.layer ?? blocked[0].layer, diagnostics, postconditionChecks };
}

/** Attach newly observed checks (same id replaces a prior check). Never promotes an unresolved execution. */
export function applyPostconditionChecks(result, checks, { redactValues = [] } = {}) {
  return postconditions(result, checks, redactor(redactValues), result.postconditionChecks);
}

/**
 * body: complete bytes or already decoded text; use bodyFormat='ndjson' for stdio/CLI captures.
 * delivery: 'not-sent' only with proof no tool request reached execution; otherwise 'sent' or 'unknown'.
 * transportError: {kind: 'timeout'|'disconnect'|'cancelled'|'interrupted'|..., message?, code?}.
 * effectKind uses §5.3; an omitted kind is conservative (not read-only).
 * businessRules: optional Map keyed by `${schemaVersion}:${toolName}`; a checker returns {outcome, code?, details?}.
 */
export function normalizeActionResult({ requestId = null, toolName = null, schemaVersion = TIA_SCHEMA_VERSION,
  effectKind, delivery = 'unknown', httpStatus = null, contentType, body, bodyFormat,
  transportError, inputError, postconditionChecks = [], requiredPostconditions = [], context = {},
  redactValues = [], rawResponseRef = null, artifacts = [], businessRules } = {}) {
  const redact = redactor(redactValues);
  const safeToolName = typeof toolName === 'string' ? toolName : null;
  const readOnly = readEffects.has(effectKind);
  const noEffect = delivery === 'not-sent' || readOnly;
  const ambiguous = () => stateFor('unknown', noEffect ? 'none' : 'unknown', delivery, readOnly);
  const terminalFailure = (effectState = noEffect ? 'none' : 'unknown') => stateFor('failed', effectState, delivery, readOnly);
  const { wire, raw, messages, issues } = readCapture(body, contentType, bodyFormat, redact);
  const observed = correlate(messages, requestId);
  const diagnostics = [];
  const note = (layer, code, details) => diagnostics.push({ layer, code, ...(details === undefined ? {} : { details }) });
  let execution, content = [], structuredContent = null, businessPayload = null;
  if (inputError != null) {
    note('input', 'input-rejected', errorData(inputError));
    execution = delivery === 'not-sent' ? stateFor('failed', 'none', delivery, readOnly, false) : ambiguous();
  } else if (transportError != null) {
    const cause = errorData(transportError);
    const kind = transportError.kind ?? (['AbortError', 'TimeoutError'].includes(transportError.name) ?
      transportError.name === 'TimeoutError' ? 'timeout' : 'cancelled' : 'transport-error');
    note('transport', kind, cause);
    execution = delivery === 'not-sent' ? stateFor(['cancelled', 'interrupted'].includes(kind) ? 'cancelled' : 'failed', 'none', delivery, readOnly) : ambiguous();
  } else if (httpStatus !== null && (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599 || httpStatus < 200 || httpStatus >= 300)) {
    note('http', 'http-status', { status: httpStatus });
    execution = !Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599 ||
      (delivery !== 'not-sent' && (!readOnly || [408, 504].includes(httpStatus))) ? ambiguous() : terminalFailure();
  } else if (!rpcId(requestId) || !safeToolName || !['not-sent', 'sent', 'unknown'].includes(delivery) ||
      (effectKind !== undefined && !readOnly && !writeEffects.has(effectKind))) {
    note('input', 'invalid-action-context');
    execution = delivery === 'not-sent' ? stateFor('failed', 'none', delivery, readOnly, false) : ambiguous();
  } else if (delivery === 'not-sent') {
    note('input', 'missing-not-sent-reason');
    execution = stateFor('failed', 'none', delivery, readOnly, false);
  }
  // Even HTTP/transport failures may include complete diagnostics; retain them without treating them as a success reply.
  const protocolLayerActive = !execution;
  diagnostics.push(...issues);
  if (messages.length || protocolLayerActive) diagnostics.push(...observed.issues);
  if (protocolLayerActive && (issues.length || observed.issues.length)) execution = ambiguous();
  const response = observed.response;
  const mcp = response?.result;
  if (Array.isArray(mcp?.content)) content = mcp.content;
  if (mcp?.structuredContent !== undefined) structuredContent = mcp.structuredContent;
  if (!execution && owns(response, 'error')) {
    const error = response.error;
    note('json-rpc', 'rpc-error', error);
    const rejected = preDispatchRpcErrors.has(error.code);
    execution = terminalFailure(rejected ? 'none' : undefined);
  } else if (!execution && record(mcp) && mcp.isError === true) {
    note('mcp', 'mcp-is-error');
    execution = terminalFailure();
  } else if (!execution && (!record(mcp) || !Array.isArray(mcp.content) ||
      (owns(mcp, 'structuredContent') && !record(mcp.structuredContent)) ||
      (owns(mcp, 'isError') && typeof mcp.isError !== 'boolean') ||
      content.some(item => !record(item) || typeof item.type !== 'string' || !item.type ||
        (item.type === 'text' && typeof item.text !== 'string')))) {
    note('mcp', 'invalid-tool-result');
    execution = ambiguous();
  } else if (!execution) {
    const samples = businessSamples(content, mcp.structuredContent);
    businessPayload = samples[0] ?? null;
    const verdict = checkBusiness(businessPayload, safeToolName, schemaVersion, businessRules);
    if (samples.slice(1).some(sample => !isDeepStrictEqual(sample, businessPayload))) {
      note('business', 'conflicting-business-payloads');
      execution = ambiguous();
    } else {
      if (verdict.code) note('business', verdict.code, verdict.details);
      if (verdict.outcome === 'succeeded' && effectKind === undefined) {
        note('input', 'effect-kind-unclassified');
        execution = ambiguous();
      } else if (verdict.outcome === 'succeeded') execution = stateFor('succeeded', readOnly ? 'none' : 'applied', delivery, readOnly);
      else if (verdict.outcome === 'failed') execution = terminalFailure();
      else if (verdict.outcome === 'partial') execution = stateFor('partial', noEffect ? 'none' : 'unknown', delivery, readOnly);
      else execution = ambiguous();
    }
  }
  const result = {
    ...redact({ requestId, toolName: safeToolName, schemaVersion, actionId: context?.actionId ?? null,
      taskId: context?.taskId ?? null, leaseEpoch: context?.leaseEpoch ?? null,
      targetContextDigest: context?.targetContextDigest ?? null, startedAt: context?.startedAt ?? null,
      finishedAt: context?.finishedAt ?? null, artifacts, rawResponseRef, httpStatus, delivery, effectKind: effectKind ?? null,
      wire, content, structuredContent, businessPayload, response, notifications: observed.notifications,
      serverRequests: observed.serverRequests, unmatchedResponses: observed.unmatchedResponses }),
    rawResponse: raw, // wire text already scrubbed per frame; never return original bytes
    execution, executionDiagnostics: redact(diagnostics), executionFailureLayer: diagnostics[0]?.layer ?? null,
    requiredPostconditionIds: [...new Set([...(requiredByTool.get(safeToolName) ?? []),
      ...(Array.isArray(requiredPostconditions) ? requiredPostconditions.filter(id => typeof id === 'string' && id) : [])])],
  };
  return postconditions(result, postconditionChecks, redact);
}

function errorData(error) {
  return (record(error) && (owns(error, 'message') || 'message' in error)) ?
    { message: error.message, ...(error.code === undefined ? {} : { code: error.code }) } : error;
}

export function cliExitCode(result) {
  if (result?.outcome === 'succeeded' && result.operationState === 'terminal' &&
      ['none', 'applied'].includes(result.effectState) &&
      (result.postconditionChecks ?? []).every(check => check.required === false || check.status === 'PASS')) return 0;
  if (result?.outcome === 'failed') {
    if (result.failureLayer === 'postcondition' || result.failureLayer === 'acceptance') return 5;
    if (result.failureLayer === 'input' || (result.failureLayer === 'json-rpc' &&
        result.effectState === 'none' && preDispatchRpcErrors.has(result.response?.error?.code))) return 2;
    return 3;
  }
  return result?.outcome === 'cancelled' && result.effectState === 'none' ? 2 : 4;
}
