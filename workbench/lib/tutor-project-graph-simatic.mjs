import { children, child, field } from './tutor-project-graph-xml.mjs';
import { identifier, symbol } from './tutor-project-graph-primitives.mjs';

const SW='http://www.siemens.com/automation/Openness/SW/';
const iface = new Set(['v4','v5'].map(x=>`${SW}Interface/${x}`));
const flg = new Set(['v4','v5'].map(x=>`${SW}NetworkSource/FlgNet/${x}`));
const kinds = new Map(['OB','FB','FC','GlobalDB','InstanceDB'].map(x=>[`SW.Blocks.${x}`,x]));
const dataTypes=new Set(['Bool','Byte','Word','DWord','LWord','SInt','Int','DInt','LInt','USInt','UInt','UDInt','ULInt','Real','LReal','Time','LTime','Date','Void']);
const obKinds=new Set(['ProgramCycle','CyclicInterrupt','Startup','TimeOfDay','TimeDelay','HardwareInterrupt']);
const uid=s=>typeof s==='string' && /^\d{1,9}$/.test(s)?s:undefined;
const just=(n,names)=>n.kids.every(x=>names.includes(x.name)&&x.ns===n.ns) && !n.text.trim();
const globalScope=a=>a.version ?? 'unknown-version';
const declaredRef = (C,a,n, ref, how) => ref.scope==='LocalVariable' ? C.get('variable',n.block.id,ref.key) : C.get('variable',globalScope(a),ref.key);
function bindRef(C,a,n,source,ref,how,key,mod='lad') {
 C.defer(()=>{
  const target=declaredRef(C,a,n,ref,how);
  if (!target) {C.gap(a,mod,'symbol_unresolved','未找到唯一的作用域内声明；仅确认导出中的符号引用。',source.objectPath,key,source);return;}
  const cross = ref.scope==='GlobalVariable';
  const out=how==='write';
  if(mod==='pid') C.include('pid',target);
  C.edge(out?source:target,out?target:source,out?'writes_symbol':'reads_symbol',[C.evidence(a,source.objectPath,key)],cross?'INFERRED':'OBSERVED',cross?'按同版本导出集合内唯一显式全局符号匹配，未核验工程或控制器身份。':undefined);
 });
}
function declarations(C,a,b,root,sections,scope,prefix,container=b) {
 const add = (parent,partPath,keyBase,prior='',depth=0) => {
  if(depth>6) {C.gap(a,'data','interface_depth','嵌套声明超过支持层级。',partPath,keyBase,container);return;}
  for(const [i,m] of children(parent,'Member').entries()) {
   const name=identifier(m.a.Name), full=name&&symbol(prior?`${prior}.${name}`:name);
   if(!full) {C.gap(a,'data','declaration_not_projected','声明名称或层级超出当前支持范围。',partPath,`${keyBase}/Member[${i+1}]`,container);continue;}
   const key=`${keyBase}/Member[${i+1}]`, path=`${partPath} > ${name}`;
   const v=C.node(a,'data','plc_symbol',name,path,key,{symbol:prefix?`${prefix}.${full}`:full,...(dataTypes.has(m.a.Datatype)?{dataType:m.a.Datatype}:{})});
   C.edge(container,v,'declares'); C.declare('variable',scope,prefix?`${prefix}.${full}`:full,v);
   add(m,path,key,full,depth+1);
  }
 };
 for(const [i,section] of children(sections,'Section').entries()) {
  const name=identifier(section.a.Name); if(!name) continue;
  add(section,`${b.objectPath} > ${name}`,`${root}/Interface/Section[${i+1}]`);
 }
}

