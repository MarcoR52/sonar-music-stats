// The few desktop features the interface can ask for. Everything else goes through the sonar:// API.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sonar', {
  backup: () => ipcRenderer.invoke('backup'),
  setLaunchAtLogin: (on) => ipcRenderer.invoke('set-launch-at-login', !!on),
  appInfo: () => ipcRenderer.invoke('app-info'),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateReady: (cb) => ipcRenderer.on('update-ready', (e, version) => cb(version)),
});
