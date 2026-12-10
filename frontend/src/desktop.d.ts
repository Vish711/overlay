// Declaration for the overlayApp interface injected by Electron's preload.
// Not present in the browser build — declared optional so the browser
// version compiles and runs without error.

interface OverlayApp {
  isDesktop: true;
  setClickThrough: (on: boolean) => void;
  toggleOverlay: () => Promise<boolean>;
  setEditMode: (mode: 'draw' | 'homes' | 'off') => void;
  onEditMode: (callback: (mode: 'draw' | 'homes' | 'off') => void) => void;

  // Overlay window: the chat box. The app lets the overlay take the keyboard only while
  // the pointer is on the chat box's area, which the overlay reports here.
  setChatArea: (area: { x: number; y: number; w: number; h: number } | null) => void;
  requestKeyboard: () => Promise<boolean>;
  releaseKeyboard: () => void;
  // A line typed in the overlay's chat box. The app hands it to the room window.
  sendChat: (text: string, to: string) => void;
  onChatNote: (callback: (text: string) => void) => void;

  // Room window: lines from the overlay's chat box, and notes to show there.
  onChatSend: (callback: (text: string, to: string) => void) => void;
  chatNote: (text: string) => void;
}

declare global {
  interface Window {
    overlayApp?: OverlayApp;
  }
}

export {};
