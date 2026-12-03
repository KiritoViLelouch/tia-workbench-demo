import {snapshotDigest, path, text} from './dto.mjs';
import {parseOutputAddress, overlaps} from './address.mjs';
export {parseOutputAddress} from './address.mjs';

function group(rows, key) {
  const index = new Map();
  for (const row of rows) {
    const id = row[key];
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(row);
  }
  return index;
}
function lookup(index, key, {coverage, source}) {
  const candidates = index.get(key) ?? [];
  if (candidates.length === 1) return {status: 'resolved', coverage, source, value: candidates[0]};
  if (candidates.length > 1) return {status: 'ambiguous', coverage, source, candidates: [...candidates]};
  return {status: coverage === 'complete' ? 'not-found' : 'unknown', coverage, source};
}
const missingFacet = source => ({coverage: 'unknown', source, entries: []});


export function buildProjectIndex(snapshot) {
  const sha256 = snapshotDigest(snapshot);
  const snapshotRef = Object.freeze({
    schemaVersion: snapshot.schemaVersion, projectIdentity: snapshot.projectIdentity, sha256,
    revision: snapshot.revision ?? null, baselineManifestSha256: snapshot.baselineManifestSha256 ?? null,
    source: snapshot.source,
  });
  const plcIndex = group(snapshot.plcs, 'softwarePath');
  const plcData = new Map(snapshot.plcs.map(plc => [plc, {
    blockIndex: group(plc.blocks.entries, 'blockPath'),
    tagIndex: group(plc.tags.entries, 'symbolPath'),
  }]));
  const evidence = (result, t) => ({...result, snapshot: snapshotRef,
    ...(t === undefined ? {} : {target: {projectIdentity: t.projectIdentity, softwarePath: t.softwarePath}})});

  function findPlc(target) {
    if (!target || !text(target.projectIdentity) || !path(target.softwarePath)) throw new TypeError('Expected exact {projectIdentity, softwarePath}');
    if (target.projectIdentity !== snapshot.projectIdentity) return {status: 'wrong-project', source: snapshot.source};
    return lookup(plcIndex, target.softwarePath, {coverage: snapshot.softwareCoverage, source: snapshot.source});
  }
  const resolvePlc = target => evidence(findPlc(target), target);
  function findBlock(plc, blockPath) {
    return lookup(plcData.get(plc).blockIndex, blockPath, plc.blocks);
  }
  function resolveBlock(target, blockPath) {
    if (!path(blockPath)) throw new TypeError('Expected exact PLC-relative blockPath');
    const result = findPlc(target);
    return evidence({...resultForBlock(result, blockPath), blockPath}, target);
  }
  function resultForBlock(result, blockPath) {
    return result.status === 'resolved' ? findBlock(result.value, blockPath) : result;
  }
  function readBlockInterface(target, blockPath) {
    const block = resolveBlock(target, blockPath);
    if (block.status !== 'resolved') return block;
    const iface = block.value.interface ?? missingFacet(block.value.source);
    return evidence({status: block.value.interface ? 'resolved' : 'unknown', blockPath, block: block.value,
      coverage: iface.coverage, source: iface.source, members: iface.entries}, target);
  }

  function resolveSymbol(plc, symbolPath) {
    const {tagIndex} = plcData.get(plc);
    const seen = new Set();
    const chain = [];
    let current = symbolPath;
    while (!seen.has(current)) {
      seen.add(current);
      const result = lookup(tagIndex, current, plc.tags);
      if (result.status !== 'resolved') return {...result, symbolPath, unresolvedSymbolPath: current, chain};
      const tag = result.value;
      chain.push(tag);
      const target = tag.binding;
      if (target.kind === 'alias') { current = target.symbolPath; continue; }
      if (target.kind === 'unknown') return {status: 'unknown', reason: target.reason, symbolPath, chain};
      if (target.kind === 'non-output') return {status: 'resolved', kind: 'non-output', symbolPath, chain};
      const interval = parseOutputAddress(target.address);
      if (!interval) return {status: 'unknown', reason: 'unsupported-address', symbolPath, chain};
      return {status: 'resolved', kind: 'output', symbolPath, interval, chain};
    }
    return {status: 'unknown', reason: 'alias-cycle', symbolPath, unresolvedSymbolPath: current, chain};
  }
  function resolveTag(target, symbolPath) {
    if (!text(symbolPath)) throw new TypeError('Expected exact symbolPath');
    const plc = findPlc(target);
    return evidence(plc.status === 'resolved' ? resolveSymbol(plc.value, symbolPath) : {...plc, symbolPath}, target);
  }

  // Walk block identities once; retain every call site, including those that could not be resolved.
  function walk(plcResult, roots) {
    const scope = roots === undefined ? 'declared-entrypoints' : 'selected-roots';
    if (roots !== undefined && (!Array.isArray(roots) || !roots.length || !Array.from(roots).every(path))) {
      throw new TypeError('Expected a nonempty array of exact root block paths');
    }
    const blocks = [], edges = [], gaps = [];
    const base = {scope, blocks, edges, gaps, roots: []};
    if (plcResult.status !== 'resolved') {
      gaps.push({code: 'plc-resolution', resolution: plcResult});
      return {...base, coverage: 'unknown'};
    }
    const plc = plcResult.value;
    const declared = scope === 'declared-entrypoints';
    const rootRows = declared ? plc.entrypoints.entries : roots.map(blockPath => ({blockPath}));
    if (plc.blocks.coverage !== 'complete') gaps.push({code: 'block-inventory', coverage: plc.blocks.coverage, source: plc.blocks.source});
    if (declared && plc.entrypoints.coverage !== 'complete') gaps.push({code: 'entrypoint-inventory', coverage: plc.entrypoints.coverage, source: plc.entrypoints.source});
    const queue = [], seen = new Set();
    function visit(block) {
      if (!seen.has(block.blockPath)) {
        seen.add(block.blockPath);
        queue.push(block);
      }
    }
    for (const root of rootRows) {
      const resolution = findBlock(plc, root.blockPath);
      base.roots.push({root, resolution});
      if (resolution.status === 'resolved') visit(resolution.value);
      else gaps.push({code: 'entrypoint-unresolved', root, resolution});
    }
    for (let i = 0; i < queue.length; i++) {
      const b = queue[i];
      blocks.push(b);
      const calls = b.calls ?? missingFacet(b.source);
      if (calls.coverage !== 'complete') gaps.push({code: 'call-inventory', blockPath: b.blockPath, coverage: calls.coverage, source: calls.source});
      for (const [ordinal, call] of calls.entries.entries()) {
        const resolution = call.kind === 'direct' ? findBlock(plc, call.blockPath) : {status: 'unknown', reason: call.reason};
        const edge = {fromBlockPath: b.blockPath, ordinal, call, resolution};
        edges.push(edge);
        if (resolution.status === 'resolved') visit(resolution.value);
        else gaps.push({code: 'call-unresolved', edge});
      }
    }
    return {...base, coverage: gaps.length ? (blocks.length ? 'partial' : 'unknown') : 'complete'};
  }
  function reachableCalls(target, {rootPaths} = {}) {
    return evidence(walk(findPlc(target), rootPaths), target);
  }

  function destination(plc, d) {
    if (d.kind === 'non-output') return {kind: 'non-output'};
    if (d.kind === 'address') {
      const interval = parseOutputAddress(d.address);
      return interval ? {kind: 'output', interval} : {kind: 'unknown', reason: 'unsupported-address'};
    }
    if (d.kind === 'symbol') {
      const tag = resolveSymbol(plc, d.symbolPath);
      return tag.status === 'resolved' ? {kind: tag.kind, interval: tag.interval, tag}
        : {kind: 'unknown', reason: 'unresolved-symbol', tag};
    }
    const parsed = d.possibleAddresses?.map(parseOutputAddress);
    // A missing, empty, or malformed bound never narrows an unknown effect.
    return {kind: 'unknown', reason: d.reason, possible: parsed?.length && parsed.every(Boolean) ? parsed : null};
  }
  function bits(addresses) {
    if (!Array.isArray(addresses) || !addresses.length) throw new TypeError('Expected a nonempty array of Q bit addresses');
    const seen = new Set();
    return Array.from(addresses, value => {
      const bit = parseOutputAddress(value);
      if (!bit || bit.bitOffset === null) throw new TypeError('Expected a valid Q bit address');
      if (seen.has(bit.startBit)) throw new TypeError(`Duplicate Q bit: ${bit.address}`);
      seen.add(bit.startBit);
      return bit;
    });
  }
  function analyzeOutputWrites(target, addresses, {rootPaths} = {}) {
    const outputBits = bits(addresses);
    const resolvedPlc = findPlc(target);
    const graph = walk(resolvedPlc, rootPaths);
    const globalGaps = [...graph.gaps];
    const writes = [], unknownWrites = [];
    for (const b of graph.blocks) {
      const facet = b.writes ?? missingFacet(b.source);
      if (facet.coverage !== 'complete') globalGaps.push({code: 'write-inventory', blockPath: b.blockPath, coverage: facet.coverage, source: facet.source});
      for (const [ordinal, site] of facet.entries.entries()) {
        const found = destination(resolvedPlc.value, site.destination);
        const row = {blockPath: b.blockPath, ordinal, site, resolution: found};
        if (found.kind === 'unknown') unknownWrites.push(row);
        else if (found.kind === 'output') writes.push(row);
      }
    }
    const outputs = outputBits.map(bit => {
      const writers = writes.filter(w => overlaps(w.resolution.interval, bit));
      const possibleWriters = unknownWrites.filter(w => !w.resolution.possible || w.resolution.possible.some(a => overlaps(a, bit)));
      const coverage = globalGaps.length || possibleWriters.length ? (graph.coverage === 'unknown' ? 'unknown' : 'partial') : 'complete';
      return {bit, coverage, writers, possibleWriters};
    });
    const coverage = graph.coverage === 'unknown' ? 'unknown'
      : outputs.some(o => o.coverage !== 'complete') ? 'partial' : 'complete';
    return evidence({coverage, graph, globalGaps, outputs, writes, unknownWrites}, target);
  }
  // TL-03 v1 implements the controlled single-writer rule. Known extra sites fail even when other coverage is incomplete.
  function checkOutputWriteClosure(target, expectations) {
    if (!Array.isArray(expectations) || !expectations.length || !Array.from(expectations).every(e => e && path(e.blockPath) && text(e.writeId))) {
      throw new TypeError('Expected nonempty [{address, blockPath, writeId}]');
    }
    const analysis = analyzeOutputWrites(target, expectations.map(e => e.address));
    const targetStatus = analysis.graph.gaps.find(g => g.code === 'plc-resolution')?.resolution.status;
    const wrongTarget = targetStatus === 'wrong-project' || targetStatus === 'not-found';
    const outputs = analysis.outputs.map((output, i) => {
      const {blockPath, writeId} = expectations[i];
      const expected = {blockPath, writeId};
      const matches = w => w.blockPath === blockPath && w.site.id === writeId;
      const found = output.writers.some(matches);
      const unexpected = output.writers.filter(w => !matches(w));
      const state = wrongTarget || unexpected.length || (!found && output.coverage === 'complete') ? 'FAIL'
        : output.coverage !== 'complete' ? 'INCONCLUSIVE' : 'PASS';
      return {...output, expected, found, unexpected, state};
    });
    const state = outputs.some(o => o.state === 'FAIL') ? 'FAIL'
      : outputs.some(o => o.state === 'INCONCLUSIVE') ? 'INCONCLUSIVE' : 'PASS';
    return {...analysis, checkId: 'TL-03', state, outputs};
  }

  return Object.freeze({snapshot: snapshotRef, resolvePlc, resolveBlock, readBlockInterface, resolveTag,
    reachableCalls, analyzeOutputWrites, checkOutputWriteClosure});
}
