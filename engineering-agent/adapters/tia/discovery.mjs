import {createHash} from 'node:crypto';
import {encodeRpcRequest, normalizeActionResult, RPC_REQUEST_CONTENT_TYPE, TIA_SCHEMA_VERSION} from './result.mjs';
import {admitDiscoveryTool, makeCatalog} from './capabilities.mjs';
import {captureReply} from './wire-body.mjs';
import {digest} from '../../contracts/task.mjs';

const protocol = '2025-06-18';
const supported = new Set(['2025-06-18','2025-03-26','2024-11-05']);
const MAX_BYTES = 8 * 1024 * 1024;
function loopbackEndpoint(endpoint) {
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || !['127.0.0.1','[::1]'].includes(url.hostname) || url.username || url.password || url.pathname !== '/mcp' || url.search || url.hash) throw new Error('Expected an explicit numeric loopback HTTP /mcp endpoint');
  return url;
}
async function readJson(response) {
  if (!response.headers.get('content-type')?.split(';',1)[0].trim().match(/^application\/json$/iu)) throw new Error('Discovery requires an application/json reply');
  if (!response.body) throw new Error('Discovery JSON body is missing');
  const reader = response.body.getReader();
  try {
    const parts = []; let size = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error('Discovery reply exceeds size limit');
      parts.push(value);
    }
    const bytes = Buffer.concat(parts,size);
    try {return {value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)), sha256:createHash('sha256').update(bytes).digest('hex')};}
    catch {throw new Error('Invalid UTF-8 JSON discovery reply');}
  } finally {try {await reader.cancel();} catch {} reader.releaseLock();}
}

async function openDiscovery({endpoint,apiKey,timeoutMs=15000,signal,fetchImpl=fetch}={}) {
  const url = loopbackEndpoint(endpoint);
  if (typeof apiKey !== 'string' || !apiKey || /[\r\n]/u.test(apiKey)) throw new Error('Bridge API key must be configured');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new Error('Invalid discovery timeout');
  const deadline = AbortSignal.timeout(timeoutMs);
  signal = signal ? AbortSignal.any([signal,deadline]) : deadline;
  let seq = 0, session, negotiated;
  const wire = [];
  async function rpc(method,params,notification=false) {
    signal.throwIfAborted();
    const id = notification ? undefined : ++seq;
    const headers={'Content-Type':RPC_REQUEST_CONTENT_TYPE,Accept:'application/json','X-API-Key':apiKey};
    if (session) headers['Mcp-Session-Id']=session;
    if (negotiated) headers['MCP-Protocol-Version']=negotiated;
    let response;
    try {response=await fetchImpl(url,{method:'POST',headers,redirect:'error',signal,body:encodeRpcRequest({jsonrpc:'2.0',...(notification ? {} : {id}),method,params})});}
    catch {throw new Error(`Discovery transport failed: ${method}`);}
    const wireEntry={method,httpStatus:response.status}; wire.push(wireEntry);
    try {
      if (!response.ok) throw new Error(`Discovery HTTP ${response.status}: ${method}`);
      const sid=response.headers.get('mcp-session-id');
      if (sid && session && sid!==session) throw new Error('Discovery session changed during pagination');
      if (sid) session=sid;
      if (notification) {
        if (response.status!==202 && response.status!==204) throw new Error('Unexpected initialized-notification status');
        return;
      }
      const {value,sha256}=await readJson(response);
      wireEntry.bodySha256=sha256;
      if (value?.jsonrpc!=='2.0' || value.id!==id || Object.hasOwn(value,'method') || Object.hasOwn(value,'result')===Object.hasOwn(value,'error')) throw new Error('No unique matching JSON-RPC discovery reply');
      if (Object.hasOwn(value,'error')) throw new Error(`JSON-RPC discovery error: ${method}`);
      return value.result;
    } finally {if (response.body && !response.body.locked) try {await response.body.cancel();} catch {}}
  }
  const result=await rpc('initialize',{protocolVersion:protocol,capabilities:{},clientInfo:{name:'TIA engineering agent discovery',version:'0.1.0'}});
  if (!supported.has(result?.protocolVersion) || typeof result?.serverInfo?.name!=='string' || typeof result?.serverInfo?.version!=='string') throw new Error('Invalid or unsupported discovery handshake');
  negotiated=result.protocolVersion;
  await rpc('notifications/initialized',{},true);
  const cursors=new Set(), tools=[];
  let cursor;
  do {
    const page=await rpc('tools/list',cursor===undefined ? {} : {cursor});
    if (!Array.isArray(page?.tools)) throw new Error('Missing tools page');
    if (tools.length+page.tools.length>4096) throw new Error('Discovery catalog limit');
    // Retain only the descriptor fields needed to identify and pin an interface.
    for (const tool of page.tools) tools.push({name:tool?.name,inputSchema:tool?.inputSchema});
    cursor=page.nextCursor;
    if (cursor!==undefined && (typeof cursor!=='string' || !cursor || cursors.has(cursor) || cursors.size>=63)) throw new Error('Invalid discovery cursor');
    if (cursor!==undefined) cursors.add(cursor);
  } while (cursor!==undefined);
  const catalog=makeCatalog({route:url.origin+url.pathname,serverVersion:result.serverInfo.version,tools});
  const descriptors=tools.map(tool=>catalog.lookup(tool.name).descriptor).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  const receipt={route:catalog.origin.route,protocolVersion:negotiated,serverInfo:{name:result.serverInfo.name,version:result.serverInfo.version},count:descriptors.length,catalogSha256:digest(descriptors),descriptors,wire,portalBinding:'unknown'};
  return {receipt,catalog, async callPure(toolName) {
    const requestId=++seq;
    const startedAt=new Date().toISOString();
    const normalize = (fields={}) => normalizeActionResult({requestId,toolName,effectKind:'pure',redactValues:[apiKey,session],businessRules:pureRules,
      context:{startedAt,finishedAt:new Date().toISOString()},...fields});
    if(signal.aborted) return {captureCoverage:'not-requested',result:normalize({delivery:'not-sent',transportError:{kind:'cancelled',message:'Cancelled before sending tool request'}})};
    const headers={'Content-Type':RPC_REQUEST_CONTENT_TYPE,Accept:'application/json, text/event-stream','X-API-Key':apiKey,'MCP-Protocol-Version':negotiated};
    if(session) headers['Mcp-Session-Id']=session;
    let response;
    try {response=await fetchImpl(url,{method:'POST',headers,redirect:'error',signal,body:encodeRpcRequest({jsonrpc:'2.0',id:requestId,method:'tools/call',params:{name:toolName,arguments:{}}})});}
    catch {return {captureCoverage:'not-observed',result:normalize({delivery:'unknown',transportError:{kind:signal.aborted?'interrupted':'transport-error',message:'No tool reply received'}})};}
    const contentType=response.headers.get('content-type');
    const sid=response.headers.get('mcp-session-id');
    if(sid && session && sid!==session) {
      void response.body?.cancel().catch(()=>{});
      return {captureCoverage:'not-observed',result:normalize({delivery:'sent',httpStatus:response.status,transportError:{kind:'session-changed',message:'Unexpected MCP session on tool response'}})};
    }
    let capture;
    try {capture=await captureReply(response,{requestId});}
    catch {return {captureCoverage:'incomplete',result:normalize({delivery:'sent',httpStatus:response.status,contentType,transportError:{kind:signal.aborted?'interrupted':'body-read-failed',message:'Tool response capture did not complete'}})};}
    return {captureCoverage:capture.coverage,result:normalize({delivery:'sent',httpStatus:response.status,contentType,body:capture.body})};
  }};
}

