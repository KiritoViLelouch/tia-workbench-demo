// WinCC Classic V20 SimaticML: documented XML structure only; not a native round-trip claim.
// Input is the bounded, non-resolving tree from tutor-project-graph-xml.mjs.
const CLASSIC = 'Classic';
const BASIS = 'documented_v20_xml_structure';
const ROOTS = new Map([
 ['Hmi.Screen.Screen','hmi_screen'], ['Hmi.Tag.TagTable','hmi_tag_table'], ['Hmi.Tag.Tag','hmi_tag']
]);
const ITEMS = new Map([['Hmi.Screen.Button','Button']]);
const knownLinks = new Set(['Tag','ControllerTag','Connection']);
const objectRoot = name => /^(?:Hmi\.|HmiUnified\.)/.test(name.split(':').at(-1));
const idFormat = /^(?:0|[1-9A-Fa-f][0-9A-Fa-f]{0,15})$/;
const localName = name => name.split(':').at(-1);
const bare = x => x.ns === '' && !x.name.includes(':');
const sameNamed = (x,name) => x?.kids.filter(k=>localName(k.name)===name) ?? [];
const section = (x,name) => {
 const found=sameNamed(x,name);
 if (!found.length) return undefined;
 const n=found[0];
 return found.length===1&&bare(n)&&!Object.keys(n.a).length&&!n.text.trim()?n:null;
};
const nameText = (x,key) => {
 const group=section(x,'AttributeList'), found=sameNamed(group,key), n=found[0];
 if(found.length!==1||!bare(n)||n.kids.length||Object.keys(n.a).length) return undefined;
 // Do not trim or case-fold exact labels. Limit what can leave the data plane.
 return n.text.length<=64 && /^[\p{L}_][\p{L}\p{N}_ -]*$/u.test(n.text) && n.text===n.text.trim() ? n.text : undefined;
};
const allowedAttrs = (n, keys) => Object.keys(n.a).every(key=>keys.includes(key));
const goodObject = (n, ids, composition) => bare(n)&&!n.text.trim()&&idFormat.test(n.a.ID??'') && ids.get(n.a.ID.toLowerCase())===1 &&
 (composition ? n.a.CompositionName===composition&&allowedAttrs(n,['ID','CompositionName']) : allowedAttrs(n,['ID']));

// Count IDs for the entire document, including unsupported nodes and namespace lookalikes.
// IDs are intentionally scoped to this call/file. No cross-document names or IDs are joined.
function countIds(root) {
 const ids = new Map(), stack=[root];
 while(stack.length) {
  const n=stack.pop();
  if(idFormat.test(n.a.ID??'')) {
   const id=n.a.ID.toLowerCase(); ids.set(id,(ids.get(id)??0)+1);
  }
  for(const child of n.kids) stack.push(child);
 }
 return ids;
}

