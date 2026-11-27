const { contextBridge, ipcRenderer } = require('electron')

// Mouse / events that listen / send 
contextBridge.exposeInMainWorld('api', {
    captureMouse: () => ipcRenderer.send('mouse:capture'),
    breachMouse: () => ipcRenderer.send('mouse:breach'),
    onAddNote: (callback) => ipcRenderer.on('notes:add', callback),
    onToggleNotes: (callback) => ipcRenderer.on('notes:toggle', callback),
    onToggleBar: (callback) => ipcRenderer.on('bar:toggle', callback),
    onToggleEditing: (callback) => ipcRenderer.on('canvas:edit', callback),
    saveNotes: (notes) => ipcRenderer.send('notes:save', notes),
    loadNotes: () => ipcRenderer.invoke('notes:load'),
    grabCanvas: (mode) => ipcRenderer.send('canvas:grab', mode),
    dragCanvas: () => ipcRenderer.invoke('canvas:drag'),
    saveCanvas: () => ipcRenderer.send('canvas:save'),
    fitCanvas: () => ipcRenderer.invoke('canvas:fit')
})