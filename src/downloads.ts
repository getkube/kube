import { Capacitor } from '@capacitor/core';
import { isTauri, invoke } from '@tauri-apps/api/core';
import { Invidious } from './api';
import { audioFormats } from './audio-quality';
import { NativePlayer } from './native';
import { uniqueTracks, type Settings, type Track } from './model';

const formats:Record<string,string>={
  'audio/mp4':'m4a','audio/webm':'webm','audio/ogg':'ogg','audio/mpeg':'mp3',
  'audio/wav':'wav','audio/x-wav':'wav','audio/aac':'aac','audio/flac':'flac',
};
const limit=150*1024*1024;
const native=()=>Capacitor.isNativePlatform();
type Saved={track:Track;type:string;size:number;at:number};
type Progress={done:number;total:number;failed:number;title:string};
type Snapshot={items:Map<string,Saved>;progress?:Progress;pending:Set<string>;message:string;export?:{name:string;write:()=>Promise<void>}};
let state:Snapshot={items:new Map(),pending:new Set(),message:''};
const listeners=new Set<()=>void>();
function publish(patch:Partial<Snapshot>){
  state={...state,...patch};listeners.forEach(fn=>fn());
}
let database:Promise<IDBDatabase>|undefined;
function open(){
  return database??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('kube-downloads',1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('tracks');
      request.result.createObjectStore('audio');
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}
async function store(id:string,item?:Saved,audio?:Blob){
  const db=await open();
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(['audio','tracks'],'readwrite');
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    if(item)tx.objectStore('tracks').put(item,id);else tx.objectStore('tracks').delete(id);
    if(audio)tx.objectStore('audio').put(audio,id);else tx.objectStore('audio').delete(id);
  });
  const items=new Map(state.items);
  if(item)items.set(id,item);else items.delete(id);
  publish({items});
}
function read<T>(request:IDBRequest<T>){
  return new Promise<T>((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
async function restore(){
  const db=await open();
  const saved:Saved[]=await read(db.transaction('tracks').objectStore('tracks').getAll());
  publish({items:new Map(saved.map(s=>[s.track.videoId,s]))});
}
const ready=typeof indexedDB==='undefined'?Promise.resolve():restore().catch(()=>publish({message:'Offline storage is unavailable.'}));
async function audioBlob(id:string):Promise<Blob|undefined>{
  return read((await open()).transaction('audio').objectStore('audio').get(id));
}
export async function offlineAudio(id:string){
  if(typeof indexedDB==='undefined')return;
  await ready;
  if(!state.items.has(id))return;
  if(native()){
    if((await NativePlayer.hasDownload({id})).exists)return 'offline:'+id;
  }else{
    const audio=await audioBlob(id);
    if(audio?.size)return URL.createObjectURL(audio);
  }
  await store(id);
}
export function fileName(track:Track,type:string){
  const name=(track.author+' - '+track.title).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').trim().slice(0,100);
  return (name||track.videoId)+'.'+formats[type];
}
// Only display known failure categories. Native errors may contain signed URLs.
export function downloadFailure(error:unknown){
  const code=error instanceof Error?error.message:String(error);
  const status=/^Download HTTP (\d{3})$/.exec(code)?.[1];
  if(status==='429')return 'The server is limiting downloads. Try again later.';
  if(status==='401'||status==='403')return 'The server denied the download (HTTP '+status+'). Playback may still work.';
  if(status)return 'The download server returned HTTP '+status+'.';
  if(code==='Incomplete audio'||code==='Empty track')return 'Only part of the audio file arrived. Nothing was saved.';
  if(code==='Not audio')return 'The server returned a different file instead of audio.';
  if(code==='Track exceeds 150 MB')return 'This track exceeds the 150 MB download limit.';
  if(code==='Unexpected stream redirect'||code==='Invalid stream redirect')return 'The download redirected outside the allowed audio location.';
  if(error instanceof DOMException&&error.name==='TimeoutError')return 'The audio download timed out.';
  return 'The download could not connect to the audio server. Playback may still work.';
}

async function fetchAudio(url:string, type:string,signal:AbortSignal){
  if(isTauri()){
    const bytes=await invoke<ArrayBuffer>('download_audio',{input:url});
    return new Blob([bytes],{type});
  }
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
  const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  let size=Number(response.headers.get('content-length'));
  if(response.status===206){
    const range=/^bytes 0-(\d+)\/(\d+)$/.exec(response.headers.get('content-range')??'');
    if(!range||Number(range[1])+1!==Number(range[2]))throw Error('Incomplete audio');
    size=Number(range[2]);
  }else if(response.status!==200)throw Error('Download HTTP '+response.status);
  if(!response.body)throw Error('Empty track');
  if(size>limit)throw Error('Track exceeds 150 MB');
  if(!(mime?.startsWith('audio/')||mime==='application/octet-stream'))throw Error('Not audio');
  const reader=response.body.getReader(),parts:BlobPart[]=[];
  let length=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.length;
    if(length>limit){await reader.cancel();throw Error('Track exceeds 150 MB')}
    parts.push(value);
  }
  if(!length||size&&length!==size)throw Error('Incomplete audio');
  return new Blob(parts,{type});
}
async function acquire(track:Track,settings:Settings,signal:AbortSignal,temporary=false){
  const api=new Invidious(settings),id=track.videoId;
  const detail=await api.video(id,signal,track);
  const audio=new Audio();
  const options=audioFormats(detail.formats,settings.audioQuality,t=>native()||!!audio.canPlayType(t));
  const attempted=new Set<string>();
  let failure:string|undefined;
  for(const f of options.slice(0,4)){
    const type=f.type.split(';')[0].trim().toLowerCase();
    if(!formats[type])continue;
    for(const resolved of [f.url,undefined]){
      signal.throwIfAborted();
      const url=api.stream(id,f.itag,resolved);
      if(attempted.has(url))continue;
      attempted.add(url);
      try{
        if(native()){
          const {size}=await NativePlayer.downloadAudio({url,id,temporary});
          return {size,type,audio:undefined};
        }
        const blob=await fetchAudio(url,type,AbortSignal.any([signal,AbortSignal.timeout(120000)]));
        return {size:blob.size,type,audio:blob};
      }catch(error){
        signal.throwIfAborted();
        // Preserve the original failure if the fallback resolver also fails.
        failure??=native()?'Android could not save this track. Check available storage and your connection.':downloadFailure(error);
      }
    }
  }
  throw Error(failure??'This track has no supported audio format for offline playback.');
}

let batch:AbortController|undefined;
export async function downloadTracks(tracks:Track[],settings:Settings){
  await ready;
  if(batch)throw Error('A download is already running. See Downloads for progress.');
  const remaining=uniqueTracks(tracks).filter(t=>!state.items.has(t.videoId));
  if(!remaining.length)return 'Already downloaded';
  const controller=batch=new AbortController();
  let done=0,failed=0,message='';
  try{
    const pending=new Set(remaining.map(t=>t.videoId));
    for(const track of remaining){
      if(controller.signal.aborted)break;
      publish({pending:new Set(pending),progress:{done,failed,total:remaining.length,title:track.title},message:''});
      try{
        const {audio,type,size}=await acquire(track,settings,controller.signal);
        await store(track.videoId,{track,type,size,at:Date.now()},audio);
        done++;
      }catch(e){
        if(controller.signal.aborted)break;
        failed++;
        message=e instanceof Error?e.message:'Could not download this track.';
        if(e instanceof DOMException&&e.name==='QuotaExceededError'){message='Not enough storage. Remove some downloads.';break}
      }
      pending.delete(track.videoId);
    }
    if(controller.signal.aborted)message='Cancelled. '+done+' tracks saved.';
    else if(remaining.length>1)message=done+' of '+remaining.length+' tracks downloaded.'+(failed?' '+message:'');
    else if(done)message='Downloaded for offline playback';
    return message;
  }finally{
    batch=undefined;publish({pending:new Set(),progress:undefined,message});
  }
}
export const downloads={
  closeExport:()=>publish({export:undefined}),
  snapshot:()=>state,
  subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}},
  cancel:()=>batch?.abort(),
  async remove(id:string){
    if(native())await NativePlayer.deleteDownload({id});
    await store(id);publish({message:'Download removed'});
  },
};

