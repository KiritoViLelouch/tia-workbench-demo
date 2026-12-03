import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inspectProjectExports, demoProjectGraph, PROJECT_GRAPH_LIMITS as L, sha } from '../lib/tutor-project-graph.mjs';

const at='2026-11-23T10:53:59+08:00', options={observedAt:at};
const fixture=(group,name)=>({name,text:readFileSync(new URL(`../fixtures/tutor-project/${group}/${name}`,import.meta.url),'utf8')});
const demoPlc=()=>fixture('synthetic','DemoPlc.xml'), demoEvidence=()=>fixture('synthetic','DemoEvidence.xml');
const node=(g,kind,label)=>g.nodes.find(n=>n.kind===kind&&(label===undefined||n.label===label));
const edge=(g,kind,from,to)=>g.edges.some(e=>e.kind===kind&&e.from===from?.id&&e.to===to?.id);
const symbol=(g,key)=>g.nodes.find(n=>n.kind==='plc_symbol'&&n.symbol===key);
function integrity(g) {
 const nodeIds=new Set(g.nodes.map(n=>n.id)), evidence=new Set(g.evidence.map(e=>e.id)), gaps=new Set(g.gaps.map(e=>e.id));
 assert.equal(nodeIds.size,g.nodes.length);
 for(const item of [...g.nodes,...g.edges,...g.gaps]) assert.ok(item.evidenceIds.every(id=>evidence.has(id)));
 for(const item of [...g.edges,...g.gaps]) for(const k of ['from','to']) if(item[k])assert.ok(nodeIds.has(item[k]));
 for(const e of g.evidence) {assert.equal(e.observedAt,g.observedAt);assert.match(e.contentHash,/^[0-9a-f]{64}$/);assert.ok(e.tool && e.resultKey && e.objectPath);}
 for(const m of g.modules) {assert.ok(m.nodeIds.every(id=>nodeIds.has(id)));assert.ok(m.gapIds.every(id=>gaps.has(id)));}
}

test('demo graph joins the topology rather than part or wire order; unsupported pieces remain visible',()=>{
 const g=demoProjectGraph(options);
 assert.equal(g.origin,'synthetic_demo'); assert.equal(g.observedAt,'2026-11-23T02:53:59.000Z');
 const no=node(g,'lad_no'), nc=node(g,'lad_nc'), coil=node(g,'lad_coil');
 assert.equal(no.symbol,'VirtualDemo.StartRequest'); assert.equal(nc.symbol,'VirtualDemo.StopRequest'); assert.equal(coil.symbol,'VirtualDemo.LampCommand');
 assert.match(no.objectPath,/\[OB1\] > Network 1 > 元件/);
 assert.ok(no.ordinal>nc.ordinal&&nc.ordinal>coil.ordinal);
 assert.ok(edge(g,'powerrail_to',node(g,'lad_network'),no)); assert.ok(edge(g,'lad_flows_to',no,nc)); assert.ok(edge(g,'lad_flows_to',nc,coil));
 assert.ok(edge(g,'reads_symbol',symbol(g,no.symbol),no)); assert.ok(edge(g,'writes_symbol',coil,symbol(g,coil.symbol)));
 assert.equal(node(g,'lad_ton').confidence,'UNKNOWN'); assert.equal(node(g,'lad_call','VirtualNested').confidence,'UNKNOWN');
 assert.ok(g.gaps.some(x=>x.kind==='call_execution_unknown'&&x.from===node(g,'lad_call','VirtualNested').id));
 assert.equal(g.modules.find(m=>m.id==='lad').status,'partially_confirmed'); integrity(g);
});

test('missing, reversed, duplicate and extra connectors do not establish a complete LAD chain',()=>{
 for(const fn of [
  s=>s.replace(/<Wire UId="25">.*?<\/Wire>/u,''),
  s=>s.replace('<NameCon UId="1" Name="out"/><NameCon UId="2" Name="in"/>','<NameCon UId="1" Name="in"/><NameCon UId="2" Name="out"/>'),
  s=>s.replace('UId="25"','UId="24"'),
  s=>s.replace('<Powerrail/><NameCon UId="1" Name="in"/>','<Powerrail/><NameCon UId="1" Name="in"/><NameCon UId="2" Name="in"/>')
 ]) {
  const f=demoPlc(); f.text=fn(f.text);
  const g=inspectProjectExports([f],options);
  assert.ok(!g.edges.some(e=>e.kind==='lad_flows_to'||e.kind==='powerrail_to'));
  assert.ok(g.gaps.some(x=>x.kind==='lad_chain_unknown')); integrity(g);
 }
});

