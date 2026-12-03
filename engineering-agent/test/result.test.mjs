import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  RPC_REQUEST_CONTENT_TYPE, TIA_SCHEMA_VERSION, IMPORT_READBACK, SAVE_REOPEN_READBACK,
  normalizeActionResult, encodeRpcRequest, applyPostconditionChecks, comparePostcondition, cliExitCode,
} from '../adapters/tia/result.mjs';

const state = { isConnected: false, project: '测试工程', meta: { success: true } };
const success = { meta: { success: true } };
const packet = (result, id = 17) => ({ jsonrpc: '2.0', id, result });
const tool = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
const encode = value => Buffer.from(JSON.stringify(value));
const wire = (value, opts = {}) => normalizeActionResult({
  requestId: 17, toolName: 'GetState', effectKind: 'snapshot-read', delivery: 'sent', httpStatus: 200,
  body: encode(packet(tool(value))), ...opts,
});
const write = (value, opts = {}) => wire(value, { toolName: 'ImportBlock', effectKind: 'project-write', ...opts });
const checkState = (result, expected) => {
  assert.deepEqual([result.outcome, result.effectState, result.operationState, result.retryAdvice, cliExitCode(result)], expected);
};
const block = { exists: true, type: 'FB', path: '文件夹/启动' };

// RG-01: saved wire shape, failure layer, and process exit are independent.
test('RG-01 分层：HTTP 非 2xx 不采用业务成功，写入效果视投递证据而定', () => {
  const read = wire(state, { httpStatus: 503 });
  assert.equal(read.failureLayer, 'http');
  assert.equal(read.httpStatus, 503);
  assert.equal(read.response.result.structuredContent.project, '测试工程');
  assert.match(read.rawResponse.text, /测试工程/);
  checkState(read, ['failed', 'none', 'terminal', 'read-only-retry', 3]);
  const sent = write(success, { httpStatus: 502 });
  assert.equal(sent.failureLayer, 'http');
  checkState(sent, ['unknown', 'unknown', 'reconciling', 'reconcile-first', 4]);
  checkState(write(success, { httpStatus: 401, delivery: 'not-sent' }), ['failed', 'none', 'terminal', 'never-auto-retry', 3]);
});

test('RG-01 分层：JSON-RPC 无效参数、内部错误、MCP isError、工具失败', () => {
  const rpcFailure = code => ({ jsonrpc: '2.0', id: 17, error: { code, message: '中文错误', data: { step: '检查' } } });
  const invalid = write(null, { body: encode(rpcFailure(-32602)) });
  assert.equal(invalid.failureLayer, 'json-rpc');
  assert.deepEqual(invalid.diagnostics[0].details, rpcFailure(-32602).error);
  checkState(invalid, ['failed', 'none', 'terminal', 'never-auto-retry', 2]);
  checkState(write(null, { body: encode(rpcFailure(-32603)) }), ['failed', 'unknown', 'reconciling', 'reconcile-first', 3]);
  const errorBlock = { type: 'text', text: 'MCP 错误：目标缺失' };
  const mcp = wire(null, { body: encode(packet({ isError: true, content: [errorBlock], structuredContent: state })) });
  assert.equal(mcp.failureLayer, 'mcp');
  assert.deepEqual(mcp.content, [errorBlock]);
  assert.equal(cliExitCode(mcp), 3);
  const biz = wire({ message: '工具失败', meta: { success: false } });
  assert.equal(biz.failureLayer, 'business');
  assert.equal(biz.businessPayload.message, '工具失败');
  assert.equal(cliExitCode(biz), 3);
});

test('RG-01 只认按工具和版本登记的业务字段，编译同时核验状态与错误数', () => {
  const compile = (state, errorCount, meta = { success: true }, errors = []) => write({ state, errorCount, meta, errors }, { toolName: 'CompileAndDiagnosePlc' });
  checkState(compile('Warning', 0), ['succeeded', 'applied', 'terminal', 'never-auto-retry', 0]);
  assert.equal(compile('Error', 2, { success: false }, ['编译错']).outcome, 'failed');
  for (const result of [compile('Success', 2), compile('Error', 1), compile('Warning', '0'), compile('Error', 0, { success: false }), compile('Success', 0, { success: true }, ['编译错'])]) {
    checkState(result, ['unknown', 'unknown', 'reconciling', 'reconcile-first', 4]);
  }
  assert.equal(compile('Success', 0, { success: true, diagnosticsComplete: false }).outcome, 'partial');
  assert.equal(wire({ result: { success: true } }).outcome, 'unknown');
  assert.equal(wire({ ...state, ok: false }).outcome, 'unknown');
  assert.equal(wire(state, { schemaVersion: 'other-version' }).outcome, 'unknown');
  assert.equal(wire(success, { toolName: 'GetUnregistered' }).outcome, 'unknown');
  assert.equal(wire(null, { body: encode(packet({ content: [{ type: 'text', text: 'success: true' }] })) }).outcome, 'unknown');
  const rules = new Map([['fixture-v2:ReadFixture', value => ({ outcome: value.count === 0 ? 'succeeded' : 'failed' })]]);
  assert.equal(wire({ count: 0 }, { toolName: 'ReadFixture', schemaVersion: 'fixture-v2', businessRules: rules }).outcome, 'succeeded');
  assert.equal(wire({ count: 0 }, { toolName: 'ReadFixture', businessRules: rules }).schemaVersion, TIA_SCHEMA_VERSION);
  assert.equal(wire({ count: 0 }, { toolName: 'ReadFixture', businessRules: rules }).outcome, 'unknown');
});

