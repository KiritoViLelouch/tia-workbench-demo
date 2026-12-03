import {digest} from '../contracts/task.mjs';

const severities=['Error','Warning','Information'];
const count=n=>Number.isSafeInteger(n)&&n>=0;
const hash=s=>typeof s==='string'&&/^[a-f\d]{64}$/u.test(s);
const text=s=>typeof s==='string'&&s.trim().length>0;
const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const summaryText=/^(?:Compiling finished|Compilation finished|Kompilierung beendet)(?:\b|\s|[(:])/iu;
const requiredKeys=['projectIdentity','softwarePath','compilerProfile'];
const blockingPatterns={
  'type-mismatch':[/data type.*(?:does not match|incompatible)/iu, /数据类型.*(?:不匹配|不兼容)/u],
  'ambiguous-address':[/ambiguous address/iu, /地址.*(?:不明确|有歧义|歧义)/u],
  'unresolved-call':[/\b(?:unresolved call|called block (?:does not exist|not found))\b/iu, /调用.*(?:未解析|块不存在)/u],
  'io-binding-changed':[/\b(?:i\/o|input\/output) binding.*changed/iu, /I\/O.*绑定.*(?:已?更改|变更)/iu],
};
function classification(description) {
  return Object.entries(blockingPatterns).filter(([,patterns])=>patterns.some(p=>p.test(description))).map(([code])=>code);
}
function parseLine(line) {
  if(typeof line!=='string'||line.length>16384) return null;
  const [prefix,...parts]=line.split('; ');
  const severity=severities.find(s=>prefix===`State=${s}`);
  if(!severity) return null;
  const fields=new Map();
  let key;
  for(const part of parts) {
    const match=/^(Description|Path|DateTime|Line|Column|BlockName|ErrorCode|ObjectPath|Message|Text|Severity)=(.*)$/su.exec(part);
    if(match) {
      if(fields.has(match[1])) return null;
      key=match[1]; fields.set(key,match[2]);
    } else if(key==='Description') {
      fields.set(key,`${fields.get(key)}; ${part}`);
    } else return null;
  }
  const description=fields.get('Description');
  if(text(description)&&summaryText.test(description)) return {kind:'summary',severity};
  if(!text(description)) return fields.has('Description') ? null : {kind:'container-projection',severity};
  const path=fields.get('ObjectPath')??fields.get('Path')??null;
  const lineNumber=fields.has('Line')?fields.get('Line'):null;
  const column=fields.get('Column')??null;
  if([lineNumber,column].some(v=>v!==null&&!/^\d{1,9}$/u.test(v))) return null;
  return {kind:'detail',severity,description,path,line:lineNumber===null?null:Number(lineNumber),column:column===null?null:Number(column),
    block:fields.get('BlockName')??null,compilerCode:fields.get('ErrorCode')??null};
}

/** Accepts a decoded business payload for one already selected compile call.
 * The caller must separately prove a normalized reply and obtain its scope from the executor. */
export function inspectCompileDiagnostics({payload,context,sourceSha256,producer}={}) {
  if(!['tia-flat-legacy','tia-classified-flat'].includes(producer)) throw new Error('Unregistered compiler payload profile');
  if(!record(payload)||!hash(sourceSha256)) throw new Error('Compiler payload and raw evidence SHA-256 required');
  const issues=[], detail=[];
  const profile=Object.fromEntries(requiredKeys.map(key=>[key,text(context?.[key])?context[key]:null]));
  const targetBound=Object.values(profile).every(text)&&hash(context?.revisionDigest);
  if(!targetBound) issues.push('compiler-scope-or-revision-unbound');
  const meta=record(payload.meta)?payload.meta:{};
  const totals={state:payload.state??null,errors:count(payload.errorCount)?payload.errorCount:null,warnings:count(payload.warningCount)?payload.warningCount:null};
  const invalidTotals=!['Success','Warning','Error'].includes(totals.state)||totals.errors===null||totals.warnings===null;
  if(invalidTotals) issues.push('invalid-compiler-summary');
  const conflict=!invalidTotals && (meta.success!==(totals.state!=='Error') || (totals.errors>0)!==(totals.state==='Error') || totals.state==='Success'&&totals.warnings!==0 || totals.state==='Warning'&&totals.warnings===0);
  if(conflict) issues.push('compiler-summary-contradiction');
  if(meta.truncated===true||meta.diagnosticsComplete===false) issues.push('producer-reports-incomplete');
  const raw=producer==='tia-flat-legacy'?payload.messages:payload.rawMessages;
  if(!Array.isArray(raw)||raw.length>20000||raw.some(line=>typeof line!=='string'||line.length>16384)) throw new Error('Raw compiler messages missing or outside evidence budget');
  const rawParsed=raw.map(parseLine);
  const consume=(lines,source,expected)=>{
    for(const [index,line] of lines.entries()) {
      const row=parseLine(line);
      if(!row||expected&&(row.kind!=='detail'||row.severity!==expected)) {issues.push(`unparsed-${source}-row`);continue;}
      if(row.kind!=='detail') continue;
      const {kind,...fields}=row;
      const fingerprint=digest(fields);
      detail.push({...fields,index,source,fingerprint,locality:!fields.path?'missing':/^Network \d+$/iu.test(fields.path)&&!fields.block?'local-only':'reported',blocking:classification(fields.description)});
    }
  };
  if(producer==='tia-flat-legacy') consume(raw,'messages');
  else {
    if(rawParsed.includes(null)) issues.push('unparsed-rawMessages-row');
    for(const [field,severity] of [['errors','Error'],['warnings','Warning']]) {
      if(!Array.isArray(payload[field])||payload[field].length>20000) {issues.push(`missing-${field}-details`);continue;}
      consume(payload[field],field,severity);
      const rawCounts=new Map();
      for(const [index,line] of raw.entries()) if(rawParsed[index]?.kind==='detail'&&rawParsed[index].severity===severity) rawCounts.set(line,(rawCounts.get(line)??0)+1);
      for(const line of payload[field]) {
        const n=rawCounts.get(line)??0;
        if(n<1) issues.push('classified-detail-not-supported-by-raw');
        else rawCounts.set(line,n-1);
      }
      if([...rawCounts.values()].some(n=>n>0)) issues.push('raw-detail-not-covered-by-classification');
    }
  }
  const leaves={errors:detail.filter(d=>d.severity==='Error').length,warnings:detail.filter(d=>d.severity==='Warning').length};
  if(totals.errors!==leaves.errors||totals.warnings!==leaves.warnings) issues.push('summary-detail-count-mismatch');
  for(const [key,measured] of [['errorDetailCount',leaves.errors],['warningDetailCount',leaves.warnings]]) if(Object.hasOwn(meta,key)&&meta[key]!==measured) issues.push('producer-detail-count-mismatch');
  // All known compiler errors are actionable even when some other details are unavailable.
  const observedErrors=Math.max(totals.errors??0,leaves.errors,rawParsed.filter(r=>r?.kind==='detail'&&r.severity==='Error').length);
  const rawBlocking=rawParsed.flatMap((row,index)=>row?.kind==='detail'&&row.severity!=='Information' ? classification(row.description).map(code=>({index,code})) : []);
  const distinct=[...new Set(issues)];
  return {producer,sourceSha256,profile,revisionDigest:hash(context?.revisionDigest)?context.revisionDigest:null,targetBound,
    totals,leaves,metadata:{success:meta.success??null,diagnosticsComplete:meta.diagnosticsComplete??null,truncated:meta.truncated??null,errorDetailCount:meta.errorDetailCount??null,warningDetailCount:meta.warningDetailCount??null},
    rawMessages:[...raw],detail,coverage:distinct.length?'partial':'complete-by-reported-counts',observedErrors,rawBlocking,issues:distinct};
}

export function compareCompileDiagnostics(base,current) {
  if(!base?.targetBound||!current?.targetBound||base.producer!==current.producer||requiredKeys.some(k=>base.profile[k]!==current.profile[k])) return {state:'inconclusive',reason:'compiler-context-mismatch'};
  if([base,current].some(r=>r.coverage!=='complete-by-reported-counts'||r.detail.some(row=>row.locality!=='reported'))) return {state:'inconclusive',reason:'compiler-detail-coverage-gap'};
  const prior=new Map();
  for(const row of base.detail) {
    if(!prior.has(row.fingerprint)) prior.set(row.fingerprint,[]);
    prior.get(row.fingerprint).push(row);
  }
  const added=[],unchanged=[];
  for(const row of current.detail) {
    const peers=prior.get(row.fingerprint);
    if(peers?.length) {peers.shift();unchanged.push(row);} else added.push(row);
  }
  return {state:'compared',added,unchanged,removed:[...prior.values()].flat()};
}

/** A static gate for the compile assertion only; not software/hardware scope or G1 proof. */
export function evaluateCompileGate({baseline,current,allowExistingWarnings=[]}={}) {
  if(!current) return {state:'INCONCLUSIVE',reason:'no-candidate-compile'};
  if(current.observedErrors>0||current.rawBlocking.length>0||current.detail.some(d=>d.severity==='Warning'&&d.blocking.length>0)) return {state:'FAIL',reason:'blocking-compiler-diagnostic'};
  if(current.coverage!=='complete-by-reported-counts'||!current.targetBound) return {state:'INCONCLUSIVE',reason:'compiler-evidence-incomplete'};
  if(current.totals.warnings===0) return {state:'PASS',reason:'complete-zero-error-zero-warning'};
  const delta=compareCompileDiagnostics(baseline,current);
  if(delta.state!=='compared') return {state:'INCONCLUSIVE',reason:delta.reason};
  const reviewed=new Set(allowExistingWarnings.flatMap(item=>hash(item?.fingerprint)&&text(item.acceptedBy)&&text(item.rationale)&&text(item.disposition)?[item.fingerprint]:[]));
  if(delta.added.some(row=>row.severity==='Warning')||delta.unchanged.some(row=>row.severity==='Warning'&&!reviewed.has(row.fingerprint))) return {state:'FAIL',reason:'new-or-unreviewed-compiler-warning',delta};
  return {state:'PASS',reason:'only-reviewed-existing-warnings',delta};
}
