import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('ritualAPI', {
  isDesktopApp: true,
  getInitialState: () => ipcRenderer.invoke('ritual:getInitialState'),
  selectFolder: () => ipcRenderer.invoke('ritual:selectFolder'),
  removeFolder: (folderPath: string) =>
    ipcRenderer.invoke('ritual:removeFolder', folderPath),
  updatePhoto: (
    photoId: string,
    patch: any,
    options: { keepOriginalBackup?: boolean; writeXmpSidecar?: boolean }
  ) => ipcRenderer.invoke('ritual:updatePhoto', photoId, patch, options),
  undo: () => ipcRenderer.invoke('ritual:undo'),
  showInExplorer: (filePath: string) =>
    ipcRenderer.invoke('ritual:showInExplorer', filePath),
  openExternalApp: (filePath: string) =>
    ipcRenderer.invoke('ritual:openExternalApp', filePath),
  onScanProgress: (
    callback: (data: { folder: string; scanned: number; total: number }) => void
  ) => {
    const listener = (_event: any, data: any) => callback(data);
    ipcRenderer.on('ritual:scanProgress', listener);
    return () => ipcRenderer.removeListener('ritual:scanProgress', listener);
  },
});
