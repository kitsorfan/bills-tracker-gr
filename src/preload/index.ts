import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api } from '../shared/api';

const api: Api = {
  info: () => ipcRenderer.invoke('info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  openCurrent: () => ipcRenderer.invoke('data:open-current'),
  openDialog: () => ipcRenderer.invoke('data:open-dialog'),
  openPath: (p) => ipcRenderer.invoke('data:open-path', p),
  create: (opts) => ipcRenderer.invoke('data:create', opts),
  reload: () => ipcRenderer.invoke('data:reload'),
  save: (file, expectedMtimeMs, force) => ipcRenderer.invoke('data:save', file, expectedMtimeMs, force),
  saveAs: (file) => ipcRenderer.invoke('data:save-as', file),
  exportCopy: (file) => ipcRenderer.invoke('data:export-copy', file),
  backupNow: () => ipcRenderer.invoke('data:backup-now'),
  revealDataFile: () => ipcRenderer.invoke('data:reveal'),
  openBackupsFolder: () => ipcRenderer.invoke('data:open-backups'),
  pickPdfs: () => ipcRenderer.invoke('pdf:pick'),
  parsePdfs: (paths) => ipcRenderer.invoke('pdf:parse', paths),
  pickWorkbook: () => ipcRenderer.invoke('excel:pick'),
  saveText: (name, content, filterName, ext) => ipcRenderer.invoke('text:save', name, content, filterName, ext),
  openExternalPath: (p) => ipcRenderer.invoke('shell:open-path', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('api', api);
