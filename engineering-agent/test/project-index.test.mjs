import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildProjectIndex, parseOutputAddress} from '../project-index/index.mjs';

const freeze = v => {
  if (v !== null && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); }
  return v;
};
const source = locator => ({artifact: 'frozen-readback-fixture', locator});
const facet = (entries = [], coverage = 'complete', locator = 'inventory') => ({entries, coverage, source: source(locator)});
const direct = blockPath => ({kind: 'direct', blockPath, source: source(`call:${blockPath}`)});
const write = (id, destination) => ({id, destination, source: source(`site:${id}`)});
const address = address => ({kind: 'address', address});
const symbol = symbolPath => ({kind: 'symbol', symbolPath});
const tag = (symbolPath, binding, dataType = 'Bool') => ({symbolPath, binding, dataType, source: source(`tag:${symbolPath}`)});
const block = (blockPath, calls = [], writes = [], extra = {}) => ({blockPath, source: source(blockPath),
  calls: facet(calls, 'complete', `calls:${blockPath}`), writes: facet(writes, 'complete', `writes:${blockPath}`), ...extra});
const target = {projectIdentity: 'snapshot-project', softwarePath: '产线一/站点/G2_PLC_1'};
const other = {...target, softwarePath: '产线二/站点/G2_PLC_1'};
const expectations = [{address: '%Q0.3', blockPath: '灯序/Outputs', writeId: 'red'},
  {address: 'Q0.4', blockPath: '灯序/Outputs', writeId: 'green'},
  {address: 'Q0.5', blockPath: '灯序/Outputs', writeId: 'yellow'}];
function fixture() {
  const plc = (softwarePath, blocks, roots, tags = []) => ({softwarePath, source: source(softwarePath),
    blocks: facet(blocks), entrypoints: facet(roots.map(blockPath => ({blockPath, source: source(`OB:${blockPath}`)}))), tags: facet(tags)});
  return {schemaVersion: '1.0', projectIdentity: target.projectIdentity, revision: 4,
    baselineManifestSha256: 'a'.repeat(64), source: source('snapshot'), softwareCoverage: 'complete', plcs: [
      plc(target.softwarePath, [
        block('周期/Main', [direct('灯序/Outputs')]),
        block('灯序/Outputs', [], [write('red', symbol('红灯别名')), write('green', address('%Q0.4')), write('yellow', address('QX0.5'))], {
          language: 'LAD', kind: 'FB', interface: facet([
            {section: 'Input', name: 'StopRequested', dataType: 'Bool'},
            {section: 'Static', name: 'TonPhase', dataType: 'IEC_TIMER', typePath: 'PLC types/IEC_TIMER', source: source('timer-pin')},
            {section: 'InOut', name: 'DBContainer', dataType: 'PhaseData'},
          ], 'complete', 'interface:Outputs'),
        }),
        block('实验/Outputs', [], [write('other-group', address('QB0'))]),
        block('实验/Main', [], [write('other-main', address('QD0'))]),
      ], ['周期/Main'], [tag('红灯别名', {kind: 'alias', symbolPath: '红灯'}), tag('红灯', address('Q0.3'))]),
      plc(other.softwarePath, [block('周期/Main', [], [write('wrong-plc', address('QW0'))])], ['周期/Main']),
    ]};
}
const index = (change = () => {}) => { const f = fixture(); change(f, f.plcs[0], f.plcs[0].blocks.entries); return buildProjectIndex(freeze(f)); };

