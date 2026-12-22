import type { D1Database } from '@cloudflare/workers-types';
import { playbackMessage, leaseMs } from '../src/playback-protocol';

type Reply = (value:unknown,status?:number)=>Response;
type Session = {host:string; label:string; state:string; queue:string|null; revision:string; updated:number};
export async function playback(db:D1Database,user:string,url:URL,body:unknown,reply:Reply) {
  const now=Date.now(), cutoff=now-leaseMs;
  const query=(sql:string,...values:unknown[])=>db.prepare(sql).bind(...values);
  const conflict=()=>reply({error:'The active player changed. Refreshing playback.'},409);
  if(body===undefined){
    const live=await query(`SELECT host,label,state,updated,revision,
      CASE WHEN revision=? THEN NULL ELSE queue END AS queue
      FROM playback WHERE user_id=? AND updated>?`,url.searchParams.get('revision')||'',user,cutoff).first<Session>();
    if(!live)return reply({session:null});
    return reply({session:{host:live.host,label:live.label,state:JSON.parse(live.state),
      revision:live.revision,queue:live.queue?JSON.parse(live.queue):undefined,age:now-live.updated}});
  }
  const parsed=playbackMessage.safeParse(body);
  if(!parsed.success)return reply({error:'Invalid playback request or queue too large.'},400);
  const msg=parsed.data;
  if(msg.kind==='release'){
    await db.batch([query('DELETE FROM playback WHERE user_id=? AND host=?',user,msg.host),
      query('DELETE FROM playback_commands WHERE user_id=? AND host=?',user,msg.host)]);
    return reply({ok:true});
  }
  if(msg.kind==='control'){
    const inserted=await query(`INSERT INTO playback_commands(user_id,host,command,created)
      SELECT user_id,host,?,? FROM playback WHERE user_id=? AND host=? AND updated>?
      AND (SELECT count(*) FROM playback_commands WHERE user_id=? AND created>?)<32`,
      JSON.stringify(msg.command),now,user,msg.host,cutoff,user,cutoff).run();
    return inserted.meta.changes?reply({ok:true}):conflict();
  }
  if(msg.queue && msg.state.index>=msg.queue.length)return reply({error:'Invalid queue position.'},400);
  const state=JSON.stringify(msg.state);
  // Lease acquisition and updates are conditional, so a late heartbeat cannot replace a live host.
  const publish=msg.queue ? query(`INSERT INTO playback(user_id,host,label,state,queue,revision,updated)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
    host=excluded.host,label=excluded.label,state=excluded.state,queue=excluded.queue,
    revision=excluded.revision,updated=excluded.updated WHERE playback.host=? OR playback.updated<=?`,
    user,msg.host,msg.label,state,JSON.stringify(msg.queue),msg.revision,now,msg.host,cutoff)
    : query('UPDATE playback SET state=?,updated=? WHERE user_id=? AND host=? AND revision=?',
      state,now,user,msg.host,msg.revision);
  const [result,,inbox]=await db.batch([
    publish,
    query('DELETE FROM playback_commands WHERE user_id=? AND host=? AND seq<=?',user,msg.host,msg.ack),
    query('SELECT seq,command FROM playback_commands WHERE user_id=? AND host=? AND created>? ORDER BY seq LIMIT 16',
      user,msg.host,now-12000)
  ]);
  if(!result.meta.changes)return conflict();
  if(msg.queue){
    await db.batch([query('DELETE FROM playback WHERE updated<=?',cutoff),
      query('DELETE FROM playback_commands WHERE created<=?',cutoff)]);
  }
  const commands=inbox.results as {seq:number;command:string}[];
  return reply({commands:commands.map(row=>({seq:row.seq,command:JSON.parse(row.command)}))});
}
