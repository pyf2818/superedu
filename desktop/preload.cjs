'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('superedu', {
  switchTo: (role) => ipcRenderer.invoke('desktop:switch', role),
  showLauncher: () => ipcRenderer.invoke('desktop:launcher'),
  origins: () => ipcRenderer.invoke('desktop:origins'),
});