/** Collect document-scoped HMI facts or diagnostics. True means an HMI candidate was handled. */
export function collectNativeHmi(C,a,root) {
 if(root.name!=='Document'||root.ns!=='' || !root.kids.some(k=>objectRoot(k.name))) return false;
 const gap=(kind,reason,key,path,from)=>C.gap(a,'hmi',kind,reason,path,key,from);
 const engineering=sameNamed(root,'Engineering');
 if(engineering.length!==1||!bare(engineering[0])||engineering[0].kids.length||engineering[0].text.trim()||engineering[0].a.version!=='V20') {
  gap('hmi_native_version_unverified','原生 HMI 结构子集要求唯一、无命名空间且显式声明 V20 的 Engineering；此文档未解析为 V20 HMI。','Document/Engineering');
  return true;
 }
 gap('hmi_native_provenance_unverified','目前只依据 Siemens V20 公开格式资料读取文档结构；文件声明不鉴证导出来源，尚无端到端 V20 原生 HMI 验证。','Document');
 const ids=countIds(root), projected=new Map(), objects=[];
 const unsupported=(key,path,from)=>gap('hmi_native_structure_unknown','存在尚未支持或歧义的 HMI 对象结构；未据其名称或下级内容推断用途。',key,path,from);
 const add=(n,kind,key,composition,parent,itemType)=> {
  const label=goodObject(n,ids,composition)&&nameText(n,kind==='hmi_item'?'ObjectName':'Name');
  if(!label) {unsupported(key,parent?.objectPath,parent);return;}
  const path=`${parent?.objectPath??'HMI 导出'} > ${label}`;
  const node=C.node(a,'hmi',kind,label,path,key,{dialect:CLASSIC,evidenceBasis:BASIS,...(itemType?{itemType}:{})});
  if(node) {
   if(parent) C.edge(parent,node,'contains');
   projected.set(n.a.ID,node); objects.push({n,node,key});
  }
  return node;
 };
 const members=(n,key,parent,fn)=> {
  const container=section(n,'ObjectList'), k=`${key}/ObjectList`;
  if(container===null) {unsupported(k,parent.objectPath,parent);return;}
  for(const [i,x] of (container?.kids??[]).entries()) fn(x,`${k}/*[${i+1}]`);
 };
 const item=(n,key,screen)=> {
  const type=ITEMS.get(n.name);
  if(type) {
   const node=add(n,'hmi_item',key,'ScreenItems',screen,type);
   if(node) gap('hmi_native_binding_unverified','已读取控件；显示属性、事件触发与写命令均待独立验证。不会按控件名或标签名推断。',key,node.objectPath,node);
  } else if(objectRoot(n.name)) unsupported(key,screen.objectPath,screen);
 };
 let hasClassicRoot=false;
 for(const [i,n] of root.kids.entries()) {
  if(!objectRoot(n.name)) continue;
  const key=`Document/*[${i+1}]`, kind=ROOTS.get(n.name);
  if(!kind||!bare(n)) {unsupported(key);continue;}
  hasClassicRoot=true;
  const node=add(n,kind,key);
  if(!node) continue;
  if(kind==='hmi_screen') members(n,key,node,(x,k)=>{
   if(x.name==='Hmi.Screen.ScreenLayer') {
    if(!goodObject(x,ids,'Layers')) {unsupported(k,node.objectPath,node);return;}
    members(x,k,node,(m,mk)=>item(m,mk,node));
   } else item(x,k,node);
  });
  if(kind==='hmi_tag_table') members(n,key,node,(x,k)=> {
   if(x.name==='Hmi.Tag.Tag') add(x,'hmi_tag',k,'Tags',node);
   else if(objectRoot(x.name)) unsupported(k,node.objectPath,node);
  });
 }
 if(hasClassicRoot) gap('hmi_native_runtime_unknown','静态文件结构不证明按钮动作、显示刷新、PLC 身份或运行状态。','Document');
 for(const {n,node,key} of objects) {
  const links=section(n,'LinkList'), lp=`${key}/LinkList`;
  if(links===null) {unsupported(lp,node.objectPath,node);continue;}
  const linkChildren=links?.kids??[], nameCounts=new Map();
  for(const link of linkChildren) {
   const name=localName(link.name);
   if(knownLinks.has(name)) nameCounts.set(name,(nameCounts.get(name)??0)+1);
  }
  for(const [i,link] of linkChildren.entries()) {
   const lk=`${lp}/*[${i+1}]`, name=localName(link.name);
   if(!knownLinks.has(name)) continue;
   const target=link.a.TargetID;
   const form=bare(link)&&nameCounts.get(name)===1&&allowedAttrs(link,['TargetID'])&&!link.text.trim();
   if(form && target==='@OpenLink' && link.kids.length) {
    gap('hmi_native_open_reference',`文件声明外部 ${link.name} 引用；未证实目标对象或控制器身份。`,lk,node.objectPath,node);
   } else if(form && typeof target==='string' && target.startsWith('#')&&idFormat.test(target.slice(1))&&!link.kids.length) {
    const dest=projected.get(target.slice(1));
    if(link.name==='Tag'&&dest?.kind==='hmi_tag') {
     C.edge(node,dest,'hmi_file_reference',[C.evidence(a,node.objectPath,lk)],'OBSERVED','同一文档的显式对象 ID 引用，只表示 XML 引用，不表示读、写、显示或命令。');
    } else gap('hmi_native_reference_unresolved','显式文档内引用没有唯一且受支持的目标类型。',lk,node.objectPath,node);
   } else gap('hmi_native_reference_unresolved','显式引用存在重复、畸形或未支持的表示。',lk,node.objectPath,node);
  }
  if(node.kind==='hmi_tag') gap('hmi_native_tag_target_unverified','HMI 标签声明不证明 PLC 端点；不按同名或同地址连接其他文档。',key,node.objectPath,node);
 }
 return true;
}
