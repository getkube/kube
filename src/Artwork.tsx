import {useState} from 'react';
import {faMusic} from '@fortawesome/free-solid-svg-icons';
import {Glyph} from './Glyph';
import {artistImage} from './artist-images';
import type {Track} from './model';

export function artworkSources(track:Track,origin:string,large=false){
  const base=origin+'/vi/'+encodeURIComponent(track.videoId)+'/';
  const names=large?['maxresdefault','hqdefault','sddefault','mqdefault']:['mqdefault','hqdefault','sddefault'];
  const album=track.videoThumbnails.flatMap(t=>{
    const url=artistImage(t.url);
    return url?[url]:[];
  });
  return [...new Set([...album,...names.map(n=>base+n+'.jpg')])];
}

export function Artwork({sources}:{sources:string[]}){
  const [failed,setFailed]=useState<string[]>([]);
  const src=sources.find(url=>!failed.includes(url));
  if(!src)return <Glyph icon={faMusic} size={22}/>;
  const retry=()=>setFailed(old=>old.includes(src)?old:[...old,src]);
  return <img draggable={false} key={src} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={retry}
    onLoad={event=>{
      const img=event.currentTarget;
      // Missing high-resolution video thumbnails often return a 120x90 tile with HTTP 200.
      if(img.naturalWidth<=120&&img.naturalHeight<=90)retry();
    }}/>;
}
