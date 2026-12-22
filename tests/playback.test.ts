import { expect, test } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type { D1Database } from '@cloudflare/workers-types';
import { playback } from '../cloudflare/playback';
import { wireTrack } from '../src/playback-protocol';

test('playback leases, queue revisions and acknowledgements are isolated per user',async()=>{
  const sql=new DatabaseSync(':memory:');
  try{
    for(const file of ['0001_accounts','0002_sync_limits','0003_playback']){
      sql.exec(readFileSync('cloudflare/migrations/'+file+'.sql','utf8'));
    }
    sql.exec("INSERT INTO users(id,email,salt,password,created_at) VALUES('a','a','x','x',0),('b','b','x','x',0)");
    const db={
      prepare:(query:string)=>({bind:(...params:(string|number)[])=>{
        const stmt=sql.prepare(query);
        return {first:()=>stmt.get(...params),run:()=>query.startsWith('SELECT')?{results:stmt.all(...params)}:{meta:stmt.run(...params)}};
      }}),
      batch:async(stmts:{run:()=>unknown}[])=>stmts.map(s=>s.run()),
    } as unknown as D1Database;
    const call=async(user:string,body?:unknown,revision='')=>{
      const response=await playback(db,user,new URL('https://local/api/playback?revision='+revision),body,
        (data,status=200)=>Response.json(data,{status}));
      const result=await response.json() as {session:{queue:unknown[]};commands:{seq:number;command:unknown}[]};
      return {...result,status:response.status};
    };
    const host=crypto.randomUUID(), revision=crypto.randomUUID();
    const track=wireTrack({videoId:'abcdefghijk',title:'Track',author:'Name',authorId:'',lengthSeconds:180,videoThumbnails:[{url:'private'}]});
    const publish={host,revision,label:'Laptop',kind:'publish',queue:[track],ack:0,
      state:{playing:true,loading:false,index:0,volume:.5,position:12,duration:180,buffered:18,bufferTarget:10,error:'',qualityLabel:'AAC',repeat:'off'}};
    expect((await call('a',publish)).status).toBe(200);
    expect((await call('a')).session.queue[0]).not.toHaveProperty('videoThumbnails');
    expect((await call('a',undefined,revision)).session.queue).toBeUndefined();
    expect((await call('b')).session).toBeNull();
    const pause={kind:'control',host,command:{action:'pause'}};
    expect((await call('b',pause)).status).toBe(409);
    expect((await call('a',{...publish,host:crypto.randomUUID()})).status).toBe(409);
    expect((await call('a',{...pause,command:{action:'volume',value:2}})).status).toBe(400);
    expect((await call('a',pause)).status).toBe(200);
    const heartbeat={...publish,queue:undefined};
    const inbox=await call('a',heartbeat);
    expect(inbox.commands[0].command).toEqual({action:'pause'});
    expect((await call('a',{...heartbeat,ack:inbox.commands[0].seq})).commands).toEqual([]);
    sql.exec('UPDATE playback SET updated=0');
    expect((await call('a')).session).toBeNull();
    expect((await call('a',pause)).status).toBe(409);
    expect((await call('a',{...publish,host:crypto.randomUUID()})).status).toBe(200);
  }finally{sql.close()}
});
