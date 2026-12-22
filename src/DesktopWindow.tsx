import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Minus, Square, Copy, X, GripHorizontal, Pin } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useApp } from './context';

const PinControl = createContext<ReactNode>(null);

export function WindowPinProvider({children}: {children: ReactNode}) {
  const {notify} = useApp();
  const [pinned, setPinned] = useState(false);
  const [pending, setPending] = useState(true);
  const [desktop] = useState(() => isTauri() ? getCurrentWindow() : window.kubeDesktop);
  useEffect(() => {
    if (!desktop?.isAlwaysOnTop) return;
    void desktop.isAlwaysOnTop().then(setPinned)
      .catch(() => notify('Could not read the window pin setting.'))
      .finally(() => setPending(false));
  }, [desktop, notify]);

  async function togglePin() {
    if (!desktop || pending) return;
    setPending(true);
    try {
      await desktop.setAlwaysOnTop(!pinned);
      setPinned(await desktop.isAlwaysOnTop());
    } catch {
      notify('Could not change Stay on top.');
    } finally {
      setPending(false);
    }
  }
  const pin = desktop?.setAlwaysOnTop && <button className="window-pin" aria-label="Stay on top"
    aria-pressed={pinned} disabled={pending} title={pinned ? 'Unpin window' : 'Stay on top'}
    onClick={togglePin}><Pin size={16} fill={pinned ? 'currentColor' : 'none'} /></button>;
  return <PinControl.Provider value={pin}>{children}</PinControl.Provider>;
}

export function DesktopWindow() {
  const pin = useContext(PinControl);
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    const sync = () => { void win.isMaximized().then(setMaximized); };
    sync();
    const off = win.onResized(sync);
    return () => { void off.then(remove => remove()); };
  }, []);
  if (!isTauri()) return pin ? <div className="window-controls pin-only">{pin}</div> : null;
  const win = getCurrentWindow();
  return <div className="window-controls" role="group" aria-label="Window controls">
    <div data-tauri-drag-region className="window-grip" title="Drag to move window"><GripHorizontal size={18} /></div>
    {pin}
    <button aria-label="Minimize window" title="Minimize" onClick={() => void win.minimize()}><Minus size={15} /></button>
    <button aria-label={maximized ? 'Restore window' : 'Maximize window'} title={maximized ? 'Restore' : 'Maximize'} onClick={() => void win.toggleMaximize()}>{maximized ? <Copy size={14} /> : <Square size={13} />}</button>
    <button aria-label="Close window" title="Close" onClick={() => void win.close()}><X size={16} /></button>
  </div>;
}
