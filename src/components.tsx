import {MiniLauncher,MiniShortcut} from './MiniPlayer';
import {SongActions,useSongPress} from './SongActions';
import {Glyph,Rating} from './Glyph';
import {faSliders} from '@fortawesome/free-solid-svg-icons';
import { useDownloads } from './Offline';
import { CheckCircle2 } from 'lucide-react';
import { ArtistLinks } from './ArtistLinks';

import { useState, useSyncExternalStore, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { Heart, Play, MoreHorizontal, Ban, X, Music2, Pause, SkipBack, SkipForward, Repeat, Repeat1, Shuffle, Volume2, ListMusic } from 'lucide-react';
import { useApp } from './context';
import {Artwork,artworkSources} from './Artwork';
import { duration, type Track } from './model';

export function IconButton({ label, children, onClick, active = false, disabled = false, className = '' }: { label: string; children: ReactNode; onClick: () => void; active?: boolean; disabled?: boolean; className?: string }) {
  return <button className={`icon-button ${active ? 'active' : ''} ${className}`} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}>{children}</button>;
}
export function Cover({ track, large = false, square = false, press }: {press?:HTMLAttributes<HTMLElement>; track: Track; large?: boolean; square?: boolean }) {
  const {library}=useApp();
  return <div {...press} className={large?'cover large':'cover'}><Artwork key={track.videoId+library.settings.instance} sources={artworkSources(track,library.settings.instance,large||square)}/></div>;
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon"><Music2 size={28} /></div><h3>{title}</h3><p>{children}</p></div>;
}
export function Loading() { return <div className="loading" role="status"><span className="spinner" /> Loading music…</div>; }
export function Failure({ message, retry }: { message: string; retry?: () => void }) { return <div className="failure" role="alert"><strong>Something interrupted the music</strong><p>{message}</p>{retry && <button onClick={retry}>Try again</button>}</div>; }
export function TrackRow({ track, list, index, reason, onArtist, onAdd, onRadio }: { track: Track; list: Track[]; index: number; reason?: string; onArtist: (track: Track) => void; onAdd: (track: Track) => void; onRadio: (track: Track) => void }) {
  const { player, library, like } = useApp(); const state = useSyncExternalStore(player.subscribe, player.snapshot);
  const [menu, setMenu] = useState(false);
  const {items}=useDownloads();
  const press=useSongPress(()=>setMenu(true));
  const selected = player.current()?.videoId === track.videoId;
  return <div {...press} className={`track-row ${selected ? 'selected' : ''}`}>
    <button className="row-play" onClick={() => selected ? player.toggle() : void player.play(track, list)} aria-label={`Play ${track.title}`}>{selected && state.playing ? <Pause size={16} /> : <><span>{String(index + 1).padStart(2, '0')}</span><Play size={16} /></>}</button>
    <Cover track={track} />
    <div className="track-copy"><button className="track-title" onClick={() => void player.play(track, list)}><Rating track={track}/>{track.title}</button><ArtistLinks track={track} onArtist={artist=>onArtist({...track,...artist})}/></div>
    {reason && <span className="track-reason">{reason}</span>}
    <span className="duration">{items.has(track.videoId)&&<CheckCircle2 aria-label="Downloaded" size={14}/>} {duration(track.lengthSeconds)}</span>
    <IconButton label={library.liked.some(t => t.videoId === track.videoId) ? `Unlike ${track.title}` : `Like ${track.title}`} onClick={() => like(track)} active={library.liked.some(t => t.videoId === track.videoId)}><Heart size={17} /></IconButton>
    <div className="menu-wrap"><IconButton label={`Options for ${track.title}`} onClick={() => setMenu(!menu)}><MoreHorizontal size={19} /></IconButton>{menu && <Modal title={track.title} close={()=>setMenu(false)}><SongActions track={track} onAdd={onAdd} onRadio={onRadio} close={()=>setMenu(false)}/></Modal>}</div>
  </div>;
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  // Native dialog provides focus containment, Escape handling, and a modal accessibility tree.
  return <dialog aria-label={title} ref={node => { if (node && !node.open) node.showModal(); }} onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}><div className="modal-heading"><h2>{title}</h2><IconButton label="Close dialog" onClick={close}><X /></IconButton></div>{children}</dialog>;
}
export function PlayerBar({ openQueue, openPlayer, onAdd, onArtist }: { onArtist:(track:Track)=>void; onAdd:(track:Track)=>void; openQueue: () => void; openPlayer: () => void }) {
  const { player, library, update, like, hide, connection } = useApp(); const state = useSyncExternalStore(player.subscribe, player.snapshot); const track = player.current();
  const [options, setOptions] = useState(false);
  const press=useSongPress(()=>setOptions(true));
  const [qualityOpen, setQualityOpen] = useState(false);
  return <footer className="player-bar" aria-label="Music player" onClick={event => { if (track && !(event.target as HTMLElement).closest('button,input,dialog')) openPlayer(); }}>
    <div {...press} className="now-playing"><button className="cover-open" aria-label="Expand now playing" onClick={openPlayer} disabled={!track}>{track?<Cover track={track}/>:<div className="cover"><Music2/></div>}</button><div className="now-copy"><button className="now-title-button" onClick={openPlayer} disabled={!track} title={track?.title}>{track&&<Rating track={track}/>}{track?.title||'Nothing playing'}</button>{connection.device?<span>On {connection.device}</span>:state.loading?<span role="status">Buffering {Math.min(state.buffered,state.bufferTarget).toFixed(1)} / {state.bufferTarget}s</span>:<>{track?<ArtistLinks className="playing-artist" track={track} onArtist={artist=>onArtist({...track,...artist})}/>:<span>Select a track to play</span>}</>}</div>{track&&<><IconButton label="Like current track" active={library.liked.some(t=>t.videoId===track.videoId)} onClick={()=>like(track)}><Heart size={18}/></IconButton><IconButton className="player-dislike" label="Dislike current track" onClick={()=>hide(track)}><Ban size={18}/></IconButton></>}</div>
    <div className="transport"><div className="transport-buttons"><IconButton label="Shuffle upcoming tracks" disabled={!track} onClick={() => player.shuffle()}><Shuffle size={17} /></IconButton><IconButton label="Previous track" disabled={!track} onClick={() => void player.previous()}><SkipBack size={20} /></IconButton><IconButton label={state.loading ? 'Pause buffering' : state.playing ? 'Pause' : 'Play'} disabled={!track} className="primary-play" onClick={() => player.toggle()}>{state.loading ? <span className="spinner" /> : state.playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</IconButton><IconButton label="Next track" disabled={!track} onClick={() => void player.next()}><SkipForward size={20} /></IconButton><IconButton label={`Repeat: ${state.repeat}`} active={state.repeat !== 'off'} disabled={!track} onClick={() => player.repeat()}>{state.repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}</IconButton></div><div className="seek"><span>{duration(state.position)}</span><input aria-label="Playback position" style={{'--progress': `${state.duration ? Math.min(100,state.position/state.duration*100) : 0}%`} as CSSProperties} type="range" min="0" max={state.duration || 1} step="0.1" value={Math.min(state.position, state.duration || 1)} disabled={!track} onChange={e => player.seek(Number(e.target.value))} /><span>{duration(state.duration)}</span></div></div>
    <div className="player-extras"><Volume2 size={18} /><input aria-label="Volume" type="range" min="0" max="1" step="0.01" value={state.volume??library.settings.volume} onChange={e => { const volume = Number(e.target.value); player.volume(volume); if(!connection.device)update(old => ({ ...old, settings: { ...old.settings, volume } })); }} /><MiniLauncher/><IconButton label="Open queue" onClick={openQueue}><ListMusic size={21} /></IconButton><button className="icon-button" aria-label="Player options" aria-haspopup="menu" aria-expanded={options} onClick={() => setOptions(!options)}><MoreHorizontal size={21}/></button></div>
    {options && <Modal title="Player options" close={()=>setOptions(false)}>
      {track?<SongActions track={track} onAdd={onAdd} close={()=>setOptions(false)}>
        <MiniShortcut close={()=>setOptions(false)}/>
        <button role="menuitem" onClick={()=>{setOptions(false);setQualityOpen(true)}}><Glyph icon={faSliders}/>Audio quality</button>
      </SongActions>:<div className="song-actions" role="menu"><div role="group"><MiniShortcut close={()=>setOptions(false)}/><button role="menuitem" onClick={()=>{setOptions(false);setQualityOpen(true)}}><Glyph icon={faSliders}/> Audio quality</button></div></div>}
    </Modal>}
    {qualityOpen && <Modal title="Audio quality" close={() => setQualityOpen(false)}><p>Streaming through your selected Invidious instance. Higher quality uses more data.</p><div className="quality-options" role="radiogroup" aria-label="Audio quality">
      {([{id:'high',title:'High',detail:'Best available stream'},{id:'normal',title:'Normal',detail:'Up to approximately 128 kbps'},{id:'low',title:'Low',detail:'Up to approximately 64 kbps'}] as const).map(option => <label key={option.id}><input type="radio" name="audio-quality" value={option.id} checked={(state.audioQuality??library.settings.audioQuality) === option.id} onChange={() => { if(!connection.device)update(old => ({ ...old, settings: { ...old.settings, audioQuality: option.id } })); void player.reloadQuality(option.id); }}/><span><strong>{option.title}</strong><small>{option.detail}</small></span></label>)}
    </div><p className="quality-current">Current stream: {state.qualityLabel}</p><p className="help">Playback waits for ten seconds of audio, or the remaining duration of a shorter track, then continues buffering ahead. Available quality depends on the source.</p></Modal>}
  </footer>;
}
