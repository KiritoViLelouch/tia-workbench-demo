import assert from 'node:assert/strict';
import {demoProjectGraph} from '../workbench/lib/tutor-project-graph.mjs';

const graph = demoProjectGraph({observedAt: '2026-11-23T00:00:00Z'});
const byId = items => new Map(items.map(item => [item.id, item]));
const nodes = byId(graph.nodes);
const evidence = byId(graph.evidence);
const proof = ids => ids.map(id => {
  const {artifactId, resultKey, objectPath, contentHash} = evidence.get(id);
  return {artifactId, resultKey, objectPath, contentHash};
});
const observed = graph.nodes.find(node => node.kind === 'lad_coil' && node.confidence === 'OBSERVED');
const inferred = graph.edges.find(edge => edge.kind === 'hmi_tag_writes_plc');
const unknown = graph.gaps.find(gap => gap.kind === 'hmi_plc_symbol_missing');
assert.equal(observed.symbol, 'VirtualDemo.LampCommand');
assert.equal(inferred.confidence, 'INFERRED');
assert.match(unknown.objectPath, /UnverifiedTrend/);
assert.equal(unknown.confidence, 'UNKNOWN');

console.log(JSON.stringify({
  dataset: graph.origin,
  fingerprint: graph.fingerprint,
  observed: {kind: observed.kind, symbol: observed.symbol, evidence: proof(observed.evidenceIds)},
  inferred: {
    kind: inferred.kind,
    from: nodes.get(inferred.from).label,
    to: nodes.get(inferred.to).label,
    evidence: proof(inferred.evidenceIds),
  },
  unknown: {kind: unknown.kind, path: unknown.objectPath, evidence: proof(unknown.evidenceIds)},
}, null, 2));
