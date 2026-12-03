import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inspectCompileDiagnostics,compareCompileDiagnostics,evaluateCompileGate} from '../project-index/compile-diagnostics.mjs';
const revision='a'.repeat(64);
const ctx={projectIdentity:'fixture-project',softwarePath:'PLC_A',compilerProfile:'fixture-profile',revisionDigest:revision};
const sourceSha256='b'.repeat(64);
const warn=(description='Text alignment differs.',path='PLC_A/Program blocks/Main/Network 1',stamp='old')=>`State=Warning; Description=${description}; Path=${path}; DateTime=${stamp}`;
const make=(messages=[],opts={})=>({state:messages.length?'Warning':'Success',errorCount:0,warningCount:messages.length,messages,meta:{success:true},...opts});
const inspect=(payload,context=ctx,producer='tia-flat-legacy')=>inspectCompileDiagnostics({payload,context,sourceSha256,producer});
const current=payload=>inspect(payload,{...ctx,revisionDigest:'c'.repeat(64)});

test('narrow compile gate distinguishes zero diagnostics, missing revision and contradictory summary',()=>{
  assert.equal(evaluateCompileGate({current:inspect(make())}).state,'PASS');
  for(const r of [inspect(make(),{}),inspect(make([],{state:'Warning'})),inspect(make([],{meta:{success:true,truncated:true}}))]) assert.equal(evaluateCompileGate({current:r}).state,'INCONCLUSIVE');
});
test('structured diagnostics preserve raw rows and flag mismatches in either direction',()=>{
  const row=warn();
  const p={state:'Warning',errorCount:0,warningCount:1,errors:[],warnings:[row],rawMessages:[row],meta:{success:true,warningDetailCount:1,diagnosticsComplete:true}};
  const check=payload=>inspect(payload,ctx,'tia-classified-flat');
  assert.equal(check(p).coverage,'complete-by-reported-counts');
  assert.deepEqual(check(p).rawMessages,[row]);
  assert.ok(check({...p,rawMessages:[]}).issues.includes('classified-detail-not-supported-by-raw'));
  assert.ok(check({...p,rawMessages:[row,warn('Additional warning')]}).issues.includes('raw-detail-not-covered-by-classification'));
  assert.ok(check({...p,meta:{...p.meta,warningDetailCount:2}}).issues.includes('producer-detail-count-mismatch'));
  const rawOnly=check({...p,rawMessages:[row,warn('Access with ambiguous address.')]});
  assert.equal(rawOnly.coverage,'partial');
  assert.deepEqual(rawOnly.rawBlocking,[{index:1,code:'ambiguous-address'}]);
  assert.equal(evaluateCompileGate({current:rawOnly}).state,'FAIL');
});
test('timestamp-insensitive multiset comparison keeps added, removed and repeated rows',()=>{
  const base=inspect(make([warn(),warn('Removed warning')]));
  const candidate=current(make([warn(undefined,undefined,'new'),warn(),warn('Added warning')]));
  const delta=compareCompileDiagnostics(base,candidate);
  assert.equal(delta.state,'compared');
  assert.deepEqual([delta.added.length,delta.removed.length,delta.unchanged.length],[2,1,1]);
  assert.equal(compareCompileDiagnostics(base,inspect(make([warn()]),{...ctx,softwarePath:'PLC_B'})).state,'inconclusive');
  assert.equal(compareCompileDiagnostics(base,current(make([warn(undefined,'Network 1')]))).state,'inconclusive');
});
test('a warning needs prior match and explicit review; type and address issues stay blocking',()=>{
  const baseline=inspect(make([warn()]));
  const retained=current(make([warn(undefined,undefined,'new')]));
  const approval={fingerprint:retained.detail[0].fingerprint,acceptedBy:'fixture owner',rationale:'Documented legacy presentation warning',disposition:'retain'};
  assert.equal(evaluateCompileGate({baseline,current:retained}).state,'FAIL');
  assert.equal(evaluateCompileGate({baseline,current:retained,allowExistingWarnings:[approval]}).state,'PASS');
  const blocked=current(make([warn('Access to "Run" with ambiguous address.')]));
  assert.deepEqual(blocked.detail[0].blocking,['ambiguous-address']);
  assert.equal(evaluateCompileGate({baseline:blocked,current:blocked,allowExistingWarnings:[{...approval,fingerprint:blocked.detail[0].fingerprint}]}).state,'FAIL');
});
test('a counted real error remains a definite failure even with incomplete detail',()=>{
  const r=inspect(make(['State=Error; Path=Main (OB1)','State=Error; Description=Compiling finished (errors: 1; warnings: 2)'],{state:'Error',errorCount:1,warningCount:2,meta:{success:false}}));
  assert.equal(r.coverage,'partial');
  assert.deepEqual(r.leaves,{errors:0,warnings:0});
  assert.equal(evaluateCompileGate({current:r}).state,'FAIL');
});