function readAccess(x) {
 if (!['LocalVariable','GlobalVariable'].includes(x.a.Scope) || !just(x,['Symbol'])) return undefined;
 const s=child(x,'Symbol'); if(!s || !just(s,['Component']) || s.kids.some(c=>c.kids.length||c.text.trim())) return undefined;
 const parts=children(s,'Component').map(c=>identifier(c.a.Name));
 const key=parts.length && parts.every(Boolean)?symbol(parts.join('.')):undefined;
 return key?{key,scope:x.a.Scope}:undefined;
}
function pinShape(x) { return x.kids.length===0 && !x.text.trim(); }
const onlyAttributes = (x,names) => Object.keys(x.a).every(k=>names.includes(k));
const connectorAttrs={Powerrail:[],NameCon:['UId','Name'],IdentCon:['UId']};
function wireEnds(w, namespace) {
 if(w.text.trim()||!onlyAttributes(w,['UId'])||!w.kids.length||w.kids.some(x=>x.ns!==namespace||!pinShape(x)||!Object.hasOwn(connectorAttrs,x.name)||!onlyAttributes(x,connectorAttrs[x.name]))) return undefined;
 return w.kids.map(x=>x.name==='Powerrail'?{type:'rail'}:(x.name==='NameCon'||x.name==='IdentCon')&&uid(x.a.UId)?{type:x.name==='NameCon'?'name':'ident',id:x.a.UId,pin:x.a.Name}:{type:'other'});
}
function normalizedWire(entries,accesses,parts) {
 if(entries?.length!==2) return undefined;
 const access=entries.find(e=>e.type==='ident'&&accesses.has(e.id));
 const conn=entries.find(e=>e.type==='name'&&parts.has(e.id));
 if(access&&conn&&identifier(conn.pin)) return {kind:'operand',con:conn,access};
 const out=entries.find(e=>e.type==='rail'||(e.type==='name'&&e.pin==='out'&&parts.has(e.id)));
 const input=entries.find(e=>e.type==='name'&&e.pin==='in'&&parts.has(e.id));
 if(out&&input) return {kind:'flow',from:out.type==='rail'?'rail':out.id,to:input.id};
 return undefined;
}
const pidPins=new Map([['Setpoint','pid_setpoint'],['Input','pid_process_value'],['Input_PER','pid_process_value'],['Output','pid_output'],['Output_PER','pid_output'],['Output_PWM','pid_output']]);
function projectCall(C,a,n,item,pins,accesses,blockType,ordinal) {
 const x=item.xml; const info=child(x,'CallInfo'), name=identifier(info?.a.Name), instance=child(info,'Instance');
 const standardPid=info?.a.Name==='PID_Compact' && info.a.BlockType==='SystemFB';
 const key=`${n.key}/Parts/Call[${ordinal}]`, path=`${n.node.objectPath} > 调用 #${ordinal}${name?` (${name})`:''}`;
 const call=C.node(a,standardPid?'pid':'lad',standardPid?'pid_call':'lad_call',name??'块调用',path,key,{},standardPid?'OBSERVED':'UNKNOWN');
 C.edge(n.node,call,'contains');
 if (!call) return;
 if(!standardPid) { C.gap(a,'lad','call_execution_unknown','观察到块调用；参数、嵌套流程和运行语义待核实。',path,key,call);return; }
 C.include('pid',n.block,n.node);
 C.edge(n.block,call,'hosts_pid_call');
 if(blockType!=='CyclicInterrupt') C.gap(a,'pid','pid_cyclic_ob_unknown','未观察到此调用位于显式声明的循环中断 OB。',path,key,call);
 const globalKey=instance?.a.Scope==='GlobalVariable' && just(instance,['Component']) && instance.kids.length===1 && identifier(instance.kids[0].a.Name);
 C.defer(()=>{
  const inst=globalKey&&C.get('instance_db',globalScope(a),globalKey);
  if(!inst) {C.gap(a,'pid','pid_instance_missing','调用的实例 DB 声明缺失或不唯一。',path,`${key}/Instance`,call);return;}
  C.include('pid',inst);
  C.edge(call,inst,'uses_instance',[C.evidence(a,path,`${key}/Instance`)],'INFERRED','按显式实例符号匹配唯一的实例 DB；控制器身份待独立核实。');
  const to=C.get('pid_to_instance',globalScope(a),globalKey);
  if(to) C.edge(inst,to,'instance_of_to',[],'INFERRED','实例 DB 名与技术对象的显式实例引用一致。');
  else C.gap(a,'pid','pid_to_missing','技术对象与实例 DB 的显式关联缺失或不唯一。',path,`${key}/Instance`,inst);
 });
 const seen=new Set(), declared=children(info,'Parameter');
 for(const [pin,role] of pidPins) {
  const matches=declared.filter(p=>p.a.Name===pin), wires=pins?.get(pin), isOutput=role==='pid_output';
  if(matches.length!==1 || matches[0].a.Section!==(isOutput?'Output':'Input') || wires?.length!==1) continue;
  const wr=wires[0]; const ref=readAccess(accesses.get(wr.access.id)); if(!ref) continue;
  seen.add(role);
  const pkey=`${key}/Parameter/${pin}`, ppath=`${path} > ${pin}`;
  const p=C.node(a,'pid','pid_pin',pin,ppath,pkey,{role,symbol:ref.key});
  C.edge(isOutput?call:p,isOutput?p:call,role,[C.evidence(a,path,`${n.key}/Wires/Wire[${wr.index}]`)]);
  if(p) bindRef(C,a,n,p,ref,isOutput?'write':'read',`${n.key}/Wires/Wire[${wr.index}]`,'pid');
 }
 for(const [role,label] of [['pid_setpoint','SP / Setpoint'],['pid_process_value','PV / Input 或 Input_PER'],['pid_output','Output']]) if(!seen.has(role)) C.gap(a,'pid',`${role}_missing`,`${label} 的参数和接线缺失、歧义或未支持。`,path,key,call);
 C.gap(a,'pid','pid_runtime_unknown','导出不证明使能、输出是否生效、模式、量程、周期或调参结果。',path,key,call);
}