test('RG-02 精确 ID：SSE 通知、服务端请求、错类型和多条响应独立处理，所有 content 原序保留', () => {
  const notification = { jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 3 } };
  const serverRequest = { jsonrpc: '2.0', method: 'ping', id: 17 };
  const wrong = [packet(tool(state), '17'), packet(tool(state), 18)];
  const content = [
    { type: 'text', text: '{"isConnected":false,' },
    { type: 'image', data: 'aW1hZ2U=', mimeType: 'image/png' },
    { type: 'text', text: '"meta":{"success":true},"project":"分段"}' },
    { type: 'resource_link', name: '夹具', uri: 'file:///fixture' },
  ];
  const sse = value => `event: message\r\ndata: ${JSON.stringify(value)}\r\n\r\n`;
  const body = [notification, wrong[0], serverRequest, wrong[1], packet({ content })].map(sse).join('');
  const result = wire(null, { body: Buffer.from('\uFEFF: stream-start\r\n' + body), contentType: 'text/event-stream; charset=UTF-8' });
  assert.equal(result.outcome, 'succeeded');
  assert.deepEqual(result.notifications, [notification]);
  assert.deepEqual(result.serverRequests, [serverRequest]);
  assert.deepEqual(result.unmatchedResponses, wrong);
  assert.deepEqual(result.content, content);
  assert.equal(result.businessPayload.project, '分段');
  assert.equal(result.wire.bom, true);
  assert.equal(result.wire.format, 'sse');
});

test('RG-02 错 ID、重复 ID、不安全数字、未终止事件和不完整响应都不算成功', () => {
  const correct = packet(tool(success));
  const fixtures = [
    [encode(packet(tool(success), '17')), 'json', 'missing-response-id'],
    [encode([correct, correct]), 'json', 'duplicate-response-id'],
    [Buffer.from(JSON.stringify(correct).replace('"id":17', '"id":16,"id":17')), 'json', 'malformed-json'],
    [Buffer.from(JSON.stringify(correct).replace('"id":17', '"id":17.000000000000001')), 'json', 'invalid-response'],
    [encode({ ...correct, error: { code: -32603, message: 'conflict' } }), 'json', 'invalid-response'],
    [`data: ${JSON.stringify(correct)}\n`, 'sse', 'incomplete-sse-event'],
    ['{"jsonrpc":', 'json', 'malformed-json'],
    [undefined, 'json', 'missing-response-id'],
  ];
  for (const [body, bodyFormat, code] of fixtures) {
    const actual = write(success, { body, bodyFormat });
    checkState(actual, ['unknown', 'unknown', 'reconciling', 'reconcile-first', 4]);
    assert.ok(actual.diagnostics.some(d => d.code === code), code);
    assert.equal(actual.failureLayer, 'json-rpc');
  }
  const stringReply = wire(state, { requestId: '17', body: encode([correct, packet(tool(state), '17')]) });
  assert.equal(stringReply.outcome, 'succeeded');
  assert.equal(stringReply.response.id, '17');
});

