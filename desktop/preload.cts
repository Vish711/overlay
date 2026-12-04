import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('overlayApp', {
  isDesktop: true,
  setClickThrough: function (on: boolean): void {
    ipcRenderer.send('overlay:click-through', on);
  },
  toggleOverlay: function (): Promise<boolean> {
    return ipcRenderer.invoke('overlay:toggle');
  }
});
