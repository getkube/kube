import { useEffect, useRef, useState } from 'react';
import { accountRequest } from './account-store';
import { type Library, type Track, trackSchema } from './model';
import { leaseMs, wireTrack, type Command, type RemoteState } from './playback-protocol';
import type { Player, PlayerState } from './player';

type Session = {host:string;label:string;age:number;revision:string;state:RemoteState;queue?:Track[]};
type Update = (fn:(old:Library)=>Library)=>void;
type Notify = (message:string)=>void;
type Inbox = {commands:{seq:number;command:Command}[]};
const distance=(a:number,b:number)=>Math.abs(a-b);

export function runCommand(player:Player, cmd:Command, revision:string, update:Update){
  switch(cmd.action){
    case 'play': return player.play(trackSchema.parse(cmd.track),cmd.queue.map(t=>trackSchema.parse(t)));
    case 'playNext': return player.playNext(trackSchema.parse(cmd.track));
    case 'enqueue': return player.enqueue(trackSchema.parse(cmd.track));
    case 'seek': if(player.current()?.videoId===cmd.id)player.seek(cmd.value); return;
    case 'quality':
      update(old=>({...old,settings:{...old.settings,audioQuality:cmd.value}}));
      return player.reloadQuality();
    case 'volume':
      update(old=>({...old,settings:{...old.settings,volume:cmd.value}}));
      return player.volume(cmd.value);
    case 'remove': if(cmd.revision===revision)player.remove(cmd.index); return;
    case 'reorder': if(cmd.revision===revision)player.reorder(cmd.from,cmd.to); return;
    default: return player[cmd.action]();
  }
}

// No audio element on a controller. All existing player views consume the same snapshot.
export class RemotePlayer {
  private listeners=new Set<()=>void>();
  private state:PlayerState & {volume:number};
  private pending=Promise.resolve();
  private sliders=new Map<string,ReturnType<typeof setTimeout>>();
  private closed=false;
  private at=0;
  revision='';
  constructor(readonly host:string,readonly label:string, session:Session, private notify:Notify,private allowed:(track:Track)=>boolean=()=>true){
    this.state={...session.state,queue:[]};
    this.receive(session);
  }
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn)}};
  snapshot=()=>this.state;
  current=()=>this.state.queue[this.state.index];
  private emit(){this.listeners.forEach(fn=>fn())}
  receive(session:Session){
    const queue=session.queue?.map(t=>trackSchema.parse(t))??this.state.queue;
    if(!queue[session.state.index])return;
    this.revision=session.revision;
    this.at=Date.now();
    const s=session.state;
    this.state={...s,queue,position:s.playing&&!s.loading?Math.min(s.duration,s.position+session.age/1000):s.position};
    this.emit();
  }
  tick(){
    const now=Date.now(),elapsed=(now-this.at)/1000;this.at=now;
    if(this.state.playing&&!this.state.loading){
      this.state={...this.state,position:Math.min(this.state.duration,this.state.position+elapsed)};
      this.emit();
    }
  }
  close(){this.closed=true;this.sliders.forEach(clearTimeout);this.listeners.clear()}
  private send(cmd:Command){
    this.pending=this.pending.then(async()=>{
      if(this.closed)return;
      await accountRequest('playback','POST',{kind:'control',host:this.host,command:cmd});
    }).catch(()=>{if(!this.closed)this.notify('Could not reach the other player. Try again.')});
    return this.pending;
  }
  private slide(cmd:Command){
    clearTimeout(this.sliders.get(cmd.action));
    this.sliders.set(cmd.action,setTimeout(()=>void this.send(cmd),120));
  }
  play(track:Track,queue:Track[]=[track]){
    if(!this.allowed(track)){this.notify('Explicit playback is off in Settings.');return Promise.resolve()}
    return this.send({action:'play',track:wireTrack(track),queue:queue.filter(this.allowed).map(wireTrack)});
  }
  playNext(track:Track){if(!this.allowed(track))return;void this.send({action:'playNext',track:wireTrack(track)})}
  enqueue(track:Track){if(!this.allowed(track))return;void this.send({action:'enqueue',track:wireTrack(track)})}
  remove(index:number){void this.send({action:'remove',index,revision:this.revision})}
  reorder(from:number,to:number){void this.send({action:'reorder',from,to,revision:this.revision})}
  shuffle(){void this.send({action:'shuffle'})}
  repeat(){void this.send({action:'repeat'})}
  previous(){return this.send({action:'previous'})}
  next(){return this.send({action:'next'})}
  reloadQuality(value:Library['settings']['audioQuality']){return this.send({action:'quality',value})}
  pause(){void this.send({action:'pause'})}
  resume(){return this.send({action:'resume'})}
  stop(){void this.send({action:'stop'})}
  toggle(){if(this.state.playing||this.state.loading)this.pause();else void this.resume()}
  volume(value:number){this.state={...this.state,volume:value};this.emit();this.slide({action:'volume',value})}
  seek(value:number){
    this.state={...this.state,position:value};this.emit();
    this.slide({action:'seek',value,id:this.current().videoId});
  }
}

