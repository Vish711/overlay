import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('overlayApp', {
  isDesktop: true,
  setClickThrough: function (on: boolean): void {
    ipcRenderer.send('overlay:click-through', on);
  },
  toggleOverlay: function (): Promise<boolean> {
    return ipcRenderer.invoke('overlay:toggle');
  },
  setEditMode: function (mode: string): void {
    ipcRenderer.send('overlay:edit', mode);
  },
  onEditMode: function (callback: (mode: string) => void): void {
    ipcRenderer.on('overlay:mode', function (_event, mode: string) {
      callback(mode);
    });
  }
});
