// Desktop app. Starts the room server inside this process, then opens the
// room page from it. Pet messages still go through the server's WebSocket,
// the same as in a browser.

import { app, BrowserWindow, dialog } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, DEFAULT_PORT } from '../src/main/server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOM_URL = 'http://localhost:' + DEFAULT_PORT + '/';

function openRoomWindow(): void {
  const win = new BrowserWindow({
    width: 520,
    height: 900,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(here, 'preload.cjs')
    }
  });
  win.loadURL(ROOM_URL);
}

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
  start(DEFAULT_PORT, openRoomWindow, startFailed);

  // macOS keeps the app running with no windows. Clicking the dock icon
  // opens the room again.
  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) openRoomWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
