import { contextBridge, ipcRenderer } from 'electron';

// Each call only passes plain values to the main process, which checks which window
// sent it and what it holds. Nothing here gives a page Node or Electron itself.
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
  },

  // Overlay window: the chat box.
  setChatArea: function (area: unknown): void {
    ipcRenderer.send('chat:area', area);
  },
  requestKeyboard: function (): Promise<boolean> {
    return ipcRenderer.invoke('chat:keyboard', true);
  },
  releaseKeyboard: function (): void {
    ipcRenderer.invoke('chat:keyboard', false);
  },
  sendChat: function (text: string, to: string): void {
    ipcRenderer.send('chat:send', text, to);
  },
  onChatNote: function (callback: (text: string) => void): void {
    ipcRenderer.on('chat:note', function (_event, text: string) {
      callback(text);
    });
  },

  // Room window: lines from the overlay's chat box, and notes for it.
  onChatSend: function (callback: (text: string, to: string) => void): void {
    ipcRenderer.on('chat:line', function (_event, text: string, to: string) {
      callback(text, to);
    });
  },
  chatNote: function (text: string): void {
    ipcRenderer.send('chat:note', text);
  }
});
