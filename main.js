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

// Keep the canvas fully inside an area (a monitor's work area): shrink it if needed, then push it back in
function clampBounds(bounds, area) {
    const width = Math.min(bounds.width, area.width)
    const height = Math.min(bounds.height, area.height)
    return {
        x: Math.min(Math.max(bounds.x, area.x), area.x + area.width - width),
        y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - height),
        width,
        height
    }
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
    const bounds = saved && boundsVisible(saved)
        ? clampBounds(saved, screen.getDisplayMatching(saved).workArea) // repair a canvas saved half off-screen
        : screen.getPrimaryDisplay().workArea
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

    // Window edits are measured from where the gesture started, with the real cursor position:
    // deltas from the page drift because the page learns the new window position late
    let grab = null
    const RESIZE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

    // Helper: set new bounds and tell the page how far the canvas corner moved,
    // so it can shift the notes back and they stay still on screen
    function setBoundsAndShift(bounds) {
        const before = canvas.getBounds()
        canvas.setBounds(bounds)
        const after = canvas.getBounds()
        return { dx: after.x - before.x, dy: after.y - before.y }
    }

    ipcMain.on('canvas:grab', (event, mode) => {
        if (mode !== 'move' && !RESIZE_DIRS.includes(mode)) return
        grab = { mode, cursor: screen.getCursorScreenPoint(), bounds: canvas.getBounds() }
    })

    ipcMain.handle('canvas:drag', () => {
        if (!grab) return { dx: 0, dy: 0 }
        const cursor = screen.getCursorScreenPoint()
        const dx = cursor.x - grab.cursor.x
        const dy = cursor.y - grab.cursor.y
        const { x, y, width, height } = grab.bounds

        if (grab.mode === 'move') {
            // the canvas follows the cursor, but always stays whole inside the monitor under it
            const area = screen.getDisplayNearestPoint(cursor).workArea
            canvas.setBounds(clampBounds({ x: x + dx, y: y + dy, width, height }, area))
            return { dx: 0, dy: 0 } // notes travel with the canvas
        }

        // resize from any side: it can't grow past the edges of its monitor, nor shrink under 300x200
        const area = screen.getDisplayMatching(grab.bounds).workArea
        let left = x, top = y, right = x + width, bottom = y + height
        if (grab.mode.includes('e')) right = Math.min(Math.max(x + 300, right + dx), area.x + area.width)
        if (grab.mode.includes('s')) bottom = Math.min(Math.max(y + 200, bottom + dy), area.y + area.height)
        if (grab.mode.includes('w')) left = Math.max(Math.min(right - 300, x + dx), area.x)
        if (grab.mode.includes('n')) top = Math.max(Math.min(bottom - 200, y + dy), area.y)
        return setBoundsAndShift({ x: left, y: top, width: right - left, height: bottom - top })
    })

    ipcMain.handle('canvas:fit', () => {
        const display = screen.getDisplayMatching(canvas.getBounds())
        const shift = setBoundsAndShift(display.workArea)
        saveBounds()
        return shift
    })

    ipcMain.on('canvas:save', () => {
        grab = null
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
    registerShortcut('CommandOrControl+Alt+R', 'canvas:edit')

    // 3.7 System tray
    tray = new Tray(path.join(__dirname, 'assets', 'icon.ico'))
    tray.setToolTip('NoteIt')

    tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Nueva nota', accelerator: 'CommandOrControl+Shift+C', click: () => canvas.webContents.send('notes:add') },
        { label: 'Mostrar / ocultar notas', accelerator: 'CommandOrControl+Shift+H', click: () => canvas.webContents.send('notes:toggle') },
        { label: 'Mostrar / ocultar barra', accelerator: 'CommandOrControl+Alt+B', click: () => canvas.webContents.send('bar:toggle') },
        { label: 'Ajustar lienzo', accelerator: 'CommandOrControl+Alt+R', click: () => canvas.webContents.send('canvas:edit') },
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

// An error in main must never open Electron's error dialog: the canvas sits on top of it and nobody can close it
process.on('uncaughtException', (err) => logEvent(`uncaught-exception: ${err.stack}`))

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