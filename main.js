// 1. Imports

const { app, BrowserWindow, screen, ipcMain, globalShortcut, Tray, Menu, powerMonitor } = require('electron')
const path = require('path')
const fs = require('fs')

let tray = null
let canvas = null

const settingsPath = path.join(app.getPath('userData'), 'settings.json')
const dataPath = path.join(app.getPath('userData'), 'notes.json')
const logPath = path.join(app.getPath('userData'), 'noteit.log')

// 2. Settings helpers

function loadBounds() {
    try {
        return JSON.parse(fs.readFileSync(settingsPath, 'utf-8')).bounds
    } catch {
        return null
    }
}

// helper when opening save file from a unplugged monitor / invisible canvas error
function boundsVisible(bounds) {
    return screen.getAllDisplays().some(({ workArea: wa }) =>
        bounds.x < wa.x + wa.width &&
        bounds.x + bounds.width > wa.x &&
        bounds.y < wa.y + wa.height &&
        bounds.y + bounds.height > wa.y
    )
}

// Write a JSON file safely: temp file first, then rename
function writeJson(filePath, data) {
    try {
        const tmp = filePath + '.tmp'
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
        fs.renameSync(tmp, filePath)
    } catch (err) {
        console.error(`Could not write ${path.basename(filePath)}:`, err.message)
    }
}

// Leave a trace of what happened to the canvas (crash, hang, sleep) in noteit.log
function logEvent(message) {
    try {
        fs.appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`)
    } catch {}
}


// 3. Canvas window

function createCanvas() {

    // 3.1 Paths & initial bounds

    // New dynamic way to obtain canvasSize if modified from initial (screen size)
    const saved = loadBounds()
    const bounds = saved && boundsVisible(saved) ? saved : screen.getPrimaryDisplay().workArea
    const { x, y, width, height } = bounds

    // 3.2 Window creation

    canvas = new BrowserWindow({
        x, y, width, height,
        frame: false,
        transparent: true,
        resizable: false,
        hasShadow: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            backgroundThrottling: false // keep the renderer awake while notes & bar are hidden
        }
    })

    canvas.setAlwaysOnTop(true, 'screen-saver')
    canvas.loadFile('canvas.html')

    function saveBounds() {
        writeJson(settingsPath, { bounds: canvas.getBounds() })
    }

    // 3.3 IPC: mouse capture / pass-through

    // On start, mouse breaches canvas
    canvas.setIgnoreMouseEvents(true, { forward: true })

    ipcMain.on('mouse:capture', () => {
        canvas.setIgnoreMouseEvents(false)
    })

    ipcMain.on('mouse:breach', () => {
        canvas.setIgnoreMouseEvents(true, { forward: true })
    })

    // 3.4 IPC: notes persistence

    ipcMain.on('notes:save', (event, notes) => {
        writeJson(dataPath, notes)
    })

    ipcMain.handle('notes:load', () => {
        try {
            return JSON.parse(fs.readFileSync(dataPath, 'utf-8'))
        } catch {
            return [] // <- empty on the first execution
        }
    })

    // 3.5 IPC: canvas move / resize / fit / save

    ipcMain.on('canvas:move', (event, { dx, dy }) => {
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
        const [x, y] = canvas.getPosition()
        canvas.setPosition(Math.round(x + dx), Math.round(y + dy))
    })

    ipcMain.on('canvas:resize', (event, { dx, dy }) => {
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
        const [w, h] = canvas.getSize()
        canvas.setSize(Math.round(Math.max(300, w + dx)), Math.round(Math.max(200, h + dy)))
    })

    ipcMain.on('canvas:fit', () => {
        const display = screen.getDisplayMatching(canvas.getBounds())
        canvas.setBounds(display.workArea)
        saveBounds()
    })

    ipcMain.on('canvas:save', () => {
        saveBounds()
    })

    // 3.6 Global shortcuts

    // Helper for when another opened app has the same global shortcut as noteIt
    function registerShortcut(accelerator, channel) {
        const ok = globalShortcut.register(accelerator, () => canvas.webContents.send(channel))
        if (!ok) console.warn(`Shortcut ${accelerator} is already in use`)
    }

    // Shortcut to create a new note
    registerShortcut('CommandOrControl+Shift+C', 'notes:add')
    registerShortcut('CommandOrControl+Shift+H', 'notes:toggle')
    registerShortcut('CommandOrControl+Alt+B', 'bar:toggle')

    // 3.7 System tray
    tray = new Tray(path.join(__dirname, 'assets', 'icon.ico'))
    tray.setToolTip('NoteIt')

    tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Nueva nota', accelerator: 'CommandOrControl+Shift+C', click: () => canvas.webContents.send('notes:add') },
        { label: 'Mostrar / ocultar notas', accelerator: 'CommandOrControl+Shift+H', click: () => canvas.webContents.send('notes:toggle') },
        { label: 'Mostrar / ocultar barra', accelerator: 'CommandOrControl+Alt+B', click: () => canvas.webContents.send('bar:toggle') },
        { type: 'separator' },
        { label: 'Salir', click: () => app.quit() }
    ]))

    tray.on('click', () => canvas.webContents.send('bar:toggle')) // left click toggles master bar

    // 3.8 Recovery: renderer gone, hung, or frozen after sleep / lock

    // If the renderer dies, reload it (notes are already on disk)
    canvas.webContents.on('render-process-gone', (event, details) => {
        logEvent(`render-process-gone: ${details.reason}`)
        if (details.reason !== 'clean-exit' && !canvas.isDestroyed()) canvas.reload()
    })

    // If the renderer hangs for too long, kill it so the handler above brings it back
    let hangTimer = null

    canvas.on('unresponsive', () => {
        logEvent('unresponsive')
        clearTimeout(hangTimer)
        hangTimer = setTimeout(() => canvas.webContents.forcefullyCrashRenderer(), 10000)
    })

    canvas.on('responsive', () => {
        clearTimeout(hangTimer)
        logEvent('responsive')
    })

    // A fresh page starts with nothing captured, so the mouse must breach the canvas again
    canvas.webContents.on('did-finish-load', () => {
        canvas.setIgnoreMouseEvents(true, { forward: true })
    })

    // Helper to force a repaint when Windows comes back from sleep / lock
    function repaintCanvas(reason) {
        logEvent(reason)
        if (!canvas.isDestroyed()) canvas.webContents.invalidate()
    }

    powerMonitor.on('resume', () => repaintCanvas('resume'))
    powerMonitor.on('unlock-screen', () => repaintCanvas('unlock-screen'))

    app.on('child-process-gone', (event, details) => {
        logEvent(`child-process-gone: ${details.type} ${details.reason}`)
    })
}

// 4. App lifecycle

// Windows marks a transparent always-on-top canvas as occluded after sleep / lock and stops painting it
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

if (!app.requestSingleInstanceLock()) {
    app.quit()
} else {
    app.on('second-instance', () => {
        canvas?.webContents.send('bar:toggle')
    })
    app.whenReady().then(createCanvas)
}
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => app.quit())