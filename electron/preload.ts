import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('overlayApp', {
  isDesktop: true,
});
