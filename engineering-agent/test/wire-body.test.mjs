import assert from 'node:assert/strict';
import {test} from 'node:test';
import {captureReply} from '../adapters/tia/wire-body.mjs';
import {normalizeActionResult} from '../adapters/tia/result.mjs';
const frame = (value, eol='\r\n') => `data: ${JSON.stringify(value)}${eol}${eol}`;
const response=(parts,contentType='text/event-stream',keepOpen=false)=>new Response(new ReadableStream({start(c){for(const bytes of parts)c.enqueue(Buffer.from(bytes)); if(!keepOpen)c.close();}}),{headers:{'content-type':contentType}});
const rpc=(id,result)=>({jsonrpc:'2.0',id,result});

test('split Chinese UTF-8 and CRLF preserve exact event prefix and do not wait for EOF', {timeout:2000}, async()=>{
  const wire=Buffer.from(frame({jsonrpc:'2.0',method:'notifications/progress',params:{text:'中文'}})+frame(rpc('4',{}))+frame(rpc(4,{content:[{type:'text',text:JSON.stringify({meta:{success:true},isConnected:false})}]})));
  const chunks=Array.from(wire, b=>[b]);
  const capture=await captureReply(response(chunks,'text/event-stream; charset=utf-8',true),{requestId:4});
  assert.equal(capture.coverage,'matched-event-prefix');
  assert.ok(wire.equals(capture.body)||wire.subarray(0,wire.length-1).equals(capture.body));
  const result=normalizeActionResult({requestId:4,toolName:'GetState',effectKind:'pure',delivery:'sent',httpStatus:200,contentType:'text/event-stream',body:capture.body});
  assert.equal(result.outcome,'succeeded');
  assert.equal(result.notifications[0].params.text,'中文');
  assert.equal(result.unmatchedResponses[0].id,'4');
});
test('SSE preserves incomplete responses and rejects exceeding the capture budget',async()=>{
  const raw='data: '+JSON.stringify(rpc(2,{content:[]}))+'\n';
  const capture=await captureReply(response([raw]),{requestId:2});
  assert.equal(capture.coverage,'complete-body');
  const result=normalizeActionResult({requestId:2,toolName:'GetState',effectKind:'pure',delivery:'sent',contentType:'text/event-stream',body:capture.body});
  assert.equal(result.outcome,'unknown');
  assert.ok(result.executionDiagnostics.some(row=>row.code==='incomplete-sse-event'));
  await assert.rejects(captureReply(response([raw]),{requestId:2,maxBytes:5}),/byte budget exceeded/);
  await assert.rejects(captureReply(response(['123456'],'application/json'),{requestId:2,maxBytes:5}),/byte budget exceeded/);
});