test('exact project, PLC and group-qualified paths never fall back to names', () => {
  const i = index();
  assert.equal(i.resolvePlc(target).value.softwarePath, target.softwarePath);
  assert.equal(i.resolvePlc(other).value.softwarePath, other.softwarePath);
  assert.equal(i.resolvePlc({...target, softwarePath: 'G2_PLC_1'}).status, 'not-found');
  assert.equal(i.resolvePlc({...target, softwarePath: '错站/G2_PLC_1'}).status, 'not-found');
  assert.equal(i.resolvePlc({...target, projectIdentity: 'another-project'}).status, 'wrong-project');
  assert.equal(i.resolveBlock(target, 'Main').status, 'not-found');
  assert.equal(i.resolveBlock(target, '周期/main').status, 'not-found');
  assert.equal(i.resolveBlock(target, '周期\\Main').status, 'not-found');
  assert.equal(i.resolveBlock(target, '实验/Outputs').value.blockPath, '实验/Outputs');
  assert.equal(i.resolveBlock(other, '灯序/Outputs').status, 'not-found');
  assert.equal(i.checkOutputWriteClosure(other, expectations).state, 'FAIL');
  assert.equal(i.checkOutputWriteClosure({...target, projectIdentity: 'wrong'}, expectations).state, 'FAIL');
});

test('partial inventory, exact collisions and omission have distinct outcomes', () => {
  const i = index((f,p,b) => { f.softwareCoverage = 'partial'; p.blocks.coverage = 'partial'; b.push({...b[1], source: source('conflicting')}); });
  assert.equal(i.resolvePlc(target).coverage, 'partial');
  assert.equal(i.resolvePlc({...target, softwarePath: '缺页/PLC'}).status, 'unknown');
  assert.equal(i.resolveBlock(target, '缺页/FB').status, 'unknown');
  assert.deepEqual(i.resolveBlock(target, '灯序/Outputs').candidates.map(c => c.source.locator), ['灯序/Outputs', 'conflicting']);
  assert.equal(i.checkOutputWriteClosure(target, expectations).state, 'INCONCLUSIVE');
  const j = index((f,p) => f.plcs.push(p));
  assert.equal(j.resolvePlc(target).status, 'ambiguous');
  assert.equal(j.reachableCalls(target).coverage, 'unknown');
});

test('block interface retains exact sections, type/member evidence and unknown data', () => {
  const i = index();
  const iface = i.readBlockInterface(target, '灯序/Outputs');
  assert.equal(iface.status, 'resolved');
  assert.equal(iface.coverage, 'complete');
  assert.equal(iface.source.locator, 'interface:Outputs');
  assert.deepEqual(iface.members.map(m => [m.section, m.name, m.dataType, m.typePath ?? null]), [
    ['Input', 'StopRequested', 'Bool', null], ['Static', 'TonPhase', 'IEC_TIMER', 'PLC types/IEC_TIMER'],
    ['InOut', 'DBContainer', 'PhaseData', null],
  ]);
  assert.equal(iface.members[1].source.locator, 'timer-pin');
  assert.equal(i.readBlockInterface(target, '周期/Main').status, 'unknown');
  const partial = index((f,p,b) => { b[1].interface = facet([{section: 'Input', name: 'unknown', dataType: null}], 'partial'); });
  assert.equal(partial.readBlockInterface(target, '灯序/Outputs').members[0].dataType, null);
  assert.equal(partial.readBlockInterface(target, '灯序/Outputs').coverage, 'partial');
});

test('call closure keeps every site, graph cycles and unresolved edges without name guesses', () => {
  const i = index((f,p,b) => {
    b[0].calls.entries.push(direct('灯序/Outputs'), direct('Outputs'), {kind: 'indirect', reason: 'computed target', source: source('indirect')});
    b[1].calls = facet([direct('周期/Main')], 'partial', 'protected-network');
  });
  const graph = i.reachableCalls(target);
  assert.deepEqual(graph.blocks.map(b => b.blockPath), ['周期/Main', '灯序/Outputs']);
  assert.deepEqual(graph.edges.map(e => e.resolution.status), ['resolved', 'resolved', 'not-found', 'unknown', 'resolved']);
  assert.deepEqual(graph.gaps.map(g => g.code), ['call-unresolved', 'call-unresolved', 'call-inventory']);
  assert.equal(graph.edges[3].call.source.locator, 'indirect');
  assert.equal(graph.coverage, 'partial');
  assert.deepEqual(i.reachableCalls(target, {rootPaths: ['实验/Main']}).blocks.map(b => b.blockPath), ['实验/Main']);
  assert.equal(i.reachableCalls(target, {rootPaths: ['实验/Main']}).scope, 'selected-roots');
});