type FilePicker=(options:{suggestedName:string})=>Promise<{createWritable():Promise<FileSystemWritableFileStream>}>;
export async function saveToFiles(track:Track,settings:Settings){
  const id=track.videoId, saved=state.items.get(id);
  const picker=(window as Window & {showSaveFilePicker?:FilePicker}).showSaveFilePicker;
  const controller=new AbortController();
  let type=saved?.type,blob:Blob|undefined;
  if(!saved){
    const data=await acquire(track,settings,controller.signal,true);
    type=data.type;blob=data.audio;
  }
  if(!type||!formats[type])throw Error('Unsupported audio format.');
  const name=fileName(track,type);
  if(native())return NativePlayer.exportAudio({id,name,type,temporary:!saved});
  if(isTauri()){
    const bytes=blob??await audioBlob(id);
    if(!bytes)throw Error('Download unavailable.');
    return invoke<void>('export_audio',new Uint8Array(await bytes.arrayBuffer()),{headers:{'x-kube-name':encodeURIComponent(name)}});
  }
  // Browsers require a fresh user gesture for the system save dialog.
  const write=async()=>{
    const handle=picker?await picker.call(window,{suggestedName:name}):undefined;
    const data=blob??await audioBlob(id);
    if(!data)throw Error('Download unavailable.');
    if(handle){
      const writer=await handle.createWritable();
      try{await writer.write(data);await writer.close()}catch(e){await writer.abort().catch(()=>{});throw e}
    }else{
      const link=document.createElement('a');link.download=name;link.href=URL.createObjectURL(data);
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    }
  };
  if(!saved&&picker){publish({export:{name,write}});return}
  await write();
}
