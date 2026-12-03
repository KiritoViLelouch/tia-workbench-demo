import { readFileSync } from 'node:fs';
import { parseEvidenceXml, children, child, field, XML_LIMITS } from './tutor-project-graph-xml.mjs';
import { collectSimatic, collectSd } from './tutor-project-graph-simatic.mjs';
import { collectProjection } from './tutor-project-graph-projection.mjs';
import { collectNativeHmi } from './tutor-project-hmi-native.mjs';
import { identifier, symbol, sha } from './tutor-project-graph-primitives.mjs';

export { identifier, symbol, sha };

export const PROJECT_GRAPH_LIMITS = Object.freeze({ files:32, fileBytes:512*1024, totalBytes:2*1024*1024, nodes:360, edges:720, evidence:1800, gaps:160, ...XML_LIMITS });
export const T = Object.freeze({ lad:'LAD 控制逻辑', pid:'PID / 技术对象', hmi:'HMI 画面', hardware:'硬件与网络', data:'数据块 / 变量' });
const idFor = (prefix, ...parts) => `${prefix}_${sha(JSON.stringify(parts)).slice(0,24)}`;
const batchPath = '所选导出集合';
const time = value => {
 if (value === undefined) return new Date().toISOString();
 if (value instanceof Date && Number.isFinite(+value)) return value.toISOString();
 if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) && Number.isFinite(Date.parse(value))) return new Date(value).toISOString();
 throw new TypeError('observedAt must be a Date or an ISO timestamp with offset');
};
export const versionLabel = s => typeof s === 'string' && /^V\d{1,2}(?:\.\d{1,2})?$/.test(s) ? s : null;

function builder(artifacts, observedAt, origin, fingerprint) {
 const cap = PROJECT_GRAPH_LIMITS;
 const nodes = new Map(), edges = new Map(), evidence = new Map(), gaps = new Map(), refs = new Map(), tasks = [];
 const categories = new Map(Object.keys(T).map(id => [id, {nodeIds:new Set(),gapIds:new Set()}]));
 let truncated = false;
 const put = (map, id, item, max) => {
  if (map.has(id)) return map.get(id);
  if (map.size >= max) { truncated = true; return undefined; }
  map.set(id,item); return item;
 };
 const addEvidence = (a, objectPath, resultKey) => {
  const id = idFor('ev',a.artifactId,objectPath,resultKey);
  return put(evidence,id,{id,artifactId:a.artifactId,format:a.format,tool:a.tool,resultKey,objectPath,observedAt,version:a.version,contentHash:a.contentHash},cap.evidence)?.id;
 };
 const C = {
  node(a, mod, kind, label, objectPath, resultKey, extra={}, confidence='OBSERVED') {
   const id=idFor('n',a.artifactId,kind,objectPath,resultKey);
   if (nodes.has(id)) return nodes.get(id);
   if (nodes.size >= cap.nodes) {truncated = true; return undefined;}
   const ev = addEvidence(a,objectPath,resultKey); if (!ev) return undefined;
   const out = put(nodes,id,{id,kind,label,objectPath,confidence,evidenceIds:[ev],...extra},cap.nodes);
   if (out && categories.has(mod)) categories.get(mod).nodeIds.add(id);
   return out;
  },
  edge(from,to,kind,more=[],confidence='OBSERVED',reason) {
   if (!from || !to) return;
   const id=idFor('e',from.id,to.id,kind);
   const evidenceIds=[...new Set([...from.evidenceIds,...to.evidenceIds,...more.filter(Boolean)])];
   return put(edges,id,{id,from:from.id,to:to.id,kind,confidence,evidenceIds,...(reason?{reason}:{})},cap.edges);
  },
  evidence: addEvidence,
  include(mod,...members) { for (const n of members) if (n) categories.get(mod)?.nodeIds.add(n.id); },
  gap(a, mod, kind, reason, objectPath=batchPath, resultKey='artifact', from, to) {
   const id=idFor('gap',a?.artifactId,mod,kind,reason,objectPath,resultKey,from?.id,to?.id);
   if (gaps.has(id)) return;
   // Keep one slot for a graph-wide truncation marker.
   if (gaps.size >= cap.gaps - 1) {truncated=true; return;}
   const ev = a ? addEvidence(a,objectPath,resultKey) : undefined;
   const obj = {id,kind,confidence:'UNKNOWN',reason,objectPath,evidenceIds:ev?[ev]:[],...(from?{from:from.id}:{}),...(to?{to:to.id}:{})};
   gaps.set(id,obj);
   for (const group of mod ? [categories.get(mod)] : categories.values()) group?.gapIds.add(id);
  },
  declare(kind,scope,key,node) {
   if (!node || !key) return;
   const id=JSON.stringify([kind,scope,key]);
   const choices=refs.get(id) ?? new Set(); choices.add(node); refs.set(id,choices);
  },
  get(kind,scope,key) {
   const choices = refs.get(JSON.stringify([kind,scope,key]));
   return !truncated && choices?.size === 1 ? choices.values().next().value : undefined;
  },
  defer(fn) { if (tasks.length < 1600) tasks.push(fn); else truncated = true; },
  finish() {
   for (const fn of tasks) fn();
   if (truncated) {
    const id='gap_graph_limit'; gaps.set(id,{id,kind:'graph_limit',confidence:'UNKNOWN',reason:'达到图容量上限；未显示的结构和连线均待核实。',objectPath:batchPath,evidenceIds:[]});
    for (const group of categories.values()) group.gapIds.add(id);
   }
   const modules = [...categories].map(([id,group]) => {
    const nodeIds = [...group.nodeIds], gapIds = [...group.gapIds];
    return {id,label:T[id],status:!nodeIds.length?'unknown':(gapIds.length||nodeIds.some(x=>nodes.get(x).confidence==='UNKNOWN'))?'partially_confirmed':'confirmed',nodeIds,gapIds};
   });
   return {schemaVersion:1,fingerprint,observedAt,origin,nodes:[...nodes.values()],edges:[...edges.values()],modules,evidence:[...evidence.values()],gaps:[...gaps.values()],limits:{...cap,truncated},artifacts};
  }
 };
 return C;
}

