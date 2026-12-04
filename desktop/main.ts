// Desktop app. Starts the room server inside this process, then opens two
// windows from it: the room page, and a clear full-screen overlay that
// floats above other apps. Pet messages still go through the server's
// WebSocket, the same as in a browser. IPC here is only window control.

import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, DEFAULT_PORT } from 'overlay-backend/server';

const here = path.dirname(fileURLToPath(import.meta.url));

// The server reads its settings (the Firestore key path) from backend/.env.
// `make run` loads that file itself, but the Electron process does not, so load it here.
const backendDir = path.resolve(here, '..', '..', 'backend');
try {
  process.loadEnvFile(path.join(backendDir, '.env'));
} catch {
  // No .env file: the server will fail later with a clear Firestore error.
}
// A relative key path in .env is relative to backend/, not to wherever Electron started.
const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (keyPath && !path.isAbsolute(keyPath)) {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = path.resolve(backendDir, keyPath);
}
const ROOM_URL = 'http://localhost:' + DEFAULT_PORT + '/';

let roomWin: BrowserWindow | null = null;
let overlayWin: BrowserWindow | null = null;

function windowPrefs(): Electron.WebPreferences {
  return {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    preload: path.join(here, 'preload.cjs')
  };
}

function openRoomWindow(): void {
  roomWin = new BrowserWindow({ width: 520, height: 900, webPreferences: windowPrefs() });
  roomWin.webContents.setWindowOpenHandler(function () { return { action: 'deny' }; });
  roomWin.loadURL(ROOM_URL);
  // The overlay cannot be closed on its own, so the room window is the
  // app. Without this, closing it would leave an invisible app holding
  // the port.
  roomWin.on('closed', function () {
    roomWin = null;
    app.quit();
  });
}

// The overlay covers the primary display minus the taskbar or dock.
// workArea is in device-independent pixels, the same unit as window
// bounds, so this is right at any resolution and any scaling setting.
function fitOverlay(): void {
  if (!overlayWin) return;
  overlayWin.setBounds(screen.getPrimaryDisplay().workArea);
}

function openOverlayWindow(): void {
  overlayWin = new BrowserWindow({
    ...screen.getPrimaryDisplay().workArea,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    skipTaskbar: true,
    resizable: true,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    webPreferences: windowPrefs()
  });
  overlayWin.webContents.setWindowOpenHandler(function () { return { action: 'deny' }; });
  // 'screen-saver' sits above full-screen apps. visibleOnFullScreen does
  // the same on macOS, where full-screen apps get their own space.
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Clicks go to the apps underneath until the pointer is on a pet.
  // forward still sends mousemove, so the page can tell when it is.
  overlayWin.setIgnoreMouseEvents(true, { forward: true });
  overlayWin.loadURL(ROOM_URL + 'overlay');
  overlayWin.on('closed', function () { overlayWin = null; });
}

// Registered once. Each handler only answers the window it belongs to.
ipcMain.on('overlay:click-through', function (event, on) {
  if (!overlayWin || event.sender !== overlayWin.webContents) return;
  if (typeof on !== 'boolean') return;
  overlayWin.setIgnoreMouseEvents(on, { forward: true });
});

// Drawing and homes need the mouse over the whole screen, so the overlay stops
// letting clicks through while a mode is on. Both windows get the new mode, so
// the room window's buttons and the overlay's Done button stay in step.
ipcMain.on('overlay:edit', function (event, mode) {
  if (!overlayWin || !roomWin) return;
  const sender = event.sender;
  if (sender !== roomWin.webContents && sender !== overlayWin.webContents) return;
  if (mode !== 'draw' && mode !== 'homes' && mode !== 'off') return;
  overlayWin.setIgnoreMouseEvents(mode === 'off', { forward: true });
  // While a mode is on, the full-screen overlay sits over the room window and would take
  // its clicks. Lift the room window above the overlay so its own buttons still work.
  roomWin.setAlwaysOnTop(mode !== 'off', 'screen-saver', 1);
  if (mode !== 'off') roomWin.moveTop();
  overlayWin.webContents.send('overlay:mode', mode);
  roomWin.webContents.send('overlay:mode', mode);
});

ipcMain.handle('overlay:toggle', function (event) {
  if (!roomWin || event.sender !== roomWin.webContents) return false;
  if (!overlayWin) return false;
  if (overlayWin.isVisible()) overlayWin.hide();
  else overlayWin.showInactive();
  return overlayWin.isVisible();
});

function startFailed(err: NodeJS.ErrnoException): void {
  if (err.code === 'EADDRINUSE') {
    dialog.showErrorBox(
      'Port already in use',
      'Port ' + DEFAULT_PORT + ' is already in use, probably by `npm start`.\nClose that server, then open the app again.'
    );
  } else {
    dialog.showErrorBox('Could not start the room server', String(err.message || err));
  }
  app.quit();
}

app.whenReady().then(function () {
  start(DEFAULT_PORT, function () {
    openRoomWindow();
    openOverlayWindow();
  }, startFailed);

  // A new resolution or scaling setting, a moved taskbar, or a monitor
  // plugged in or out: cover the primary display again.
  screen.on('display-metrics-changed', fitOverlay);
  screen.on('display-added', fitOverlay);
  screen.on('display-removed', fitOverlay);
});
