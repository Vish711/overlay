// Declaration for the overlayApp interface injected by Electron's preload.
// Not present in the browser build — declared optional so the browser
// version compiles and runs without error.

interface OverlayApp {
  isDesktop: true;
  setClickThrough: (on: boolean) => void;
  toggleOverlay: () => Promise<boolean>;
  setEditMode: (mode: 'draw' | 'homes' | 'off') => void;
  onEditMode: (callback: (mode: 'draw' | 'homes' | 'off') => void) => void;
}

declare global {
  interface Window {
    overlayApp?: OverlayApp;
  }
}

export {};
