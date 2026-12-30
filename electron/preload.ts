import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('ritualAPI', {
  isDesktopApp: true,
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  getInitialState: () => ipcRenderer.invoke('ritual:getInitialState'),
  selectFolder: () => ipcRenderer.invoke('ritual:selectFolder'),
  addFolderPaths: (folderPaths: string[]) =>
    ipcRenderer.invoke('ritual:addFolderPaths', folderPaths),
  removeFolder: (folderPath: string) =>
    ipcRenderer.invoke('ritual:removeFolder', folderPath),
  updatePhoto: (
    photoId: string,
    patch: any,
    options: { keepOriginalBackup?: boolean; writeXmpSidecar?: boolean }
  ) => ipcRenderer.invoke('ritual:updatePhoto', photoId, patch, options),
  saveGeneratedThumb: (photoId: string, payload: any) =>
    ipcRenderer.invoke('ritual:saveGeneratedThumb', photoId, payload),
  undo: () => ipcRenderer.invoke('ritual:undo'),
  showInExplorer: (filePath: string) =>
    ipcRenderer.invoke('ritual:showInExplorer', filePath),
  openExternalApp: (filePath: string) =>
    ipcRenderer.invoke('ritual:openExternalApp', filePath),
  checkUpdates: () => ipcRenderer.invoke('ritual:checkUpdates'),
  applyUpdate: () => ipcRenderer.invoke('ritual:applyUpdate'),
  installDesktopShortcut: () => ipcRenderer.invoke('ritual:installDesktopShortcut'),
  onUpdateProgress: (callback: (data: { message: string }) => void) => {
    const listener = (_event: any, data: any) => callback(data);
    ipcRenderer.on('ritual:updateProgress', listener);
    return () => ipcRenderer.removeListener('ritual:updateProgress', listener);
  },
  onScanProgress: (
    callback: (data: { folder: string; scanned: number; total: number }) => void
  ) => {
    const listener = (_event: any, data: any) => callback(data);
    ipcRenderer.on('ritual:scanProgress', listener);
    return () => ipcRenderer.removeListener('ritual:scanProgress', listener);
  },
});
