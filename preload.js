const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('load'),
  save: (d) => ipcRenderer.invoke('save', d),
  openCsvFolder: () => ipcRenderer.invoke('open-csv-folder'),
  confirm: (message) => ipcRenderer.invoke('confirm', message),
  notify: (message, type) => ipcRenderer.invoke('notify', message, type),
  exportBackup: (d) => ipcRenderer.invoke('export-backup', d),
  importBackup: () => ipcRenderer.invoke('import-backup'),
  backupPayment: (d) => ipcRenderer.invoke('backup-payment', d),
  exportReport: (d) => ipcRenderer.invoke('export-report', d)
});
