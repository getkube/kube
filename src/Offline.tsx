import {Glyph} from './Glyph';
import {faDownload,faTrashCan,faFileArrowDown} from '@fortawesome/free-solid-svg-icons';
import { useSyncExternalStore } from 'react';
import { Download, Check, MonitorSpeaker, HardDrive } from 'lucide-react';
import { useApp } from './context';
import { Modal } from './components';
import { type Track, uniqueTracks } from './model';
import { downloads, downloadTracks, saveToFiles } from './downloads';

export const useDownloads=()=>useSyncExternalStore(downloads.subscribe,downloads.snapshot);

function errorMessage(e:unknown) {
  if(e instanceof DOMException&&e.name==='AbortError')return 'Save cancelled';
  return e instanceof Error?e.message:'Could not save audio. Check the available space and try again.';
}
export function DownloadActions({track,close}:{track:Track;close:()=>void}) {
  const {library,notify}=useApp();
  const {pending,items}=useDownloads();
  const saved=items.has(track.videoId);
  function download(){
    close();
    if(saved){
      void downloads.remove(track.videoId).then(()=>notify('Download removed')).catch(e=>notify(errorMessage(e)));
    }else{
      notify('Downloading '+track.title);
      void downloadTracks([track],library.settings).then(notify).catch(e=>notify(errorMessage(e)));
    }
  }
  return <>
    <button role="menuitem" disabled={pending.has(track.videoId)} onClick={download}>
      <Glyph icon={saved?faTrashCan:faDownload}/>
      {saved?'Remove download':pending.has(track.videoId)?'Downloading…':'Download'}
    </button>
    <button role="menuitem" onClick={()=>{
      close();
      if(!saved)notify('Preparing audio file…');
      void saveToFiles(track,library.settings).catch(e=>notify(errorMessage(e)));
    }}><Glyph icon={faFileArrowDown}/> Save to files</button>
  </>;
}

export function ExportDialog(){
  const {export:job}=useDownloads();
  const {notify}=useApp();
  return job?<Modal title="Save audio file" close={downloads.closeExport}>
    <p className="export-name">{job.name}</p>
    <button className="primary" onClick={()=>{
      downloads.closeExport();
      void job.write().catch(e=>notify(errorMessage(e)));
    }}>Choose destination</button>
  </Modal>:null;
}

export function DownloadPlaylist({tracks}:{tracks:Track[]}){
  const {library,notify}=useApp();
  const {items,progress}=useDownloads();
  const unique=uniqueTracks(tracks),left=unique.filter(t=>!items.has(t.videoId)).length;
  if(!unique.length)return null;
  return <button disabled={!left||!!progress} onClick={()=>{
    void downloadTracks(unique,library.settings).then(notify).catch(e=>notify(errorMessage(e)));
  }}>
    {left?<Download size={16}/>:<Check size={16}/>}
    {left?left===unique.length?'Download playlist':'Download remaining ('+left+')':'Downloaded'}
  </button>;
}

export function DownloadStatus(){
  const {progress,message,items}=useDownloads();
  const bytes=Array.from(items.values()).reduce((sum,item)=>sum+item.size,0);
  return <section className="downloads-status">
    <div><HardDrive size={18}/> {items.size} saved · {(bytes/1048576).toFixed(1)} MB</div>
    {progress?<div role="status"><progress value={progress.done+progress.failed} max={progress.total}/>
      <span>{progress.done+progress.failed+1} of {progress.total} · {progress.title}</span>
      <button onClick={downloads.cancel}>Cancel</button></div>:message&&<p role="status">{message}</p>}
  </section>;
}

export function DeviceStatus(){
  const {connection}=useApp();
  if(!connection.device&&!connection.sharing)return null;
  return <div className="device-status">
    <MonitorSpeaker size={17}/>
    <span>{connection.device?'Controlling '+connection.device:'Playing on this device'}</span>
    {connection.device&&<input aria-label="Remote volume" type="range" min="0" max="1" step="0.01"
      value={connection.player.snapshot().volume??1} onChange={event=>connection.player.volume(Number(event.target.value))}/>}
    <button onClick={()=>connection.setDisabled(true)}>{connection.device?'Disconnect':'Stop sharing'}</button>
  </div>;
}
