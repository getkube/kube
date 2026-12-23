import {isTauri} from '@tauri-apps/api/core';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {MiniWindow} from './MiniPlayer';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { loadLibrary } from './storage';
import { AppProvider } from './context';
import { App } from './App';
import { WindowPinProvider } from './DesktopWindow';
import './styles.css';
import './app-layout.css';
import './mobile.css';
import './library-features.css';
import './polish.css';
import './player-refinements.css';
import './dropdowns.css';
import './safe-area.css';
import './material.css';
import './responsive-player.css';
import './offline.css';
import './refinements.css';

if (import.meta.env.PROD && location.origin==='https://kube.jamesd.uk' && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/offline-worker.js').catch(()=>{});
}
class Boundary extends React.Component<{ children: React.ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  render() { return this.state.error ? <main className="fatal"><h1>Kube couldn’t display this screen.</h1><p>Your saved library has been kept.</p><button onClick={() => location.reload()}>Reload app</button></main> : this.props.children; }
}
if((location.hash==='#mini' && location.protocol==='kube:') || (isTauri() && getCurrentWindow().label==='mini')){
  createRoot(document.getElementById('root')!).render(<MiniWindow/>);
}else{
  const { library, warning } = await loadLibrary();
  createRoot(document.getElementById('root')!).render(<Boundary><AppProvider initial={library} warning={warning}><WindowPinProvider><App /></WindowPinProvider></AppProvider></Boundary>);
}
