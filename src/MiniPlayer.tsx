import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {invoke,isTauri} from '@tauri-apps/api/core';
import {faWindowRestore,faBackwardStep,faForwardStep,faPause,faPlay} from '@fortawesome/free-solid-svg-icons';
import {Artwork,artworkSources} from './Artwork';
import {duration} from './model';
import {useApp} from './context';
import {Glyph} from './Glyph';

type Snapshot={title:string;artist:string;art:string[];playing:boolean;position:number;length:number;explicit?:boolean};
type Command='previous'|'next'|'toggle'|number;
const channelName='kube-mini-player';
const pip=(window as Window & {documentPictureInPicture?:{requestWindow:(options:{width:number;height:number})=>Promise<Window>}}).documentPictureInPicture;

function Controls({state,send}:{state?:Snapshot;send:(cmd:Command)=>void}){
  const playing=state?.playing;
  return <div className="mini-surface">
    <div className="mini-art"><Artwork key={state?.art[0]} sources={state?.art??[]}/></div>
    <div className="mini-title"><strong>{state?.explicit&&<span className="explicit-badge" aria-label="Explicit">E</span>}{state?.title||'Nothing playing'}</strong><small>{state?.artist||'Select a song in Kube'}</small></div>
    <div className="mini-controls">
      <button aria-label="Previous track" disabled={!state?.title} onClick={()=>send('previous')}><Glyph icon={faBackwardStep}/></button>
      <button aria-label={playing?'Pause':'Play'} disabled={!state?.title} onClick={()=>send('toggle')}><Glyph icon={playing?faPause:faPlay}/></button>
      <button aria-label="Next track" disabled={!state?.title} onClick={()=>send('next')}><Glyph icon={faForwardStep}/></button>
    </div>
    <div className="mini-seek"><span>{duration(state?.position??0)}</span>
      <input aria-label="Playback position" type="range" style={{"--progress":(state?.length?100*state.position/state.length:0)+"%"} as React.CSSProperties} min="0" max={state?.length||1} step="0.1" value={state?.position??0}
        disabled={!state?.length} onChange={e=>send(Number(e.target.value))}/>
      <span>{duration(state?.length??0)}</span></div>
  </div>;
}

// The child has no library provider, account session or audio element.
export function MiniWindow(){
  const [state,setState]=useState<Snapshot>();
  const [link]=useState(()=>new BroadcastChannel(channelName));
  useEffect(()=>{
    document.title='Kube mini player';
    link.onmessage=e=>setState(e.data);
    link.postMessage('ready');
    return ()=>link.close();
  },[link]);
  return <Controls state={state} send={cmd=>link.postMessage(cmd)}/>;
}

export function MiniShortcut({close}:{close:()=>void}){
  if(!isTauri()&&!window.kubeDesktop?.openMini&&!pip)return null;
  return <button role="menuitem" onClick={()=>{
    window.dispatchEvent(new Event('kube-open-mini'));
    close();
  }}><Glyph icon={faWindowRestore}/>Open mini player</button>;
}

export function MiniLauncher(){
  const {player,library,notify}=useApp();
  const playback=useSyncExternalStore(player.subscribe,player.snapshot);
  const [child,setChild]=useState<Window>();
  const native=isTauri()||!!window.kubeDesktop?.openMini;
  const link=useRef<BroadcastChannel|undefined>(undefined);
  const track=player.current();
  const state:Snapshot={title:track?.title??'',artist:track?.author??'',explicit:track?.explicit,
    art:track?artworkSources(track,library.settings.instance,true):[],playing:playback.playing||playback.loading,
    position:playback.position,length:playback.duration};
  function send(cmd:Command){
    if(typeof cmd==='number'&&Number.isFinite(cmd))player.seek(cmd);
    if(cmd==='previous'||cmd==='next'||cmd==='toggle')void player[cmd]();
  }
  const latest=useRef({state,send});latest.current={state,send};
  useEffect(()=>{
    if(!native)return;
    const port=link.current=new BroadcastChannel(channelName);
    port.onmessage=e=>{
      if(e.data==='ready')port.postMessage(latest.current.state);
      else latest.current.send(e.data);
    };
    return ()=>{port.close();link.current=undefined};
  },[native]);
  useEffect(()=>{link.current?.postMessage(latest.current.state)},[playback,player]);
  async function open(){
    try{
      if(isTauri())return await invoke('open_mini');
      if(window.kubeDesktop?.openMini)return await window.kubeDesktop.openMini();
      if(child&&!child.closed)return child.focus();
      if(!pip)return;
      const win=await pip.requestWindow({width:400,height:132});
      document.querySelectorAll('link[rel="stylesheet"],style').forEach(node=>win.document.head.append(node.cloneNode(true)));
      win.document.title='Kube mini player';
      win.addEventListener('pagehide',()=>setChild(undefined),{once:true});
      setChild(win);
    }catch{notify('Could not open the mini player. Try again from the main window.')}
  }
  useEffect(()=>{
    const launch=()=>void open();
    function key(event:KeyboardEvent){
      if((event.ctrlKey||event.metaKey)&&event.shiftKey&&event.code==='KeyM'){
        event.preventDefault();if(!event.repeat)launch();
      }
    }
    if(!native&&!pip)return;
    window.addEventListener('kube-open-mini',launch);
    window.addEventListener('keydown',key);
    return ()=>{
      window.removeEventListener('kube-open-mini',launch);
      window.removeEventListener('keydown',key);
    };
  },[native,child]);
  if(!native&&!pip)return null;
  return <><button className="icon-button mini-launch" aria-label="Open mini player" title="Open mini player (Ctrl+Shift+M)" aria-keyshortcuts="Control+Shift+M Meta+Shift+M" onClick={()=>void open()}><Glyph icon={faWindowRestore}/><span>Mini player</span></button>
    {child&&createPortal(<Controls state={state} send={send}/>,child.document.body)}</>;
}