test('RG-02 多行 SSE、NDJSON/stdout 与结构/文本冲突', () => {
  const text = JSON.stringify(packet(tool(state)));
  const multi = wire(null, { bodyFormat: 'sse', body: `data: {\ndata: ${text.slice(1)}\n\n` });
  assert.equal(cliExitCode(multi), 0);
  const ndjson = wire(null, { httpStatus: null, bodyFormat: 'ndjson', body: `\n${JSON.stringify(packet(tool(state), '17'))}\r\n${text}\n` });
  assert.equal(cliExitCode(ndjson), 0);
  assert.equal(ndjson.unmatchedResponses.length, 1);
  assert.equal(wire(null, { httpStatus: null, bodyFormat: 'ndjson', body: `运行成功\n${text}\n` }).outcome, 'unknown');
  const conflict = wire(null, { body: encode(packet({ structuredContent: state, content: [{ type: 'text', text: '{"meta":{"success":false}}' }] })) });
  assert.equal(conflict.diagnostics[0].code, 'conflicting-business-payloads');
  assert.equal(conflict.outcome, 'unknown');
  assert.equal(wire(null, { body: encode(packet({ isError: 'false', content: [], structuredContent: state })) }).failureLayer, 'mcp');
});

test('RG-03 中文 UTF-8 请求和响应；BOM、charset、精确字节来源及错误可追踪', () => {
  const request = { jsonrpc: '2.0', id: '请求一', method: 'tools/call', params: { name: 'GetState', arguments: { path: '项目/启动' } } };
  const bytes = encodeRpcRequest(request);
  assert.equal(RPC_REQUEST_CONTENT_TYPE, 'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), request);
  assert.notDeepEqual(bytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
  assert.throws(() => encodeRpcRequest({ ...request, id: {} }), TypeError);
  for (const bom of ['', '\uFEFF']) {
    const body = Buffer.from(bom + JSON.stringify(packet(tool(state))));
    for (const contentType of [undefined, 'application/json', 'application/json; charset="utf-8"']) {
      const result = wire(null, { body, contentType });
      assert.equal(cliExitCode(result), 0);
      assert.equal(result.businessPayload.project, '测试工程');
      assert.equal(result.wire.bom, bom !== '');
      assert.equal(result.wire.byteLength, body.byteLength);
      assert.equal(result.wire.sha256, createHash('sha256').update(body).digest('hex'));
    }
  }
  assert.equal(wire(null, { body: Buffer.from([0xff, 0xfe]) }).diagnostics[0].code, 'invalid-utf8');
  assert.equal(wire(state, { contentType: 'application/json; charset=gbk' }).diagnostics[0].code, 'unsupported-charset');
  const decoded = wire(null, { body: JSON.stringify(packet(tool(state))) });
  assert.equal(decoded.wire.source, 'decoded-text');
  assert.equal(decoded.wire.sha256, null);
});

test('RG-03 完整长诊断不静默截断；分页 stub 不假装全文或调用成功', () => {
  const value = { state: 'Error', errorCount: 1, errors: ["编译错".repeat(20_000)], meta: { success: false } };
  const full = write(value, { toolName: 'CompileAndDiagnosePlc' });
  assert.equal(full.businessPayload.errors[0], value.errors[0]);
  assert.match(full.rawResponse.text, /编译错/);
  assert.equal(cliExitCode(full), 3);
  const info = { exportId: 'ex_fixture_1', offset: 0, returned: 201, totalLength: 80_000, nextOffset: 201, eof: false };
  const truncated = write({ message: '{"errors":["首段', meta: { ...info, truncated: true } }, { toolName: 'CompileAndDiagnosePlc' });
  assert.deepEqual(truncated.diagnostics[0].details, info);
  assert.equal(truncated.businessPayload.message, '{"errors":["首段');
  checkState(truncated, ['partial', 'unknown', 'reconciling', 'reconcile-first', 4]);
  assert.equal(wire({ items: [], nextCursor: 'p2', meta: { success: true } }, { toolName: 'GetBlocks' }).outcome, 'partial');
  assert.equal(wire({ items: [], meta: { success: true } }, { toolName: 'GetBlocks' }).outcome, 'succeeded');
});

test('RG-04 投递前取消和输入错误；写后断连、响应不明确、客户端/HTTP 编译超时不自动重发', () => {
  const cancelled = write(null, { body: undefined, delivery: 'not-sent', transportError: { kind: 'cancelled' }, httpStatus: null });
  checkState(cancelled, ['cancelled', 'none', 'terminal', 'never-auto-retry', 2]);
  checkState(write(null, { body: undefined, delivery: 'not-sent', inputError: new Error('缺少工程路径') }), ['failed', 'none', 'terminal', 'never-auto-retry', 2]);
  for (const opts of [
    { toolName: 'ImportBlock', transportError: { kind: 'disconnect', message: '连接丢失' } },
    { toolName: 'GenerateBlocksFromExternalSource', transportError: { kind: 'interrupted' } },
    { toolName: 'CompileAndDiagnosePlc', transportError: { kind: 'timeout' } },
    { toolName: 'CompileAndDiagnosePlc', httpStatus: 504 },
    { toolName: 'DownloadToPlc', transportError: { kind: 'cancelled' } },
  ]) {
    checkState(write(null, { body: undefined, ...opts }), ['unknown', 'unknown', 'reconciling', 'reconcile-first', 4]);
  }
  const read = wire(null, { body: undefined, transportError: { kind: 'timeout' } });
  checkState(read, ['unknown', 'none', 'terminal', 'read-only-retry', 4]);
});

test('RG-05 导入成功是执行回执；对象不存在、类型不符、缺查验均不能退出 0', () => {
  const result = write({ meta: { success: true, verified: true } });
  assert.equal(result.execution.outcome, 'succeeded');
  assert.equal(result.postconditionChecks[0].status, 'NOT_RUN');
  assert.equal(cliExitCode(result), 4);
  for (const actual of [{ exists: false }, { ...block, type: 'FC' }]) {
    const compared = applyPostconditionChecks(result, [comparePostcondition(IMPORT_READBACK, block, actual)]);
    assert.equal(compared.effectState, 'applied');
    assert.equal(compared.failureLayer, 'postcondition');
    assert.equal(cliExitCode(compared), 5);
    assert.deepEqual(compared.postconditionChecks[0].expected, block);
    assert.deepEqual(compared.postconditionChecks[0].actual, actual);
  }
  assert.equal(cliExitCode(applyPostconditionChecks(result, [{ id: IMPORT_READBACK, status: 'PASS' }])), 4);
  assert.equal(cliExitCode(applyPostconditionChecks(result, [comparePostcondition(IMPORT_READBACK, block, undefined)])), 4);
  assert.equal(cliExitCode(applyPostconditionChecks(result, [comparePostcondition(IMPORT_READBACK, block, block)])), 0);
  const timeout = write(null, { body: undefined, transportError: { kind: 'timeout' } });
  assert.equal(applyPostconditionChecks(timeout, [comparePostcondition(IMPORT_READBACK, block, block)]).outcome, 'unknown');
});

test('保存需重开读回版本；验收失败为 5，可选 SKIPPED 不阻断', () => {
  const version = { project: '测试工程', revision: 'r17' };
  const base = write(success, { toolName: 'SaveProject', requiredPostconditions: ['independent-check'] });
  assert.equal(cliExitCode(base), 4);
  const pass = comparePostcondition(SAVE_REOPEN_READBACK, version, version);
  const fail = comparePostcondition('independent-check', 2, 3, { layer: 'acceptance' });
  const withChecks = applyPostconditionChecks(base, [pass, fail]);
  assert.equal(withChecks.failureLayer, 'acceptance');
  assert.equal(cliExitCode(withChecks), 5);
  const proved = applyPostconditionChecks(withChecks, [comparePostcondition('independent-check', 2, 2, { layer: 'acceptance' }), { id: 'optional', status: 'SKIPPED', required: false }]);
  assert.equal(cliExitCode(proved), 0);
});

test('凭证脱敏覆盖结构、内嵌 JSON、原始记录、通知、诊断、引用和读回，先比较后脱敏', () => {
  const literal = '蓝色/fixture ?secret';
  const value = { ...state, headers: { 'X-API-Key': 'fixture-key', 'Mcp-Session-Id': 'fixture-session' }, inner: JSON.stringify({ password: 'inset-password', comment: literal }), echo: encodeURIComponent(literal) };
  const notif = { jsonrpc: '2.0', method: 'notifications/message', params: { text: 'Authorization: Bearer notification-token\n正常诊断' } };
  const result = wire(null, {
    body: encode([notif, packet(tool(value))]), rawResponseRef: `https://fixture.invalid/path?token=${encodeURIComponent(literal)}`,
    redactValues: [literal], context: { actionId: 'action-1', taskId: 'task-1', leaseEpoch: 2, targetContextDigest: 'sha-example' },
  });
  assert.equal(result.outcome, 'succeeded');
  assert.equal(result.actionId, 'action-1');
  const rawError = wire(null, { body: 'HTTP error\nCookie: fixture-cookie\n后续诊断', httpStatus: 401 });
  const after = applyPostconditionChecks(result, [comparePostcondition('diff', { password: 'fixture-key' }, { password: 'different-key' })]);
  assert.equal(cliExitCode(after), 5);
  const serialized = JSON.stringify({ after, rawError });
  for (const secret of ['fixture-key', 'fixture-session', 'inset-password', 'notification-token', 'fixture-cookie', 'different-key', literal, encodeURIComponent(literal)]) {
    assert.ok(!serialized.includes(secret), secret);
  }
  assert.match(serialized, /正常诊断/);
  assert.match(serialized, /后续诊断/);
});
