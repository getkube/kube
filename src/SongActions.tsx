import {useEffect,useRef,type HTMLAttributes,type ReactNode} from 'react';
import {faForwardStep,faList,faCirclePlus,faRadio,faBan,faCalendarDay,faCalendarWeek} from '@fortawesome/free-solid-svg-icons';
import {Glyph} from './Glyph';
import {useApp} from './context';
import type {Track} from './model';
import {DownloadActions} from './Offline';
import {TasteActions} from './TasteActions';

export function useSongPress(open:()=>void):HTMLAttributes<HTMLElement>{
  const hold=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const origin=useRef([0,0]);
  const suppress=useRef(false);
  const cancel=()=>clearTimeout(hold.current);
  useEffect(()=>cancel,[]);
  return {
    onContextMenuCapture:e=>{
      if((e.target as Element).closest('dialog:not(.now-playing-screen)'))return;
      e.preventDefault();e.stopPropagation();cancel();open();
    },
    onPointerDown:e=>{
      if((e.target as Element).closest('dialog:not(.now-playing-screen),.queue-grip'))return;
      cancel();suppress.current=false;
      if(e.pointerType==='mouse'||!e.isPrimary)return;
      origin.current=[e.clientX,e.clientY];
      hold.current=setTimeout(()=>{suppress.current=true;open()},500);
    },
    onPointerMove:e=>{if(Math.hypot(e.clientX-origin.current[0],e.clientY-origin.current[1])>10)cancel()},
    onPointerUp:cancel,onPointerCancel:cancel,
    onClickCapture:e=>{
      if(suppress.current&&!(e.target as Element).closest('dialog:not(.now-playing-screen)')){
        suppress.current=false;e.preventDefault();e.stopPropagation();
      }
    },
  };
}

type Props={track:Track;close:()=>void;onAdd:(t:Track)=>void;onRadio?:(t:Track)=>void;children?:ReactNode};
export function SongActions({track,close,onAdd,onRadio,children}:Props){
  const {library,update,notify,player,hide}=useApp();
  const blocked=track.explicit&&library.settings.allowExplicit===false;
  function snooze(week:boolean){
    const end=new Date();
    if(week)end.setDate(end.getDate()+7);else end.setHours(24,0,0,0);
    update(old=>{
      const hiddenUntil=Object.fromEntries(Object.entries(old.settings.hiddenUntil??{}).filter(([,until])=>until>Date.now()));
      hiddenUntil[track.videoId]=end.getTime();
      return {...old,settings:{...old.settings,hiddenUntil}};
    });
    notify(week?'Hidden for a week':'Hidden until tomorrow');close();
  }
  return <div className="song-actions" role="menu" aria-label={track.title}>
    <div role="group" className="song-shortcuts" aria-label="Quick actions">
      <button role="menuitem" disabled={blocked} onClick={()=>{player.playNext(track);close();notify('Playing next')}}><Glyph icon={faForwardStep} size={24}/><span>Play next</span></button>
      <button role="menuitem" disabled={blocked} onClick={()=>{player.enqueue(track);close();notify('Added to queue')}}><Glyph icon={faList} size={24}/><span>Add to queue</span></button>
      <button role="menuitem" onClick={()=>{hide(track);close()}}><Glyph icon={faBan} size={24}/><span>Not interested</span></button>
    </div>
    <div role="group" aria-label="Library">
      <button role="menuitem" onClick={()=>{close();onAdd(track)}}><Glyph icon={faCirclePlus}/>Add to playlist</button>
      {onRadio&&<button role="menuitem" disabled={blocked} onClick={()=>{close();onRadio(track)}}><Glyph icon={faRadio}/>Start track radio</button>}
      {children}
    </div>
    <div role="group" aria-label="Files"><DownloadActions track={track} close={close}/></div>
    <div role="group" aria-label="Recommendations">
      <button role="menuitem" onClick={()=>snooze(false)}><Glyph icon={faCalendarDay}/>Hide for today</button>
      <button role="menuitem" onClick={()=>snooze(true)}><Glyph icon={faCalendarWeek}/>Hide for a week</button>
    </div>
    <div role="group" aria-label="Listening preferences"><TasteActions track={track} close={close}/></div>
  </div>;
}