test('Q address decoding uses exact bit intervals and rejects unsupported or inexact data', () => {
  assert.deepEqual(parseOutputAddress('%qx001.7'), {address: '%Q1.7', byteOffset: 1, bitOffset: 7, startBit: 15, endBitExclusive: 16});
  assert.deepEqual(['QB0', 'QW0', 'QD0', 'QW1'].map(s => {
    const a = parseOutputAddress(s); return [a.startBit, a.endBitExclusive];
  }), [[0,8], [0,16], [0,32], [8,24]]);
  for (const bad of ['%Q0.8', 'Q-1.0', 'Q+1.0', 'Q0.30', '%I0.3', '%QW0:P', 'QW 0', ' QW0', 'QW0\n', 'QW0.1', 'QW9007199254740993', null]) {
    assert.equal(parseOutputAddress(bad), null, String(bad));
  }
});

test('TL-03 positive: exact Q bits and alias chain, no other group or PLC leakage', () => {
  const i = index();
  const result = i.checkOutputWriteClosure(target, expectations);
  assert.equal(result.checkId, 'TL-03');
  assert.equal(result.state, 'PASS');
  assert.equal(result.coverage, 'complete');
  assert.deepEqual(result.outputs.map(o => o.writers.map(w => w.site.id)), [['red'], ['green'], ['yellow']]);
  const red = result.outputs[0].writers[0];
  assert.deepEqual(red.resolution.tag.chain.map(t => t.symbolPath), ['红灯别名', '红灯']);
  assert.equal(red.resolution.tag.chain.at(-1).source.locator, 'tag:红灯');
  assert.equal(red.site.source.locator, 'site:red');
  assert.equal(result.snapshot.revision, 4);
  assert.equal(result.snapshot.baselineManifestSha256, 'a'.repeat(64));
  assert.match(result.snapshot.sha256, /^[a-f0-9]{64}$/);
});

test('TL-03 catches QB/QW/QD and a symbolic wide overwrite in a second OB', () => {
  const i = index((f,p,b) => {
    b.push(block('周期/Interrupt', [], [write('byte', address('QB0')), write('word', address('QW0')), write('dword', address('QD0')), write('alias-word', symbol('整字')), write('other-byte', address('QB1'))]));
    p.entrypoints.entries.push({blockPath: '周期/Interrupt', source: source('interrupt-ob')});
    p.tags.entries.push(tag('整字', address('QW0'), 'Word'));
  });
  const result = i.checkOutputWriteClosure(target, expectations);
  assert.equal(result.state, 'FAIL');
  for (const row of result.outputs) assert.deepEqual(row.unexpected.map(w => w.site.id), ['byte', 'word', 'dword', 'alias-word']);
  const extra = i.analyzeOutputWrites(target, ['Q1.0', 'Q2.7', 'Q3.7', 'Q4.0']);
  assert.deepEqual(extra.outputs.map(o => o.writers.map(w => w.site.id)), [
    ['word', 'dword', 'alias-word', 'other-byte'], ['dword'], ['dword'], [],
  ]);
});