test('Classic and Unified command and display paths have separate directions and declared operands',()=>{
 const g=demoProjectGraph(options);
 for(const [dialect,cmd,status] of [['Classic','ClassicRun','ClassicLamp'],['Unified','UnifiedRun','UnifiedLamp']]) {
  const c=g.nodes.find(n=>n.kind==='hmi_command'&&n.dialect===dialect), s=g.nodes.find(n=>n.kind==='hmi_display'&&n.dialect===dialect&&n.label==='Visible');
  const ct=node(g,'hmi_tag',cmd),st=node(g,'hmi_tag',status), start=symbol(g,'VirtualDemo.StartRequest'), lamp=symbol(g,'VirtualDemo.LampCommand');
  assert.ok(edge(g,'hmi_command_to_tag',c,ct)&&edge(g,'hmi_tag_writes_plc',ct,start));
  assert.ok(edge(g,'plc_symbol_to_hmi_tag',lamp,st)&&edge(g,'hmi_tag_to_display',st,s));
  assert.ok(!edge(g,'hmi_tag_writes_plc',st,lamp)&&!edge(g,'hmi_tag_to_display',c,ct));
 }
 assert.ok(g.gaps.some(x=>x.kind==='hmi_plc_symbol_missing'&&x.from===node(g,'hmi_tag','UnverifiedTrend').id));
 assert.ok(g.edges.filter(e=>e.kind==='hmi_tag_writes_plc').every(e=>e.confidence==='INFERRED'));
 integrity(g);
});

test('explicit cyclic OB, PID instance, TO and parameter wires form typed edges; no runtime claims',()=>{
 const g=demoProjectGraph(options), call=node(g,'pid_call'), db=node(g,'instance_db'), to=node(g,'technology_object');
 const ob=node(g,'plc_block','VirtualTankSample');
 assert.equal(ob.obType,'CyclicInterrupt'); assert.ok(edge(g,'hosts_pid_call',ob,call));
 assert.ok(edge(g,'uses_instance',call,db)&&edge(g,'instance_of_to',db,to));
 for(const [pin,signal,role] of [['Setpoint','VirtualSP','pid_setpoint'],['Input','VirtualPV','pid_process_value'],['Output','VirtualOutput','pid_output']]) {
  const p=node(g,'pid_pin',pin), s=symbol(g,`VirtualDemo.${signal}`);
  if(pin==='Output') assert.ok(edge(g,role,call,p)&&edge(g,'writes_symbol',p,s));
  else assert.ok(edge(g,'reads_symbol',s,p)&&edge(g,role,p,call));
 }
 assert.ok(g.gaps.some(x=>x.kind==='pid_runtime_unknown')); integrity(g);
});

test('missing PID wire and TO stay unknown, with no name-based HMI or PID reconnection',()=>{
 const f=demoPlc(), h=demoEvidence();
 f.text=f.text.replace(/<Wire UId="13">.*?<\/Wire>/u,'');
 h.text=h.text.replace(/<TechnologyObject[^>]+>/u,'').replace('plcScope="single-export-set"','');
 const g=inspectProjectExports([f,h],options);
 assert.ok(node(g,'hmi_command')); assert.ok(!g.edges.some(e=>['hmi_tag_writes_plc','plc_symbol_to_hmi_tag','pid_process_value','instance_of_to'].includes(e.kind)));
 for(const k of ['pid_process_value_missing','pid_to_missing','hmi_plc_symbol_missing']) assert.ok(g.gaps.some(x=>x.kind===k));
 f.text=f.text.replace('BlockType="SystemFB"','BlockType="FB"');
 const similar=inspectProjectExports([f],options);
 assert.equal(node(similar,'pid_call'),undefined);
 assert.equal(node(similar,'lad_call','PID_Compact').confidence,'UNKNOWN'); integrity(g);
});

