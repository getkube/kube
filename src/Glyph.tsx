import {catalogExplicit} from './catalog';
import type {IconDefinition} from '@fortawesome/free-solid-svg-icons';
import type {Track} from './model';

// Font Awesome Free by Fonticons, Inc. See public/fontawesome-license.txt.
export function Glyph({icon,size=17}:{icon:IconDefinition;size?:number}){
  const [width,height,,,path]=icon.icon;
  return <svg aria-hidden="true" width={size} height={size} viewBox={`0 0 ${width} ${height}`} fill="currentColor">
    <path d={Array.isArray(path)?path.join(' '):path}/>
  </svg>;
}
export function Rating({track}:{track:Track}){
  return track.explicit||catalogExplicit(track.videoId)?<span className="explicit-badge" role="img" aria-label="Explicit" title="Explicit">E</span>:null;
}
