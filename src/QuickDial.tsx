import {useState} from 'react';
import {Cover,Modal} from './components';
import {useApp} from './context';
import {Rating} from './Glyph';
import {SongActions,useSongPress} from './SongActions';
import type {Track} from './model';

type Props={tracks:Track[];onAdd:(t:Track)=>void;onRadio:(t:Track)=>void};
function Tile({track,tracks,onAdd,onRadio}:Props & {track:Track}){
  const {player}=useApp();
  const [menu,setMenu]=useState(false);
  const press=useSongPress(()=>setMenu(true));
  return <div className="dial-tile">
    <button {...press} className="quick-dial-card" aria-label={`Play ${track.title} by ${track.author}`}
      onClick={()=>void player.play(track,tracks)}>
      <Cover track={track}/><span className="dial-info"><strong><Rating track={track}/>{track.title}</strong><small>{track.author}</small></span>
    </button>
    {menu&&<Modal title={track.title} close={()=>setMenu(false)}><SongActions track={track} close={()=>setMenu(false)} onAdd={onAdd} onRadio={onRadio}/></Modal>}
  </div>;
}
export function QuickDial(props:Props){
  if(!props.tracks.length)return null;
  return <section className="quick-dial" aria-label="Quick Dial"><h2>Quick Dial</h2>
    <div className="quick-dial-grid">{props.tracks.map(track=><Tile key={track.videoId} {...props} track={track}/>)}</div>
  </section>;
}