function ladder(C,a,n,network,blockType) {
 const partsGroup=child(network,'Parts'), wiresGroup=child(network,'Wires');
 if(!partsGroup||!wiresGroup) {C.gap(a,'lad','lad_missing_topology','缺少唯一 Parts / Wires 结构。',n.node.objectPath,n.key,n.node);return;}
 const accesses=new Map(), parts=new Map(), allUids=new Set();
 let valid = just(network,['Parts','Wires']) && just(partsGroup,['Part','Call','Access']) && just(wiresGroup,['Wire']);
 for(const [i,x] of partsGroup.kids.entries()) {
  if(x.ns!==network.ns) continue;
  const id=uid(x.a.UId);
  if(!id||allUids.has(id)) {valid=false;continue;}
  allUids.add(id);
  if(x.name==='Access') {accesses.set(id,x);continue;}
  if(x.name!=='Part'&&x.name!=='Call') continue;
  const op=x.a.Name; const negated=children(x,'Negated');
  const simple=onlyAttributes(x,['Name','UId']);
  const form=x.name==='Call'?'call':op==='Contact'&&simple&&just(x,['Negated'])&&negated.length<=1&&negated.every(k=>k.a.Name==='operand'&&onlyAttributes(k,['Name'])&&pinShape(k))?(negated.length?'nc':'no'):op==='Coil'&&simple&&just(x,[])?'coil':op==='TON'?'ton':'unsupported';
  parts.set(id,{id,form,xml:x,ordinal:i+1});
 }
 const byPin=new Map(), flows=[], normalized=[];
 for(const [i,w] of children(wiresGroup,'Wire').entries()) {
  const id=uid(w.a.UId);
  if(!id||allUids.has(id)) valid=false;
  if(id) allUids.add(id);
  const wr=normalizedWire(wireEnds(w,network.ns),accesses,parts);
  if(!wr) continue;
  wr.index=i+1; normalized.push(wr);
  if(wr.kind==='flow') flows.push(wr);
  else {const pins=byPin.get(wr.con.id)??new Map();const list=pins.get(wr.con.pin)??[];list.push(wr);pins.set(wr.con.pin,list);byPin.set(wr.con.id,pins);}
 }
 const completeWireCoverage=normalized.length===wiresGroup.kids.length;
 // Unrecognized wires can also address a pin: suppress all claimed operand links except on fully classified wire sets.
 const bindingsAreUnambiguous=valid&&completeWireCoverage;
 for (const p of parts.values()) {
  const pins=bindingsAreUnambiguous?byPin.get(p.id):undefined;
  if(p.form==='call') {projectCall(C,a,n,p,pins,accesses,blockType,p.ordinal);continue;}
  const partPath=`${n.node.objectPath} > 元件 #${p.ordinal}`;
  const pkey=`${n.key}/Parts/Part[${p.ordinal}]`;
  const possible = pins?.get('operand');
  const operand=possible?.length===1?readAccess(accesses.get(possible[0].access.id)):undefined;
  p.ref=operand;
  const known=['no','nc','coil'].includes(p.form);
  const title={no:'NO 常开触点',nc:'NC 常闭触点',coil:'赋值线圈',ton:'TON 延时定时器',unsupported:'未支持 LAD 元件'}[p.form];
  p.node=C.node(a,'lad',`lad_${p.form}`,operand?`${title} · ${operand.key}`:title,partPath,pkey,{...(operand?{symbol:operand.key}:{}),ordinal:p.ordinal},known?'OBSERVED':'UNKNOWN');
  C.edge(n.node,p.node,'contains');
  if(!p.node) continue;
  if(known&&operand) bindRef(C,a,n,p.node,operand,p.form==='coil'?'write':'read',`${n.key}/Wires/Wire[${possible[0].index}]`);
  else C.gap(a,'lad',known?'lad_operand_unknown':'lad_part_unsupported',known?'触点/线圈的唯一操作数待核实。':'观察到元件；其驱动条件及运行语义待核实。',partPath,pkey,p.node);
 }
 const next=new Map(), prev=new Set();
 let linear=bindingsAreUnambiguous && parts.size>=1 && flows.length===parts.size && [...parts.values()].every(p=>p.ref&&['no','nc','coil'].includes(p.form)) && normalized.filter(w=>w.kind==='operand').length===parts.size;
 for(const f of flows) {if(next.has(f.from)||prev.has(f.to)) linear=false;next.set(f.from,f);prev.add(f.to);}
 const ordered=[]; let x='rail';const visited=new Set();
 while(linear&&next.has(x)) {const f=next.get(x);if(visited.has(f.to)) {linear=false;break;}visited.add(f.to);ordered.push(f);x=f.to;}
 linear=linear&&ordered.length===parts.size&&parts.get(x)?.form==='coil'&&ordered.slice(0,-1).every(f=>parts.get(f.to)?.form!=='coil');
 if(!linear) {C.gap(a,'lad','lad_chain_unknown','未确认一条完整的线性电源轨 → 触点 → 单一赋值线圈链；分支、调用、缺线及额外结构不按顺序猜测。',n.node.objectPath,n.key,n.node);return;}
 for(const f of ordered) {
  const to=parts.get(f.to).node, from=f.from==='rail'?n.node:parts.get(f.from).node;
  C.edge(from,to,f.from==='rail'?'powerrail_to':'lad_flows_to',[C.evidence(a,n.node.objectPath,`${n.key}/Wires/Wire[${f.index}]`)]);
 }
}
function processBlock(C,a,x,blockIndex) {
 const at=child(x,'AttributeList'), name=identifier(field(at,'Name')), nsName=field(at,'Namespace'), ns=nsName?symbol(nsName):undefined;
 const key=`Document/${x.name}[${blockIndex}]`;
 if(!name||(nsName&&!ns)) {C.gap(a,'data','block_name_unresolved','块标识未能规范化。',undefined,key);return;}
 const kind=kinds.get(x.name), type=field(at,'SecondaryType'), number=uid(field(at,'Number')), lang=field(at,'ProgrammingLanguage');
 const isData=kind.endsWith('DB'), parent=isData?'数据块':'Program blocks', area=isData?'data':lang==='LAD'?'lad':'data';
 const full=ns?`${ns}.${name}`:name, path=`PLC 导出 > ${parent} > ${full}${number?` [${isData?'DB':kind}${number}]`:''}`;
 const b=C.node(a,area,isData?(kind==='InstanceDB'?'instance_db':'global_db'):'plc_block',name,path,key,{blockType:kind,...(number?{number:Number(number)}:{}),...(['LAD','SCL','FBD','STL','DB'].includes(lang)?{language:lang}:{}),...(obKinds.has(type)&&kind==='OB'?{obType:type}:{})});
 if(!b) return;
 if(kind==='InstanceDB') C.declare('instance_db',globalScope(a),full,b);
 const it=child(at,'Interface'), possible=it?.kids.filter(x=>x.name==='Sections'&&iface.has(x.ns))??[];
 if(possible.length===1) declarations(C,a,b,key,possible[0],isData?globalScope(a):b.id,isData?full:undefined);
 else if(kind!=='InstanceDB') C.gap(a,'data','interface_unknown','未观察到支持的唯一 Interface Sections。',path,key,b);
 for(const [i,u] of children(child(x,'ObjectList'),'SW.Blocks.CompileUnit').entries()) {
  const ua=child(u,'AttributeList'), unitLang=field(ua,'ProgrammingLanguage')??lang;
  if(unitLang!=='LAD') continue;
  const nkey=`${key}/ObjectList/CompileUnit[${i+1}]`, np=`${path} > Network ${i+1}`;
  const n=C.node(a,'lad','lad_network',`Network ${i+1}`,np,nkey,{ordinal:i+1}); if(!n) continue;
  C.edge(b,n,'contains');
  const src=child(ua,'NetworkSource'), nets=src?.kids.filter(y=>y.name==='FlgNet'&&flg.has(y.ns))??[];
  if(nets.length!==1||src.kids.length!==1) { C.gap(a,'lad','lad_source_unknown','LAD 网络为空或其 FlgNet 格式未获验证。',np,nkey,n); continue; }
  ladder(C,a,{node:n,key:nkey,block:b},nets[0],kind==='OB'?type:undefined);
 }
 if(!isData&&lang&&lang!=='LAD') C.gap(a,'data','block_logic_unknown','确认块存在；其他语言的运行逻辑未提取。',path,key,b);
}
function processTags(C,a,x,i) {
 const name=identifier(field(child(x,'AttributeList'),'Name'));
 const key=`Document/SW.Tags.PlcTagTable[${i}]`;
 if(!name) {C.gap(a,'data','tag_table_unknown','变量表标识未能规范化。',undefined,key);return;}
 const path=`PLC 导出 > PLC tags > ${name}`;
 const tbl=C.node(a,'data','plc_tag_table',name,path,key);
 for(const [j,tag] of children(child(x,'ObjectList'),'SW.Tags.PlcTag').entries()) {
  const at=child(tag,'AttributeList'), tagName=identifier(field(at,'Name')), dt=field(at,'DataTypeName');
  if(!tagName)continue;
  const node=C.node(a,'data','plc_symbol',tagName,`${path} > ${tagName}`,`${key}/PlcTag[${j+1}]`,{symbol:tagName,...(dataTypes.has(dt)?{dataType:dt}:{})});
  C.edge(tbl,node,'declares'); C.declare('variable',globalScope(a),tagName,node);
 }
}
export function collectSimatic(C,a,root) {
 let count=0;
 for(const [i,x] of root.kids.entries()) {
  if(x.ns!=='')continue;
  if(kinds.has(x.name)) {count++;processBlock(C,a,x,i+1);}
  else if(x.name==='SW.Tags.PlcTagTable') {count++;processTags(C,a,x,i+1);}
 }
 if(!count) C.gap(a,null,'simatic_object_not_supported','未找到支持的 SimaticML PLC 块或标签表。原生 HMI/TO/网络格式未接入。');
}