const xmlErrors = Object.freeze({malformed_xml:'XML 结构无效。',xml_entity_not_allowed:'XML 包含未支持的实体。',xml_declaration_not_allowed:'XML 声明区含 DTD 或其他未支持的结构。',xml_pi_not_allowed:'XML 包含未支持的处理指令。',xml_external_reference:'XML 包含外部包含或架构引用。',xml_structure_limit:'XML 比允许的结构范围更大。',xml_attribute_limit:'XML 属性数量超过限制。'});
function inspect(files, options, origin) {
 const observedAt = time(options?.observedAt);
 if (!Array.isArray(files) || files.length > PROJECT_GRAPH_LIMITS.files) throw new RangeError('project export file count exceeds limit or is invalid');
 let total=0;
 const unique = new Map();
 for (const file of files) {
  if (!file || typeof file.name !== 'string' || !file.name.length || file.name.length > 240 || typeof file.text !== 'string') throw new TypeError('project export requires bounded {name,text} strings');
  if (file.text.length > PROJECT_GRAPH_LIMITS.fileBytes) throw new RangeError('project export per-file limit exceeded');
  const size = Buffer.byteLength(file.text,'utf8'); total+=size;
  if (size>PROJECT_GRAPH_LIMITS.fileBytes || total>PROJECT_GRAPH_LIMITS.totalBytes) throw new RangeError('project export byte limit exceeded');
  const ext = /\.(xml|s7dcl|s7res)$/i.exec(file.name)?.[1].toLowerCase() ?? 'unsupported';
  // No caller filenames (potential path/credentials) in graph. Content digests commit only supplied text.
  const contentHash=sha(file.text), artifactId=idFor('a',ext,contentHash);
  if (!unique.has(artifactId)) unique.set(artifactId,{a:{artifactId,contentHash,format:ext,version:null,tool:'file_import'},text:file.text});
 }
 const incoming=[...unique.values()].sort((l,r)=>l.a.artifactId.localeCompare(r.a.artifactId));
 const artifacts=incoming.map(x=>x.a);
 const fingerprint = sha(JSON.stringify([1,origin,artifacts.map(a=>a.artifactId)]));
 const C = builder(artifacts,observedAt,origin,fingerprint);
 if (!files.length) C.gap(null,null,'no_exports','尚未选入导出文件。');
 for (const {a,text} of incoming) {
  if (a.format==='xml') {
   let root;
   try {root=parseEvidenceXml(text);} catch (err) {C.gap(a,null,'xml_not_parsed',xmlErrors[err.message]??'XML 结构尚未核实。'); continue;}
   if (root.name==='Document' && root.ns==='') {
    a.version=versionLabel(child(root,'Engineering')?.a.version);
    a.format='simaticml';
     const handledHmi=collectNativeHmi(C,a,root);
     if(!handledHmi||root.kids.some(n=>n.ns===''&&/^(?:SW\.Blocks\.|SW\.Tags\.PlcTagTable$)/.test(n.name)))collectSimatic(C,a,root);
   } else if (root.name==='TutorProjectEvidence' && root.ns==='' && root.a.schemaVersion==='1') {
    a.version=versionLabel(root.a.tiaVersion); a.format='tutor-evidence-projection'; collectProjection(C,a,root);
   } else C.gap(a,null,'unknown_xml_format','XML 根节点或版本不属于已知导出子集。');
  } else if(a.format==='s7dcl') collectSd(C,a,text);
  else C.gap(a,a.format==='s7res'?'lad':null,'unsupported_artifact',a.format==='s7res'?'Simatic SD 资源文件未解读；不读取标题、注释或本地化文本。':'文件格式未获支持。');
 }
 return C.finish();
}
export function inspectProjectExports(files, options) { return inspect(files,options,'provided_exports'); }
export function demoProjectGraph(options) {
 const filenames=['DemoPlc.xml','DemoEvidence.xml'];
 return inspect(filenames.map(name=>({name,text:readFileSync(new URL(`../fixtures/tutor-project/synthetic/${name}`,import.meta.url),'utf8')})),options,'synthetic_demo');
}