test('TL-03 distinguishes bounded, unrelated, missing and malformed write effects', () => {
  const i = index((f,p,b) => {
    b[1].writes.entries.push(write('pointer', {kind: 'indirect', reason: 'bounded pointer', possibleAddresses: ['Q0.3', 'QB7']}));
    b[1].writes.entries.push(write('nonoutput', {kind: 'non-output', reason: 'resolved DB-member write'}));
  });
  const r = i.checkOutputWriteClosure(target, expectations);
  assert.deepEqual(r.outputs.map(o => o.state), ['INCONCLUSIVE', 'PASS', 'PASS']);
  assert.equal(r.outputs[0].possibleWriters[0].site.source.locator, 'site:pointer');
  assert.equal(r.outputs[1].possibleWriters.length, 0);
  assert.equal(r.state, 'INCONCLUSIVE');
  for (const possibleAddresses of [undefined, [], ['Q0.8', 'Q1.0']]) {
    const j = index((f,p,b) => b[1].writes.entries.push(write('unbounded', {kind: 'unknown', reason: 'dynamic bulk write', ...(possibleAddresses === undefined ? {} : {possibleAddresses})})));
    assert.ok(j.checkOutputWriteClosure(target, expectations).outputs.every(o => o.state === 'INCONCLUSIVE'));
  }
});

test('coverage gaps propagate and do not hide definite extra writers', () => {
  const i = index((f,p,b) => {
    p.entrypoints.coverage = 'partial';
    delete b[0].writes;
    b[1].writes.entries.push(write('extra-red', address('Q0.3')));
  });
  const r = i.checkOutputWriteClosure(target, expectations);
  assert.deepEqual(r.globalGaps.map(g => g.code), ['entrypoint-inventory', 'write-inventory']);
  assert.deepEqual(r.outputs.map(o => o.state), ['FAIL', 'INCONCLUSIVE', 'INCONCLUSIVE']);
  assert.equal(r.state, 'FAIL');
  const missing = index((f,p,b) => { b[1].writes.entries.pop(); });
  assert.equal(missing.checkOutputWriteClosure(target, expectations).outputs[2].state, 'FAIL');
});

test('tag observations keep case, ambiguous bindings, unknown addresses, and alias cycles explicit', () => {
  const i = index((f,p,b) => {
    p.tags.coverage = 'partial';
    p.tags.entries.push(tag('红灯', address('Q0.4')), tag('自身', {kind: 'alias', symbolPath: '自身'}), tag('外设', address('%Q0.1:P')));
    b[1].writes.entries.push(write('missing', symbol('缺页')));
  });
  const red = i.resolveTag(target, '红灯别名');
  assert.equal(red.status, 'ambiguous');
  assert.equal(red.candidates.length, 2);
  assert.equal(red.unresolvedSymbolPath, '红灯');
  assert.equal(i.resolveTag(target, '自身').reason, 'alias-cycle');
  assert.equal(i.resolveTag(target, '外设').reason, 'unsupported-address');
  assert.equal(i.resolveTag(target, '缺页').status, 'unknown');
  assert.equal(i.resolveTag(other, '红灯').status, 'not-found');
  assert.deepEqual(i.checkOutputWriteClosure(target, expectations).unknownWrites.map(w => w.site.id), ['red', 'missing']);
});

test('DTO admission is deep-frozen, data-only, versioned, and evidence hash is stable', () => {
  assert.throws(() => buildProjectIndex(Object.freeze(fixture())), /deeply frozen/);
  const accessor = Object.defineProperty({schemaVersion: '1.0'}, 'source', {enumerable: true, get() { assert.fail('getter executed'); }});
  assert.throws(() => buildProjectIndex(Object.freeze(accessor)), /data property/);
  assert.throws(() => index((f,p,b) => b[1].writes.entries.push(b[1].writes.entries[0])), /duplicate write id/);
  assert.throws(() => index(f => { f.softwareCoverage = 'guess'; }), /softwareCoverage/);
  assert.throws(() => index((f,p,b) => { b[0].calls.entries[0].BlockName = 'something'; }), /unrecognized DTO field/);
  assert.throws(() => index().analyzeOutputWrites(target, ['Q00.3', '%QX0.3']), /Duplicate Q bit/);
  const dto = fixture();
  assert.equal(buildProjectIndex(freeze(dto)).snapshot.sha256, buildProjectIndex(freeze(Object.fromEntries(Object.entries(dto).reverse()))).snapshot.sha256);
  assert.notEqual(index().snapshot.sha256, index(f => { f.source.locator = 'another export'; }).snapshot.sha256);
});