// For bare operands, whitespace before ')' or ':' is syntax, not part of a symbol.
const lineName='([\\p{L}_](?:[\\p{L}\\p{N}_ -]{0,62}[\\p{L}\\p{N}_-])?)';
const sdHeader=new RegExp(`^(FUNCTION_BLOCK|FUNCTION|ORGANIZATION_BLOCK)\\s+"${lineName}"(?:\\s*:\\s*Void)?$`,'u');
const sdOp=new RegExp(`^(Contact|Coil)\\(\\s*#${lineName}\\s*\\)$`,'u');
export function collectSd(C,a,text) {
 // Only the exact simple textual shape archived in the V21 QA suite. Reject files with comments or unrecognized layout as opaque.
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/u).map(s=>s.trim()).filter(Boolean);
 const headerIndex=lines.findIndex(s=>sdHeader.test(s));
 const m=sdHeader.exec(lines[headerIndex]??'');
 const gap=(path,key,from)=>C.gap(a,'lad','sd_subset_unknown','Simatic SD 超出已核验的简单串联文本子集；不猜译网络。',path,key,from);
 if(!m||headerIndex<0||headerIndex>12||lines[0]!=='{'||lines[headerIndex-1]!=='}'||!lines.slice(1,headerIndex-1).every(s=>/^S7_(?:Optimized|PreferredLanguage|Language|Version) := "(?:TRUE|FALSE|LAD|[0-9]{1,3}\.[0-9]{1,3})";?$/.test(s))||lines.at(-1)!==`END_${m[1]}`) {gap();return;}
 const lang=lines.slice(1,headerIndex-1).filter(s=>/^(?:S7_PreferredLanguage|S7_Language) :=/.test(s));
 if(lang.length!==1||!lang[0].includes('"LAD"')) {gap();return;}
 const btype={FUNCTION_BLOCK:'FB',FUNCTION:'FC',ORGANIZATION_BLOCK:'OB'}[m[1]], path=`PLC 导出 > Program blocks > ${m[2]}`;
 const b=C.node(a,'lad','plc_block',m[2],path,'s7dcl/block',{blockType:btype,language:'LAD'});
 if(!b)return;
 let i=headerIndex+1, section, ordinal=0;
 while(i<lines.length-1&&!lines[i].startsWith('{')) {
  const s=lines[i++];
  if(!section && /^(VAR_INPUT|VAR_OUTPUT|VAR_IN_OUT|VAR_TEMP|VAR)$/.test(s)) {section=s;continue;}
  if(section && s==='END_VAR') {section=undefined;continue;}
  const declaration=new RegExp(`^${lineName}\\s*:\\s*(Bool|BOOL);$`,'u').exec(s);
  if(!section||!declaration) {gap(path,'s7dcl/block',b);return;}
  const ref=C.node(a,'data','plc_symbol',declaration[1],`${path} > ${section} > ${declaration[1]}`,`s7dcl/declaration[${i}]`,{symbol:declaration[1],dataType:'Bool'});
  C.edge(b,ref,'declares'); C.declare('variable',b.id,declaration[1],ref);
 }
 if(section){gap(path,'s7dcl/block',b);return;}
 while(i<lines.length-1) {
  if(lines[i++]!=='{') {gap(path,'s7dcl/block',b);return;}
  if(!/^S7_Language := "LAD";?$/.test(lines[i++]??'')) {gap(path,'s7dcl/block',b);return;}
  if(/^S7_NetworkTitle := "MLC_\d{1,6}";?$/.test(lines[i]??'')) i++;
  if(lines[i++]!=='}'||lines[i++]!=='NETWORK') {gap(path,'s7dcl/block',b);return;}
  const nkey=`s7dcl/network[${++ordinal}]`, np=`${path} > Network ${ordinal}`;
  const n=C.node(a,'lad','lad_network',`Network ${ordinal}`,np,nkey,{ordinal}); C.edge(b,n,'contains');
  const end=lines.indexOf('END_NETWORK',i);
  if(end<0) {gap(np,nkey,n);return;}
  const body=lines.slice(i,end); i=end+1;
  const ops=body.slice(1,-1).map(s=>sdOp.exec(s));
  if(!n||body[0]!=='RUNG wire#powerrail'||body.at(-1)!=='END_RUNG'||!ops.length||ops.length>64||ops.some((x,j)=>!x||x[1]!== (j===ops.length-1?'Coil':'Contact'))) {gap(np,nkey,n);continue;}
  let from=n;
  for(const [j, [,op,key]] of ops.entries()) {
   const isCoil=op==='Coil';
   const pkey=`${nkey}/rung[1]/part[${j+1}]`;
   const next=C.node(a,'lad',isCoil?'lad_coil':'lad_no',`${isCoil?'赋值线圈':'NO 常开触点'} · ${key}`,`${np} > 元件 #${j+1}`,pkey,{symbol:key,ordinal:j+1});
   C.edge(n,next,'contains');C.edge(from,next,j===0?'powerrail_to':'lad_flows_to');from=next;
   if(next) bindRef(C,a,{block:b},next,{scope:'LocalVariable',key},isCoil?'write':'read',pkey);
  }
 }
 if(!ordinal) gap(path,'s7dcl/block',b);
}