test('explicit global references do not pick one of multiple same-version declarations',()=>{
 const f=demoPlc(), dup={...f,name:'different.xml',text:f.text.replace('Number>10','Number>12')};
 const g=inspectProjectExports([f,dup,demoEvidence()],options);
 assert.ok(g.gaps.some(x=>x.kind==='symbol_unresolved'));
 assert.ok(!g.edges.some(e=>['uses_instance','hmi_tag_writes_plc','plc_symbol_to_hmi_tag'].includes(e.kind)));
 integrity(g);
});

test('malformed XML, DTD, named entities and external references produce bounded non-echoed gaps',()=>{
 for(const text of ['<Document><open></Document>','<!DOCTYPE Document><Document/>','<Document>&external;</Document>', '<Document><Include xmlns="http://www.w3.org/2001/XInclude" href="MARKER"/></Document>', '<?xml-stylesheet href="MARKER"?><Document/>', '<Document ext:schemaLocation="MARKER"/>']) {
  const g=inspectProjectExports([{name:'private-path.xml',text}],options);
  assert.equal(g.nodes.length,0); assert.equal(g.gaps[0].kind,'xml_not_parsed');
  assert.doesNotMatch(JSON.stringify(g),/private-path|MARKER|DOCTYPE|schemaLocation/); integrity(g);
 }
});

test('raw XML/script/comments, credentials, addresses and filenames are not projected',()=>{
 const f=demoEvidence(); f.name='C:\\private\\PRIVATE_FILENAME.xml';
 f.text=f.text.replace('</TutorProjectEvidence>','<!--PRIVATE_COMMENT--><Settings password="PRIVATE_CREDENTIAL" endpoint="192.0.2.45"/><Script><![CDATA[PRIVATE_SCRIPT]]></Script></TutorProjectEvidence>');
 const g=inspectProjectExports([f,demoPlc()],options);
 assert.ok(node(g,'hmi_command'));
 assert.doesNotMatch(JSON.stringify(g),/PRIVATE_(?:FILENAME|COMMENT|CREDENTIAL|SCRIPT)|192\.0\.2\.45|<TutorProjectEvidence/);
 integrity(g);
});

test('fingerprint commits bytes, ignores clock/order/names, and distinguishes demo provenance',()=>{
 const files=[demoPlc(),demoEvidence()];
 const a=inspectProjectExports(files,options);
 const b=inspectProjectExports([...files].reverse().map(f=>({...f,name:`renamed_${f.name}`})),{observedAt:'2026-11-24T03:00:00Z'});
 assert.equal(a.fingerprint,b.fingerprint); assert.deepEqual(a.nodes,b.nodes);
 assert.notEqual(a.observedAt,b.observedAt);
 assert.notEqual(a.fingerprint,inspectProjectExports([{...files[0],text:files[0].text+'\n'},files[1]],options).fingerprint);
 assert.notEqual(a.fingerprint,demoProjectGraph(options).fingerprint);
 assert.throws(()=>inspectProjectExports(files,{observedAt:'2026-11-23'}),TypeError);
});

test('byte/file/structure/graph budgets bound output and keep references closed',()=>{
 const f={name:'limit.xml',text:'a'};
 assert.throws(()=>inspectProjectExports(Array(L.files+1).fill(f),options),RangeError);
 assert.throws(()=>inspectProjectExports([{...f,text:'测'.repeat(Math.floor(L.fileBytes/2))}],options),RangeError);
 assert.throws(()=>inspectProjectExports(Array(5).fill({...f,text:'a'.repeat(L.fileBytes)}),options),RangeError);
 const deep=inspectProjectExports([{...f,text:'<x>'.repeat(L.xmlDepth+1)+'</x>'.repeat(L.xmlDepth+1)}],options);
 assert.equal(deep.gaps[0].kind,'xml_not_parsed');
 const many=inspectProjectExports([{...f,text:`<TutorProjectEvidence schemaVersion="1"><Hmi name="H" dialect="Classic">${Array.from({length:L.nodes+30},(_,i)=>`<Tag table="T" name="Tag${i}"/>`).join('')}</Hmi></TutorProjectEvidence>`}],options);
 assert.equal(many.nodes.length,L.nodes); assert.equal(many.limits.truncated,true); assert.ok(many.gaps.some(x=>x.kind==='graph_limit')); integrity(many);
});
