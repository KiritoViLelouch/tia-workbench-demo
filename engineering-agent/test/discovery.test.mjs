import {test} from 'node:test';
import assert from 'node:assert/strict';
import {discoverHttp, probePureHttp} from '../adapters/tia/discovery.mjs';
const reply=(request,result,{id=request.id,session='fixture-session'}={})=>new Response(JSON.stringify({jsonrpc:'2.0',id,result}),{headers:{'content-type':'application/json; charset=utf-8','mcp-session-id':session}});
const hello={protocolVersion:'2025-06-18',serverInfo:{name:'fixture',version:'2.5.3.0'}};
const options={endpoint:'http://127.0.0.1:8765/mcp',apiKey:'fixture-secret'};
const tool=(name)=>({name,inputSchema:{type:'object',properties:{}}});

test('catalog handshake pins scope, headers, pages and tool schema without calling any tool',async()=>{
  const seen=[];
  const out=await discoverHttp({...options,fetchImpl:async(url,req)=>{
    const request=JSON.parse(req.body.toString('utf8')); seen.push(request.method);
    assert.equal(url.href,options.endpoint);
    assert.equal(req.redirect,'error');
    assert.equal(req.headers['X-API-Key'],options.apiKey);
    assert.equal(req.headers['Content-Type'],'application/json; charset=utf-8');
    if (request.method==='initialize') return reply(request,hello);
    assert.equal(req.headers['Mcp-Session-Id'],'fixture-session');
    if (request.method==='notifications/initialized') {
      assert.equal(Object.hasOwn(request,'id'),false);
      return new Response(null,{status:202});
    }
    assert.equal(request.method,'tools/list');
    return request.params.cursor ? reply(request,{tools:[tool('Z_Unknown')]}) : reply(request,{tools:[tool('Bootstrap')],nextCursor:'page-two'});
  }});
  assert.deepEqual(seen,['initialize','notifications/initialized','tools/list','tools/list']);
  assert.equal(out.count,2);
  assert.equal(out.portalBinding,'unknown');
  assert.match(out.catalogSha256,/^[0-9a-f]{64}$/u);
  assert.ok(!JSON.stringify(out).includes('fixture-secret'));
  assert.ok(!JSON.stringify(out).includes('fixture-session'));
});

test('wrong RPC ID, repeated cursor and invalid origin fail closed',async()=>{
  const never=async()=>{throw new Error('Unexpected outbound request');};
  for(const endpoint of ['https://127.0.0.1:8765/mcp','http://example.org/mcp','http://127.0.0.1:8765/mcp?key=secret','http://127.0.0.1:8765/other']) {
    await assert.rejects(discoverHttp({...options,endpoint,fetchImpl:never}),/numeric loopback/);
  }
  await assert.rejects(discoverHttp({...options,fetchImpl:async(_,req)=>reply(JSON.parse(req.body),hello,{id:'1'})}),/matching JSON-RPC/);
  await assert.rejects(discoverHttp({...options,fetchImpl:async(_,req)=>{
    const rpc=JSON.parse(req.body);
    if (rpc.method==='initialize') return reply(rpc,hello);
    if (rpc.method==='notifications/initialized') return new Response(null,{status:204});
    return reply(rpc,{tools:[],nextCursor:'repeat'});
  }}),/cursor/);
});

const fixtureTools=[tool('Bootstrap'),tool('ProbeSimulationCapability'),tool('GetSoftwareTree')];
const diagnosticFixture=(seen,options={})=>async(_,request)=>{
  const rpc=JSON.parse(request.body);
  seen.push(rpc);
  switch(rpc.method) {
    case 'initialize': return reply(rpc,hello);
    case 'notifications/initialized': return new Response(null,{status:202});
    case 'tools/list': return reply(rpc,{tools:fixtureTools});
    case 'tools/call': {
      if(options.drop) throw new Error('fixture-secret');
      const payload=rpc.params.name==='Bootstrap' ? {ready:true,meta:{success:true},environment:{tiaVersionInUse:20},portal:{connected:false},serverVersion:'2.5.3.0',echo:'fixture-secret fixture-session'} : {meta:{ok:true,readOnly:true,verdict:'classic-only',classicPlcsimVersions:[20],advancedInstalled:false,advancedUsable:false}};
      return reply(rpc,{content:[{type:'text',text:JSON.stringify(payload)}]},{session:options.changedSession?'other-session':'fixture-session'});
    }
    default: throw new Error('Unexpected RPC');
  }
};
const pinFor=(catalog,toolName)=>({toolName,expectedSchemaDigest:catalog.descriptors.find(x=>x.name===toolName).inputSchemaDigest,expectedCatalogDigest:catalog.catalogSha256,expectedServerVersion:catalog.serverInfo.version});
test('live-lane fixture admits only pinned diagnostics and redacts key and session',async()=>{
  const seen=[];
  const cfg={...options,fetchImpl:diagnosticFixture(seen)};
  const catalog=await discoverHttp(cfg);
  seen.length=0;
  const result=await probePureHttp({...cfg,...pinFor(catalog,'Bootstrap')});
  assert.deepEqual(seen.at(-1).params,{name:'Bootstrap',arguments:{}});
  assert.equal(seen.filter(r=>r.method==='tools/call').length,1);
  assert.equal(result.result.outcome,'succeeded');
  assert.equal(result.result.businessPayload.portal.connected,false);
  assert.equal(result.portalBinding,'unknown');
  assert.doesNotMatch(JSON.stringify(result),/fixture-secret|fixture-session/);
  const sim=await probePureHttp({...cfg,...pinFor(catalog,'ProbeSimulationCapability')});
  assert.equal(sim.result.outcome,'succeeded');
  assert.equal(sim.result.businessPayload.meta.verdict,'classic-only');
  seen.length=0;
  await assert.rejects(probePureHttp({...cfg,...pinFor(catalog,'Bootstrap'),expectedCatalogDigest:'a'.repeat(64)}),/pin mismatch/);
  await assert.rejects(probePureHttp({...cfg,...pinFor(catalog,'Bootstrap'),expectedSchemaDigest:'b'.repeat(64)}),/schema-drift/);
  await assert.rejects(probePureHttp({...cfg,...pinFor(catalog,'GetSoftwareTree')}),/allowlisted/);
  assert.ok(seen.every(r=>r.method!=='tools/call'));
});
test('disconnect does not replay; changed MCP session does not accept the reply',async()=>{
  const catalog=await discoverHttp({...options,fetchImpl:diagnosticFixture([])});
  for(const mode of ['drop','changedSession']) {
    const seen=[];
    const receipt=await probePureHttp({...options,...pinFor(catalog,'Bootstrap'),fetchImpl:diagnosticFixture(seen,{[mode]:true})});
    assert.equal(receipt.result.outcome,'unknown');
    assert.equal(receipt.result.effectState,'none');
    assert.equal(seen.filter(r=>r.method==='tools/call').length,1);
    assert.doesNotMatch(JSON.stringify(receipt),/fixture-secret/);
  }
});
