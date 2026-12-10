// Desktop app. Opens two windows from the room server: the room page, and a
// clear full-screen overlay that floats above other apps. Pet messages go
// through the server's WebSocket, the same as in a browser. IPC here is
// window control, plus handing chat lines from the overlay's chat box to the
// room window, which is the one signed in to the room.
//
// Which server: the hosted one on Fly.io by default, so people on different
// networks share rooms. OVERLAY_SERVER_URL=local starts the server inside this
// process instead (offline development), and any other URL uses that server.

import { app, BrowserWindow, dialog, ipcMain, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, DEFAULT_PORT } from 'overlay-backend/server';

const here = path.dirname(fileURLToPath(import.meta.url));

// A local server reads its settings (the Firestore key path) from backend/.env.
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
// The hosted server. Keep in step with `app` in fly.toml (https://<app>.fly.dev).
const HOSTED_URL = 'https://overlay-pets.fly.dev';
const SERVER = (process.env.OVERLAY_SERVER_URL || HOSTED_URL).trim().replace(/\/+$/, '');
const LOCAL = SERVER === 'local';
const ROOM_URL = LOCAL ? 'http://localhost:' + DEFAULT_PORT + '/' : SERVER + '/';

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
  roomWin.webContents.on('did-fail-load', function (_event, code, description, url, isMainFrame) {
    if (!isMainFrame || LOCAL) return;
    dialog.showErrorBox(
      'Could not reach the room server',
      'Could not load ' + url + ' (' + description + ').\nCheck your internet connection, or start the app with OVERLAY_SERVER_URL=local to run the server on this computer.'
    );
  });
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
  // Clicking any other app ends typing in the chat box straight away.
  overlayWin.on('blur', releaseKeyboard);
  overlayWin.on('closed', function () {
    overlayWin = null;
    chatArea = null;
  });
}

// ----- The overlay's chat box -----
//
// The overlay floats above every app, so it must never take keys meant for them. It
// starts unable to take the keyboard (focusable: false). It may take it only when the
// page asks while the pointer really is on the chat box, which this process checks
// itself, and it gives it back as soon as the person clicks anywhere else.

interface Area { x: number; y: number; w: number; h: number; }

// A real chat box is never bigger than this. A page claiming a bigger area could
// otherwise take the keyboard wherever the pointer happened to be.
const MAX_CHAT_AREA = { w: 520, h: 560 };
let chatArea: Area | null = null;

function checkArea(value: unknown): Area | null {
  if (!value || typeof value !== 'object') return null;
  const area = value as { x?: unknown; y?: unknown; w?: unknown; h?: unknown };
  const nums = [area.x, area.y, area.w, area.h];
  for (let i = 0; i < nums.length; i++) {
    if (typeof nums[i] !== 'number' || !Number.isFinite(nums[i])) return null;
  }
  const result = { x: area.x as number, y: area.y as number, w: area.w as number, h: area.h as number };
  if (result.w <= 0 || result.h <= 0 || result.w > MAX_CHAT_AREA.w || result.h > MAX_CHAT_AREA.h) return null;
  return result;
}

function pointerOnChat(): boolean {
  if (!overlayWin || !chatArea || !overlayWin.isVisible()) return false;
  const cursor = screen.getCursorScreenPoint();
  const bounds = overlayWin.getBounds();
  const x = cursor.x - bounds.x;
  const y = cursor.y - bounds.y;
  const slack = 4;
  return x >= chatArea.x - slack && x <= chatArea.x + chatArea.w + slack &&
    y >= chatArea.y - slack && y <= chatArea.y + chatArea.h + slack;
}

function releaseKeyboard(): void {
  if (!overlayWin) return;
  if (overlayWin.isFocused()) overlayWin.blur();
  if (overlayWin.isFocusable()) {
    overlayWin.setFocusable(false);
    // Changing focusability can drop the window below others on some systems.
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
  }
}

ipcMain.on('chat:area', function (event, area) {
  if (!overlayWin || event.sender !== overlayWin.webContents) return;
  chatArea = checkArea(area);
  if (!chatArea) releaseKeyboard();
});

ipcMain.handle('chat:keyboard', function (event, want) {
  if (!overlayWin || event.sender !== overlayWin.webContents) return false;
  if (want !== true) {
    releaseKeyboard();
    return false;
  }
  if (!pointerOnChat()) return false;
  overlayWin.setFocusable(true);
  overlayWin.focus();
  return true;
});

// A line typed in the overlay's chat box. The overlay can't send to the room (the
// server ignores lines from overlays), so the signed-in room window sends it.
ipcMain.on('chat:send', function (event, text, to) {
  if (!overlayWin || !roomWin || event.sender !== overlayWin.webContents) return;
  if (typeof text !== 'string' || typeof to !== 'string') return;
  const line = text.trim();
  if (!line || line.length > 200) return;
  if (to && !/^[a-zA-Z0-9-]{1,40}$/.test(to)) return;
  roomWin.webContents.send('chat:line', line, to);
});

// A note from the room window (sent, slow down, someone joined) for the chat box.
ipcMain.on('chat:note', function (event, text) {
  if (!overlayWin || !roomWin || event.sender !== roomWin.webContents) return;
  if (typeof text !== 'string') return;
  overlayWin.webContents.send('chat:note', text.slice(0, 200));
});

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
  if (overlayWin.isVisible()) {
    releaseKeyboard();
    overlayWin.hide();
  } else {
    overlayWin.showInactive();
  }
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
  if (LOCAL) {
    start(DEFAULT_PORT, function () {
      openRoomWindow();
      openOverlayWindow();
    }, startFailed);
  } else {
    openRoomWindow();
    openOverlayWindow();
  }

  // A new resolution or scaling setting, a moved taskbar, or a monitor
  // plugged in or out: cover the primary display again.
  screen.on('display-metrics-changed', fitOverlay);
  screen.on('display-added', fitOverlay);
  screen.on('display-removed', fitOverlay);
});
