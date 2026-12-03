// Preserve the response bytes used for result normalization. On SSE, stop at
// the first complete event with the matching id; the unseen tail is not evidence.
export async function captureReply(response, {requestId, maxBytes=8*1024*1024}={}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes<1 || maxBytes>32*1024*1024) throw new RangeError('Invalid response byte budget');
  if (!response.body) return {body:Buffer.alloc(0),coverage:'complete-body'};
  const sse = response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase() === 'text/event-stream';
  const reader=response.body.getReader();
  const blocks=[];
  let bytes=0, line=[], data=[], afterCR=false, first=true;
  const decoder=new TextDecoder('utf-8',{fatal:true});
  function eventMatches() {
    if (!data.length) return false;
    const body=data.join('\n'); data=[];
    try {
      const value=JSON.parse(body);
      return (Array.isArray(value)?value:[value]).some(m=>m?.jsonrpc==='2.0'&&m.id===requestId&&!Object.hasOwn(m,'method')&&(Object.hasOwn(m,'result')||Object.hasOwn(m,'error')));
    } catch {return false; /* retained and classified by the normalizer */}
  }
  function endLine() {
    let text;
    try {text=decoder.decode(Uint8Array.from(line));} catch {text=null;}
    const empty=line.length===0;
    line=[];
    if (first) {first=false; if(text==='') return false;}
    if(empty) return eventMatches();
    if(text==='data') data.push('');
    else if(text?.startsWith('data:')) data.push(text.slice(5).replace(/^ /u,''));
    return false;
  }
  function finish(block,offset) {
    blocks.push(block.subarray(0,offset));
    return {body:Buffer.concat(blocks,bytes+offset),coverage:'matched-event-prefix'};
  }
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if(done) return {body:Buffer.concat(blocks,bytes),coverage:'complete-body'};
      const block=Buffer.from(value.buffer,value.byteOffset,value.byteLength);
      if(!sse) {
        if(bytes+block.length>maxBytes) throw new RangeError('Response byte budget exceeded');
      } else {
        for(let i=0;i<block.length;i++) {
          const b=block[i];
          if(bytes+i+1>maxBytes) throw new RangeError('Response byte budget exceeded');
          if(afterCR) {afterCR=false; if(b===10) continue;}
          if(b===13 || b===10) {
            afterCR=b===13;
            if(endLine()) {
              const end=i+1+(b===13 && block[i+1]===10 ? 1 : 0);
              if(bytes+end>maxBytes) throw new RangeError('Response byte budget exceeded');
              return finish(block,end);
            }
          } else line.push(b);
        }
      }
      blocks.push(block); bytes+=block.length;
    }
  } finally {
    // Do not await cancellation of an open stream; network cleanup is distinct
    // from any server operation completing.
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
