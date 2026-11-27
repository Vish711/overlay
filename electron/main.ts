import { app, BrowserWindow, dialog } from 'electron';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { start, DEFAULT_PORT } from '../src/main/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Override process.exit so we can show a dialog when the server hits
// EADDRINUSE, instead of the server's hard exit crashing Electron.
const originalExit = process.exit;
(process.exit as (code?: number) => void) = (code?: number) => {
  if (code !== undefined && code !== 0) {
    dialog.showErrorBox(
      'Port already in use',
      `Port ${DEFAULT_PORT} is already in use by another server.\nPlease close it and try again.`
    );
  }
  originalExit(code);
};

app.whenReady().then(() => {
  start(DEFAULT_PORT, () => {
    const win = new BrowserWindow({
      width: 520,
      height: 900,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        preload: path.join(__dirname, 'preload.cjs'),
      },
    });

    win.loadURL(`http://localhost:${DEFAULT_PORT}/`);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
