import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { execFile } from 'child_process';
import { Readable } from 'stream';
import { GeneratedThumbPayload, LibraryStore } from './libraryStore';
import { applyUpdate, checkForUpdates } from './updater';

const REPO_ROOT = path.resolve(__dirname, '..');

// Ensure clicking the Desktop icon twice restores the open sanctuary instead of spawning duplicates
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

// Full GPU utilisation for WebGL2 / Three.js and hardware video decode
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
// Let wall-mounted videos start (with spatial audio) without a click first
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ritual',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let store: LibraryStore | null = null;

const MIME_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  // QuickTime is ISO-BMFF; Chromium's demuxer handles it when announced as mp4
  '.mov': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/webm',
  '.ogv': 'video/ogg',
};

function getMimeType(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function fileStreamBody(filePath: string, start?: number, end?: number): any {
  const nodeStream = fs.createReadStream(filePath, start !== undefined ? { start, end } : undefined);
  return Readable.toWeb(nodeStream);
}

/**
 * Serves library media with HTTP Range support so multi-GB videos stream and seek
 * instead of being read into memory.
 */
async function handleRitualRequest(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const filePath = url.searchParams.get('path'); // already percent-decoded
    if (!filePath) return new Response('Missing path', { status: 400 });
    if (!store || !store.isServablePath(filePath)) return new Response('Forbidden', { status: 403 });

    const stat = await fs.promises.stat(filePath).catch(() => null);
    if (!stat || !stat.isFile()) return new Response('Not found', { status: 404 });

    const size = stat.size;
    const baseHeaders: Record<string, string> = {
      'Content-Type': getMimeType(filePath),
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=31536000',
    };

    const range = request.headers.get('range');
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (m) {
        let start = m[1] ? parseInt(m[1], 10) : NaN;
        let end = m[2] ? parseInt(m[2], 10) : NaN;
        if (isNaN(start)) {
          const suffix = isNaN(end) ? 0 : end;
          start = Math.max(0, size - suffix);
          end = size - 1;
        } else if (isNaN(end) || end >= size) {
          end = size - 1;
        }
        if (start >= size || start > end) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
        }
        return new Response(fileStreamBody(filePath, start, end), {
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Content-Length': String(end - start + 1),
          },
        });
      }
    }

    return new Response(fileStreamBody(filePath), {
      status: 200,
      headers: { ...baseHeaders, 'Content-Length': String(size) },
    });
  } catch (err: any) {
    return new Response(String(err?.message || 'Error'), { status: 500 });
  }
}

function libraryState() {
  if (!store) return { folders: [], photos: [], undoStack: [] };
  return { folders: store.getFolders(), photos: store.getPhotos(), undoStack: store.getUndoStack() };
}

function createWindow(): void {
  const iconPath = path.join(__dirname, '../assets/ritual-remembrance.ico');
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#090a0d',
    title: 'Ritual Remembrance',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) mainWindow.loadURL(devServerUrl);
  else mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  store = new LibraryStore(app.getPath('userData'));
  protocol.handle('ritual', handleRitualRequest);

  ipcMain.handle('ritual:getInitialState', async () => libraryState());

  ipcMain.handle('ritual:selectFolder', async () => {
    if (!store || !mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Photo & Video Folders for Ritual Remembrance',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;

    for (const folder of result.filePaths) {
      await store.addFolder(folder, (scanned, total) => {
        mainWindow?.webContents.send('ritual:scanProgress', { folder, scanned, total });
      });
    }
    return libraryState();
  });

  ipcMain.handle('ritual:addFolderPaths', async (_evt, rawPaths: string[]) => {
    if (!store || !Array.isArray(rawPaths)) return null;
    for (const raw of rawPaths) {
      if (!raw || typeof raw !== 'string') continue;
      const resolved = path.resolve(raw.trim());
      const st = await fs.promises.stat(resolved).catch(() => null);
      if (!st) continue;
      const folder = st.isDirectory() ? resolved : path.dirname(resolved);
      await store.addFolder(folder, (scanned, total) => {
        mainWindow?.webContents.send('ritual:scanProgress', { folder, scanned, total });
      });
    }
    return libraryState();
  });

  ipcMain.handle('ritual:removeFolder', async (_evt, folderPath: string) => {
    if (!store) return null;
    store.removeFolder(folderPath);
    return libraryState();
  });

  ipcMain.handle(
    'ritual:updatePhoto',
    async (
      _evt,
      photoId: string,
      patch: any,
      options: { keepOriginalBackup?: boolean; writeXmpSidecar?: boolean }
    ) => {
      if (!store) throw new Error('Library store not initialized');
      return store.updatePhotoOnDisk(photoId, patch, options);
    }
  );

  ipcMain.handle('ritual:saveGeneratedThumb', async (_evt, photoId: string, payload: GeneratedThumbPayload) => {
    if (!store) throw new Error('Library store not initialized');
    return store.saveGeneratedThumb(photoId, payload);
  });

  ipcMain.handle('ritual:undo', async () => {
    if (!store) throw new Error('Library store not initialized');
    return store.undoLastAction();
  });

  ipcMain.handle('ritual:showInExplorer', async (_evt, filePath: string) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
      return true;
    }
    return false;
  });

  ipcMain.handle('ritual:openExternalApp', async (_evt, filePath: string) => {
    if (filePath && fs.existsSync(filePath)) {
      await shell.openPath(filePath);
      return true;
    }
    return false;
  });

  ipcMain.handle('ritual:checkUpdates', async () => checkForUpdates(REPO_ROOT));

  ipcMain.handle('ritual:applyUpdate', async () => {
    const res = await applyUpdate(REPO_ROOT, (message) => {
      mainWindow?.webContents.send('ritual:updateProgress', { message });
    });
    if (res.ok && res.needsRestart) {
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 650);
    }
    return res;
  });

  ipcMain.handle('ritual:installDesktopShortcut', async () => {
    return new Promise((resolve, reject) => {
      const scriptPath = path.join(REPO_ROOT, 'scripts', 'install-shortcut.mjs');
      execFile('node', [scriptPath], { cwd: REPO_ROOT, windowsHide: true }, (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || stdout || err.message).trim()));
          return;
        }
        resolve({ ok: true, message: stdout.trim() || 'Desktop shortcut created.' });
      });
    });
  });

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  store?.saveToDisk();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
