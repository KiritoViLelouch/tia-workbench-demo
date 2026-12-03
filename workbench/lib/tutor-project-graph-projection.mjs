import { children } from './tutor-project-graph-xml.mjs';
import { identifier, symbol } from './tutor-project-graph-primitives.mjs';

// Versioned explicit observation interchange. Not a native WinCC/TO XML adapter.
// Never interpret event script text; a normalized binding must be reviewed upstream.
const commandForms={Classic:new Set(['SetBit','ResetBit','SetTag']),Unified:new Set(['SetBit','ResetBit','SetTag'])};
const eventForms={Classic:new Set(['Press','Release','Click']),Unified:new Set(['Down','Up','Tapped'])};
const displayFields=new Set(['ProcessValue','Visible','BackColor','Text']);
const controls=new Set(['Button','IOField','Lamp','Rectangle','TextField','Trend']);
export function collectProjection(C,a,root) {
 const singleScope=root.a.plcScope==='single-export-set' && a.version ? a.version : undefined;
 for(const [i,x] of children(root,'TechnologyObject').entries()) {
  const name=identifier(x.a.name), inst=symbol(x.a.instanceDb), key=`projection/TechnologyObject[${i+1}]`;
  if(x.a.type!=='PID_Compact'||!name) {C.gap(a,'pid','to_unsupported','技术对象种类或标识未获支持。',undefined,key);continue;}
  const path=`PLC 导出 > Technology objects > ${name}`;
  const to=C.node(a,'pid','technology_object',name,path,key,{technologyType:'PID_Compact'});
  if(singleScope&&inst) {
   C.declare('pid_to_instance',singleScope,inst,to);
   C.defer(()=>{if(!C.get('instance_db',singleScope,inst))C.gap(a,'pid','to_instance_missing','技术对象声明的实例 DB 未在所选导出内唯一找到。',path,key,to);});
  } else C.gap(a,'pid','to_instance_missing','技术对象缺少显式实例关联或同一 PLC 的声明范围。',path,key,to);
 }
 for(const [i,h] of children(root,'Hmi').entries()) {
  const dialect=h.a.dialect, name=identifier(h.a.name), key=`projection/Hmi[${i+1}]`;
  if(!Object.hasOwn(commandForms,dialect)||!name) {C.gap(a,'hmi','hmi_kind_unknown','HMI 名称或 Classic/Unified 格式未获支持。',undefined,key);continue;}
  const path=`HMI 导出 > ${name} (${dialect})`;
  const hn=C.node(a,'hmi','hmi_software',name,path,key,{dialect});
  if(!hn) continue;
  C.gap(a,'hmi','hmi_runtime_unknown','静态绑定不证明目标控制器、操作触发、显示刷新或运行状态。',path,key,hn);
  for(const [j,t] of children(h,'Tag').entries()) {
   const tag=identifier(t.a.name), table=identifier(t.a.table), tkey=`${key}/Tag[${j+1}]`;
   if(!tag||!table) {C.gap(a,'hmi','hmi_tag_unknown','HMI 标签表或标签标识缺失。',path,tkey,hn);continue;}
   const tp=`${path} > HMI tags > ${table} > ${tag}`;
   const tn=C.node(a,'hmi','hmi_tag',tag,tp,tkey,{dialect});
   C.edge(hn,tn,'contains'); C.declare('hmi_tag',hn.id,`${table}.${tag}`,tn);
   // Preserve only the approved symbolic join key internally, never connection settings.
   const resolved=symbol(t.a.plcSymbol);
   if(tn&&singleScope&&resolved) C.declare('hmi_tag_binding',tn.id,'symbol',{value:resolved});
  }
  for(const [j,s] of children(h,'Screen').entries()) {
   const screen=identifier(s.a.name), skey=`${key}/Screen[${j+1}]`;
   if(!screen) {C.gap(a,'hmi','hmi_screen_unknown','HMI 画面标识缺失。',path,skey,hn);continue;}
   const sp=`${path} > Screens > ${screen}`;
   const sn=C.node(a,'hmi','hmi_screen',screen,sp,skey,{dialect});
   C.edge(hn,sn,'contains');
   for(const [k,item] of children(s,'Item').entries()) {
    const itemName=identifier(item.a.name), type=item.a.type, ikey=`${skey}/Item[${k+1}]`;
    if(!itemName) {C.gap(a,'hmi','hmi_item_unknown','HMI 控件标识缺失。',sp,ikey,sn);continue;}
    const ip=`${sp} > ${itemName}`;
    const obj=C.node(a,'hmi','hmi_item',itemName,ip,ikey,{dialect,...(controls.has(type)?{itemType:type}:{})});
    C.edge(sn,obj,'contains');
    if(!obj)continue;
    let features=0;
    for(const [l,b] of item.kids.entries()) {
     if(b.ns!==item.ns || !['Command','Display'].includes(b.name))continue;
     features++;
     const command=b.name==='Command', bindingKey=`${ikey}/${b.name}[${l+1}]`, form=command?b.a.event:b.a.property;
     const allowed=command?type==='Button'&&eventForms[dialect].has(form)&&commandForms[dialect].has(b.a.action):controls.has(type)&&displayFields.has(form);
     if(!allowed) {C.gap(a,'hmi','hmi_binding_unknown','观察到配置项，但事件、动作或显示属性未获支持。',ip,bindingKey,obj);continue;}
     const bn=C.node(a,'hmi',command?'hmi_command':'hmi_display',form,`${ip} > ${form}`,bindingKey,{dialect,...(command?{action:b.a.action}:{property:form})});
     C.edge(obj,bn,'contains');
     if(!bn)continue;
     const table=identifier(b.a.table), tag=identifier(b.a.tag);
     C.defer(()=>{
      const tn=table&&tag&&C.get('hmi_tag',hn.id,`${table}.${tag}`);
      if(!tn) {C.gap(a,'hmi','hmi_tag_missing','控件配置给出的 HMI 标签缺失或重名。',bn.objectPath,bindingKey,bn);return;}
      C.edge(command?bn:tn,command?tn:bn,command?'hmi_command_to_tag':'hmi_tag_to_display');
      const declared=C.get('hmi_tag_binding',tn.id,'symbol');
      const target=declared&&C.get('variable',singleScope,declared.value);
      if(!target) {C.gap(a,'hmi','hmi_plc_symbol_missing','标签的 PLC 符号声明缺失、重名或控制器范围不明。',tn.objectPath,bindingKey,tn);return;}
      C.edge(command?tn:target,command?target:tn,command?'hmi_tag_writes_plc':'plc_symbol_to_hmi_tag',[],'INFERRED','按声明的单一 PLC 导出集合内的精确符号匹配，未作运行或物理控制器验证。');
     });
    }
    if(!features) C.gap(a,'hmi','hmi_item_binding_unknown','控件已观察；未获得可解读的显式事件或显示绑定。',ip,ikey,obj);
   }
  }
 }
 if(!root.kids.some(x=>x.ns===''&&['TechnologyObject','Hmi'].includes(x.name))) C.gap(a,null,'projection_empty','证据文档没有已支持的 HMI 或技术对象记录。');
}
