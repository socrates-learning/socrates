// Only IDs of completed Cards are retained, in the open dialog. On reopening,
// the authoritative submission list excludes copies already committed.
export type ShareCopy = {id:string; library:string; kind:string; prompt:string; answer:string; citation:string};
export async function submitCommunityCards(
  cards:ShareCopy[], saved:Set<string>,
  submit:(chunk:ShareCopy[])=>Promise<void>,
  progress:(count:number)=>void,
){
  const remaining=cards.filter(card=>!saved.has(card.id));
  let done=cards.length-remaining.length;
  const encoder=new TextEncoder();
  let chunk:ShareCopy[]=[];
  let bytes=0;
  async function flush(){
    if(!chunk.length)return;
    progress(done);
    await submit(chunk);
    for(const card of chunk)saved.add(card.id);
    done+=chunk.length;
    chunk=[];
    bytes=0;
  }
  for(const card of remaining){
    // Leave room for JSONB separators and the confirmation envelope.
    const size=encoder.encode(JSON.stringify(card)).length+64;
    if(size>950000)throw Error('Card exceeds submission size');
    if(chunk.length===100 || bytes+size>950000)await flush();
    chunk.push(card);
    bytes+=size;
  }
  await flush();
  progress(done);
}