function deviceName(){
  const ua=navigator.userAgent;
  return /Android/.test(ua)?'Android':/iPhone|iPad/.test(ua)?'iOS':/Windows/.test(ua)?'Windows':/Mac/.test(ua)?'Mac':/Linux/.test(ua)?'Linux':'Web player';
}

export function useConnectedPlayer(local:Player,user:string|undefined,library:Library,update:Update,notify:Notify){
  const latest=useRef({library,update});
  latest.current={library,update};
  const [remote,setRemote]=useState<RemotePlayer>();
  const [disabled,setDisabled]=useState(()=>localStorage.getItem('kube.playback.disabled')==='true');
  useEffect(()=>{localStorage.setItem('kube.playback.disabled',String(disabled))},[disabled]);
  const [sharing,setSharing]=useState(false);
  useEffect(()=>{
    if(!user||disabled)return;
    let closed=false,active=false,busy=false,again=false,ack=0,lastSeen=0;
    let host=crypto.randomUUID(),revision=crypto.randomUUID(),sent:Track[]|undefined;
    let controller:RemotePlayer|undefined, timer:ReturnType<typeof setTimeout>;
    let prior=local.snapshot();
    function detach(){
      controller?.close();controller=undefined;setRemote(undefined);
    }
    function release(){
      if(active)void accountRequest('playback','POST',{kind:'release',host}).catch(()=>{});
      active=false;sent=undefined;ack=0;host=crypto.randomUUID();setSharing(false);
    }
    function schedule(delay:number){
      if(closed)return;
      clearTimeout(timer);
      timer=setTimeout(poll,delay);
    }
    async function poll(){
      if(closed)return;
      if(busy){again=true;return}
      busy=true;
      let delay=4000;
      try{
        const state=local.snapshot();
        if(!controller&&local.current()&&(state.playing||state.loading||active)){
          const {queue,...rest}=state;
          const changed=sent!==queue;
          if(changed)revision=crypto.randomUUID();
          const data=await accountRequest('playback','POST',{
            kind:'publish',host,revision,label:deviceName(),ack,
            state:{...rest,volume:latest.current.library.settings.volume,audioQuality:latest.current.library.settings.audioQuality,
              error:state.error?'Playback failed on the other device.':''},
            queue:changed?queue.map(wireTrack):undefined,
          }) as Inbox;
          if(closed){void accountRequest('playback','POST',{kind:'release',host}).catch(()=>{});return}
          sent=queue;active=true;setSharing(true);delay=1200;
          for(const item of data.commands){
            if(item.seq<=ack)continue;
            ack=item.seq;
            const currentRevision=local.snapshot().queue===sent?revision:'';
            void runCommand(local,item.command,currentRevision,latest.current.update);
            again=true;
          }
        }else{
          if(active)release();
          const {session}=await accountRequest('playback?revision='+(controller?.revision||'')) as {session:Session|null};
          if(closed||!navigator.onLine)return;
          if(session&&session.host!==host){
            if(local.snapshot().playing||local.snapshot().loading){again=true;return}
            if(controller?.host!==session.host){
              if(!session.queue)return;
              detach();controller=new RemotePlayer(session.host,session.label,session,notify,t=>latest.current.library.settings.allowExplicit!==false||!t.explicit);setRemote(controller);
            }else controller.receive(session);
            lastSeen=Date.now()-session.age;delay=1200;
          }else if(controller)detach();
        }
      }catch(error){
        const status=(error as {status?:number}).status;
        if(!closed&&status===409){
          local.pause();
          sent=undefined;active=false;setSharing(false);delay=300;
        }else{
          if(!closed&&controller&&Date.now()-lastSeen>=leaseMs)detach();
          if(!closed)setSharing(false);
          delay=status===404||status===401||status===413?30000:4000;
        }
      }finally{
        busy=false;
        if(!closed){schedule(again?80:delay);again=false}
      }
    }
    const unsubscribe=local.subscribe(()=>{
      const s=local.snapshot();
      if(s.queue!==prior.queue||s.playing!==prior.playing||s.index!==prior.index||
        s.repeat!==prior.repeat||distance(s.position,prior.position)>2)schedule(80);
      prior=s;
    });
    const clock=setInterval(()=>controller?.tick(),500);
    const wake=()=>schedule(0);
    const offline=()=>{if(controller)detach();setSharing(false)};
    window.addEventListener('offline',offline);
    window.addEventListener('online',wake);
    document.addEventListener('visibilitychange',wake);
    schedule(0);
    return ()=>{
      closed=true;clearTimeout(timer);clearInterval(clock);unsubscribe();
      window.removeEventListener('offline',offline);
      window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);
      detach();release();
    };
  },[user,disabled,local,notify]);
  return {player:remote??local,device:remote?.label,sharing,disabled,setDisabled};
}