const verdict = outcome => ({outcome});
const pureRules=new Map([
  [`${TIA_SCHEMA_VERSION}:Bootstrap`, value =>
    value.meta?.success===false ? verdict('failed') :
    value.meta?.success===true && value.ready===true && Number.isSafeInteger(value.environment?.tiaVersionInUse) &&
    typeof value.portal?.connected==='boolean' && typeof value.serverVersion==='string' ? verdict('succeeded') : verdict('unknown')],
  [`${TIA_SCHEMA_VERSION}:ProbeSimulationCapability`, value =>
    value.meta?.ok===false ? verdict('failed') :
    (value.meta?.ok===true && value.meta.readOnly===true && typeof value.meta.verdict==='string' &&
    Array.isArray(value.meta.classicPlcsimVersions) && value.meta.classicPlcsimVersions.every(Number.isSafeInteger) &&
    typeof value.meta.advancedInstalled==='boolean' && typeof value.meta.advancedUsable==='boolean') ? verdict('succeeded') : verdict('unknown')],
]);
const pin = value => typeof value==='string' && /^[0-9a-f]{64}$/u.test(value);

/** Catalog discovery sends no tools/call. */
export async function discoverHttp(options) {
  return (await openDiscovery(options)).receipt;
}

/** One explicitly permitted diagnostic. Never binds a Portal, retries, or mutates a project. */
export async function probePureHttp({toolName,expectedSchemaDigest,expectedCatalogDigest,expectedServerVersion,...options}={}) {
  if(!pureRules.has(`${TIA_SCHEMA_VERSION}:${toolName}`) || !pin(expectedSchemaDigest) || !pin(expectedCatalogDigest) || typeof expectedServerVersion!=='string'||!expectedServerVersion) throw new Error('Pinned allowlisted diagnostic required');
  const {callPure,catalog,receipt}=await openDiscovery(options);
  if(receipt.catalogSha256!==expectedCatalogDigest || receipt.serverInfo.version!==expectedServerVersion) throw new Error('Bridge discovery pin mismatch; tool not called');
  const admission=admitDiscoveryTool(catalog,toolName,expectedSchemaDigest);
  if(!admission.allowed) throw new Error(`Diagnostic not admitted: ${admission.reason}`);
  const reply=await callPure(toolName);
  return {route:receipt.route,serverInfo:receipt.serverInfo,protocolVersion:receipt.protocolVersion,catalogSha256:receipt.catalogSha256,toolSchemaSha256:expectedSchemaDigest,portalBinding:'unknown',...reply};
}
