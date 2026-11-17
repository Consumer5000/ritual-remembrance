import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  shell,
} from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { LibraryStore } from './libraryStore';

// Enable full GPU utilization for WebGL2 / Three.js
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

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

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'application/octet-stream';
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#090a0d',
    title: 'Ritual Remembrance',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  store = new LibraryStore(app.getPath('userData'));

  protocol.handle('ritual', async (request) => {
    try {
      const url = new URL(request.url);
      const rawPath = url.searchParams.get('path');
      if (!rawPath) {
        return new Response('Missing path', { status: 400 });
      }
      const decodedPath = decodeURIComponent(rawPath);
      if (!fs.existsSync(decodedPath)) {
        return new Response('Not found', { status: 404 });
      }
      const data = await fs.promises.readFile(decodedPath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': getMimeType(decodedPath),
          'Cache-Control': 'public, max-age=31536000',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch (err: any) {
      return new Response(String(err?.message || 'Error'), { status: 500 });
    }
  });

  ipcMain.handle('ritual:getInitialState', async () => {
    if (!store) return { folders: [], photos: [], undoStack: [] };
    return {
      folders: store.getFolders(),
      photos: store.getPhotos(),
      undoStack: store.getUndoStack(),
    };
  });

  ipcMain.handle('ritual:selectFolder', async () => {
    if (!store || !mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Photo Folders for Ritual Remembrance',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    for (const folder of result.filePaths) {
      await store.addFolder(folder, (scanned, total) => {
        mainWindow?.webContents.send('ritual:scanProgress', {
          folder,
          scanned,
          total,
        });
      });
    }

    return {
      folders: store.getFolders(),
      photos: store.getPhotos(),
      undoStack: store.getUndoStack(),
    };
  });

  ipcMain.handle('ritual:removeFolder', async (_evt, folderPath: string) => {
    if (!store) return null;
    store.removeFolder(folderPath);
    return {
      folders: store.getFolders(),
      photos: store.getPhotos(),
      undoStack: store.getUndoStack(),
    };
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

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
