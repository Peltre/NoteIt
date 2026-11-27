// 1. State & references

// Creating post-it notes
const canvas = document.getElementById('canvas')
const addNoteBtn = document.getElementById('addNote')
let noteCount = 0
let dragging = false
let topZ = 1

const NOTE_COLORS = ['#fff59d', '#ffcc80', '#a5d6a7', '#90caf9', '#f8bbd0']
const EDGE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] // sides & corners a note resizes from

// 2. Position & drag utilities

// Make bounds so post-its cant escape the canvas
function clampToCanvas(element) {
    const maxLeft = Math.max(0, canvas.clientWidth - element.offsetWidth)
    const maxTop = Math.max(0, canvas.clientHeight - element.offsetHeight)
    const left = parseInt(element.style.left) || 0
    const top = parseInt(element.style.top) || 0
    element.style.left = Math.min(Math.max(0, left), maxLeft) + 'px'
    element.style.top = Math.min(Math.max(0, top), maxTop) + 'px'
}

// Ability to drag post it notes and place them in any part of the screen
function makeDraggable(element, handle, onDrop) {
    let offsetX = 0
    let offsetY = 0

    // Select note to drag it around
    handle.addEventListener('pointerdown', (event) => {
        if (event.target.closest('button, input, .helpPanel')) return // buttons & inputs are not draggable


        const rect = element.getBoundingClientRect()
        offsetX = event.clientX - rect.left
        offsetY = event.clientY - rect.top

        dragging = true
        element.style.transform = 'none'
        handle.setPointerCapture(event.pointerId)
    })

    // Move the note itself
    handle.addEventListener('pointermove', (event) => {
        if (!dragging) return
        element.style.left = (event.clientX - offsetX) + 'px'
        element.style.top = (event.clientY - offsetY) + 'px'
        clampToCanvas(element)
    })

    // stop dragging state
    handle.addEventListener('pointerup', () => {
        dragging = false
        if (onDrop) onDrop()
    })
}

// Function to resize postits from its bottom-right grip
// Update: now any edge or corner resizes too, dir says which sides move ('n', 's', 'e', 'w' or a corner like 'nw')
function makeResizable(element, grip, dir, onDone) {
    let startX = 0, startY = 0, startW = 0, startH = 0, startLeft = 0, startTop = 0
    let activePointer = null

    grip.addEventListener('pointerdown', (event) => {
        startX = event.clientX
        startY = event.clientY
        startW = element.offsetWidth
        startH = element.offsetHeight
        startLeft = parseInt(element.style.left) || 0
        startTop = parseInt(element.style.top) || 0
        activePointer = event.pointerId
        dragging = true
        grip.setPointerCapture(event.pointerId)
    })

    grip.addEventListener('pointermove', (event) => {
        if (event.pointerId !== activePointer) return
        const dx = event.clientX - startX
        const dy = event.clientY - startY
        const vertical = !element.classList.contains('collapsed') // a collapsed note only changes its width

        // east / south: the far side follows the cursor, up to the canvas edge
        if (dir.includes('e')) {
            element.style.width = Math.min(Math.max(140, startW + dx), canvas.clientWidth - startLeft) + 'px'
        }
        if (dir.includes('s') && vertical) {
            element.style.height = Math.min(Math.max(100, startH + dy), canvas.clientHeight - startTop) + 'px'
        }

        // west / north: the near side follows the cursor, the opposite side stays put
        if (dir.includes('w')) {
            const right = startLeft + startW
            const left = Math.min(Math.max(0, startLeft + dx), right - 140)
            element.style.left = left + 'px'
            element.style.width = (right - left) + 'px'
        }
        if (dir.includes('n') && vertical) {
            const bottom = startTop + startH
            const top = Math.min(Math.max(0, startTop + dy), bottom - 100)
            element.style.top = top + 'px'
            element.style.height = (bottom - top) + 'px'
        }
    })

    const stop = () => {
        if (activePointer === null) return
        activePointer = null
        dragging = false
        if (onDone) onDone()
    }
    grip.addEventListener('pointerup', stop)
    grip.addEventListener('pointercancel', stop)
}

function makeWindowHandle(handle, onDrag) {
    let lastX = 0
    let lastY = 0

    handle.addEventListener('pointerdown', (event) => {
        lastX = event.screenX
        lastY = event.screenY
        dragging = true
        handle.setPointerCapture(event.pointerId)
    })

    handle.addEventListener('pointermove', (event) => {
        if (!dragging) return
        const dx = event.screenX - lastX
        const dy = event.screenY - lastY
        lastX = event.screenX
        lastY = event.screenY
        onDrag(dx, dy)
    })

    handle.addEventListener('pointerup', () => {
        dragging = false
        window.api.saveCanvas()
    })
}

// 3. Mouse: capture / pass-through

// Mouse handler function
let captured = false

document.addEventListener('mousemove', (event) => {
    if (dragging) return // Handle mouse pointer escaping while dragging

    const hoverInteractive = event.target.closest('.interactive') !== null

    if (hoverInteractive && !captured) {
        captured = true
        window.api.captureMouse()
    } else if (!hoverInteractive && captured) {
        captured = false
        window.api.breachMouse()
    }
})

// 4. Notes: save, create, add, load

// Save every note to disk (through main)
function saveNotes() {
    const notes = [...canvas.querySelectorAll('.note')]
        .sort((a, b) => a.style.zIndex -b.style.zIndex)
        .map(note => ({
        x: parseInt(note.style.left),
        y: parseInt(note.style.top),
        color: note.dataset.color,
        title: note.querySelector('.noteTitle').value,
        width: note.offsetWidth,
        height: note.classList.contains('collapsed') ? parseInt(note.dataset.fullHeight) : note.offsetHeight,
        collapsed: note.classList.contains('collapsed'),
        blocks: getBlocks(note),
        flipUp: note.classList.contains('flipUp'),
    }))
    window.api.saveNotes(notes)
}

// Aux function to set note color
function setNoteColor(note, color) {
    note.dataset.color = color
    note.style.background = color
}

// Read the block of a note from its rows
function getBlocks(note) {
    return [...note.querySelectorAll('.block')].map(row => {
        const block = { type: row.dataset.type, text: row.querySelector('.blockText').value }
        if (block.type === 'item') block.done = row.querySelector('.blockCheck').checked
        return block
    })
}

// Convert old notes into blocks
function migrateBlocks({ text = '', items = []}) {
    const blocks = text.split('\n').filter(line => line.trim() !== '').map(line => ({ type: 'text', text: line }))
    items.forEach(item => blocks.push({ type: 'item', text: item.text, done: item.done }))
    return blocks
}

// Switch a block between text and checkbox item
function setBlockType(row, type) {
    row.dataset.type = type
    if (type === 'text') {
        row.querySelector('.blockCheck').checked = false
        row.classList.remove('done')
    }
}

// Focus a block's text and put the caret at the start or the end
function focusBlock(row, atEnd = true) {
    const input = row.querySelector('.blockText')
    input.focus()
    const pos = atEnd ? input.value.length : 0
    input.setSelectionRange(pos, pos)
}

// Add one block row (text or checkbox) to a note
function addBlock(note, { type ='text', text = '', done = false}, after = null) {
    const row = document.createElement('div')
    row.className = 'block'
    row.dataset.type = type
    row.classList.toggle('done', type === 'item' && done)
    row.innerHTML = `
        <input type="checkbox" class="blockCheck">
        <textarea class="blockText" rows="1" spellcheck="false" placeholder="Escribe aquí..."></textarea>
    `

    const check = row.querySelector('.blockCheck')
    const input = row.querySelector('.blockText')
    check.checked = done
    input.value = text

    check.addEventListener('change', () => {
        row.classList.toggle('done', check.checked)
        saveNotes()
    })

    input.addEventListener('input', () => {
        autoGrow(input)
        saveNotes()
    })

    // remember the last focused block of this note
    input.addEventListener('focus', () => { note.lastRow = row })

    input.addEventListener('keydown', (event) => {
        const prev = row.previousElementSibling
        const next = row.nextElementSibling
        const lineH = parseFloat(getComputedStyle(input).lineHeight)
        const singleLine = input.offsetHeight < lineH * 1.5

        // Enter on an empty item: turn it into text (this is how you leave a list)
        if (event.key === 'Enter' && !event.shiftKey && row.dataset.type === 'item' && input.value === '') {
            event.preventDefault()
            setBlockType(row, 'text')
            saveNotes()
            return
        }

        // Enter: new block of the same type below (Shift+Enter keeps the default: a line break)
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            const newRow = addBlock(note, { type: row.dataset.type }, row)
            focusBlock(newRow)
            saveNotes()
            return
        }

        // Backspace on a empty item: drop the checkbox first, keep the line
        if (event.key === 'Backspace' && input.value === '' && row.dataset.type === 'item') {
            event.preventDefault()
            setBlockType(row, 'text')
            saveNotes()
            return
        }

        // Backspace on an empty block: remove it (never the last one)
        if (event.key === 'Backspace' && input.value === '' && prev) {
            event.preventDefault()
            row.remove()
            focusBlock(prev)
            saveNotes()
            return
        }

        // Arrow up / down between blocks
        if (event.key === 'ArrowUp' && prev && (singleLine || input.selectionStart === 0)) {
            event.preventDefault()
            focusBlock(prev)
        }
        if (event.key === 'ArrowDown' && next && (singleLine || input.selectionStart === input.value.length)) {
            event.preventDefault()
            focusBlock(next, false)
        }
    })

    if (after) {
        after.insertAdjacentElement('afterend', row)
    } else {
        note.querySelector('.noteBody').appendChild(row)
    }

    autoGrow(input)
    return row
}

// Make textarea as tall as its content
function autoGrow(textarea) {
    textarea.style.height = 'auto'
    const lineH = parseFloat(getComputedStyle(textarea).lineHeight)
    const lines = Math.max(1, Math.round(textarea.scrollHeight / lineH))
    textarea.style.height = (lines * lineH ) + 'px'
}

// Collapse or expand a note to its header height, optionally animated
// Update: now when the note has no space below to expand, it will expand upwards instead
function setCollapsed(note, collapsed, animate = false) {
    const headerH = note.querySelector('.noteHeader').offsetHeight
    const fullH = parseInt(note.dataset.fullHeight)
    const top = parseInt(note.style.top) || 0
    const body = note.querySelector('.noteBody')
    if (animate) body.style.height = (fullH - headerH) + 'px'
    note.classList.toggle('animating', animate)

    if (collapsed) {
        // a flipped note keeps its header where it is
        if (note.classList.contains('flipUp')) {
            note.style.top = (top + fullH - headerH) + 'px'
            if (!animate) note.classList.remove('flipUp') // with animation, transitionend removes it
        }
        note.classList.add('collapsed')
        note.style.height = headerH + 'px'
    } else {
        const roomBelow = canvas.clientHeight - top
        const fitsBelow = fullH <= roomBelow
        const fitsAbove = top + headerH - fullH >= 0
        if (!fitsBelow && fitsAbove) {
            note.style.top = (top + headerH - fullH) + 'px'
            note.classList.add('flipUp')
        } 
        note.classList.remove('collapsed')
        note.style.height = fullH + 'px'
    }
    note.scrollTop = 0
}

// Function to create a note
function createNote({ x, y, color = NOTE_COLORS[0], title = '', width = 220, height = 200, blocks, text, items, collapsed = false, flipUp = false } ) {
    height = Math.max(height, 100)
    width = Math.max(width, 140)
    const note = document.createElement('div')
    note.className = 'note interactive'
    note.style.left = x + 'px'
    note.style.top = y + 'px'
    note.style.width = width + 'px'
    note.style.height = height + 'px'
    note.dataset.fullHeight = height
    note.style.zIndex = ++topZ
    note.classList.toggle('flipUp', flipUp && !collapsed)
    setNoteColor(note, color)

    note.innerHTML = `
        <div class="noteHeader">
            <button class="collapseNote" title="Colapsar / expandir"><svg><use href="#icon-chevron"/></svg></button>
            <input class="noteTitle" placeholder="Título" spellcheck="false">
            <button class="listNote" title="Agregar casilla"><svg><use href="#icon-check"/></svg></button>
            <button class="colorNote" title="Cambiar color"><svg><use href="#icon-drop"/></svg></button>
            <button class="deleteNote" title="Eliminar"><svg><use href="#icon-x"/></svg></button>
        </div>
        <div class="noteBody"></div>
        <div class="noteGrip" title="Redimensionar"><svg><use href="#icon-grip"/></svg></div>
    `

    // Collapse / expand
    note.querySelector('.collapseNote').addEventListener('click', () => {
        const collapsed = note.classList.contains('collapsed')
        if (!collapsed) note.dataset.fullHeight = note.offsetHeight   // remember the open height
        setCollapsed(note, !collapsed, true)
        saveNotes()
    })

    // Bring to front on any press (By z-index)
    note.addEventListener('pointerdown', () => {
        note.style.zIndex = ++topZ
    }, true)

    // drop the transition once it finishes, so resizing stays snappy
    note.addEventListener('transitionend', (event) => {
        if (event.target !== note || event.propertyName !== 'height') return
        note.classList.remove('animating')
        note.querySelector('.noteBody').style.height = ''
        if (note.classList.contains('collapsed')) note.classList.remove('flipUp')
    })

    // Cycle to the next color and save
    note.querySelector('.colorNote').addEventListener('click', () => {
        const next = (NOTE_COLORS.indexOf(note.dataset.color) + 1) % NOTE_COLORS.length
        setNoteColor(note, NOTE_COLORS[next])
        saveNotes()
    })

    // load initial title and save whenever the user types
    const titleInput = note.querySelector('.noteTitle')
    titleInput.value = title
    titleInput.addEventListener('input', saveNotes)

    // Delete note: asks for a second click unless note is empty
    const deleteBtn = note.querySelector('.deleteNote')
    let confirmTimer = null

    deleteBtn.addEventListener('click', () => {
        const isEmpty = titleInput.value.trim() === '' &&
            getBlocks(note).every(block => block.text.trim() === '')

        if (isEmpty || deleteBtn.classList.contains('confirm')) {
            clearTimeout(confirmTimer)
            note.remove()
            saveNotes()
            return
        }

        deleteBtn.classList.add('confirm')
        deleteBtn.title = 'Click de nuevo para borrar'
        confirmTimer = setTimeout(() => {
            deleteBtn.classList.remove('confirm')
            deleteBtn.title = 'Eliminar'
        }, 3000)
    })

    // Blocks: migrate old notes, and never leave a note empty
    if (!blocks) blocks = migrateBlocks({ text, items })
    if (blocks.length === 0) blocks.push({ type: 'text' })
    blocks.forEach(block => addBlock(note, block))

    // Header button: toggle the type of the focused block, or add an item at the end
    const listBtn = note.querySelector('.listNote')
    listBtn.addEventListener('pointerdown', (event) => event.preventDefault()) // keep focus in the textarea
    listBtn.addEventListener('click', () => {
        const row = note.lastRow?.isConnected ? note.lastRow : null
        if (row) {
            setBlockType(row, row.dataset.type === 'item' ? 'text' : 'item')
            focusBlock(row)
        } else {
            focusBlock(addBlock(note, { type: 'item' }))
        }
        saveNotes()
    })

    makeDraggable(note, note.querySelector('.noteHeader'), saveNotes)
    makeResizable(note, note.querySelector('.noteGrip'), 'se', saveNotes)

    // Invisible resize strips on every side and corner
    EDGE_DIRS.forEach(dir => {
        const edge = document.createElement('div')
        edge.className = `noteEdge ${dir}`
        note.appendChild(edge)
        makeResizable(note, edge, dir, saveNotes)
    })

    canvas.appendChild(note)
    if (collapsed) setCollapsed(note, true)
    clampToCanvas(note)
    note.querySelectorAll('textarea').forEach(autoGrow)

    new ResizeObserver(() => {
        note.querySelectorAll('textarea').forEach(autoGrow)
    }).observe(note)

    return note
}

// Create a note at a cascading position and focus it
function addNote() {
    noteCount++
    const note = createNote({ x: 120 + noteCount * 30, y: 120 + noteCount * 30 })
    focusBlock(note.querySelector('.block'))
    saveNotes()
}

// Load on start
async function loadNotes() {
    const saved = await window.api.loadNotes()
    saved.forEach(createNote)
    saveNotes()
}

// 5. Master bar

// Listener for the "+" sign in the master bar
addNoteBtn.addEventListener('click', addNote)

// Make masterBar draggable as well
const masterBar = document.querySelector('.masterBar')
makeDraggable(masterBar, masterBar)

// Visibility toggle logic
const toggleNotesBtn = document.getElementById('toggleNotes')
let notesVisible = true

function toggleNotes() {
    notesVisible = !notesVisible
    canvas.classList.toggle('notesHidden', !notesVisible)
    toggleNotesBtn.querySelector('use').setAttribute('href', notesVisible ? '#icon-eye' : '#icon-eye-off')
}

function toggleBar() {
    masterBar.classList.toggle('hidden')
    setHelp(false)
}

toggleNotesBtn.addEventListener('click', toggleNotes)

const editCanvasBtn = document.getElementById('editCanvas')

// Canvas edit mode on / off (bar button or global shortcut)
function toggleEditing() {
    canvas.classList.toggle('editing')
}

editCanvasBtn.addEventListener('click', toggleEditing)

// Help panel: shortcuts at hand
const helpBtn = document.getElementById('helpBtn')
const helpPanel = document.getElementById('helpPanel')

function setHelp(open) {
    helpPanel.classList.toggle('open', open)
    helpBtn.classList.toggle('active', open)
    if (!open) return
    // open upward if there's no room below the bar
    helpPanel.classList.remove('above')
    if (helpPanel.getBoundingClientRect().bottom > canvas.clientHeight) helpPanel.classList.add('above')
}

helpBtn.addEventListener('click', () => setHelp(!helpPanel.classList.contains('open')))

// close it: Esc, a click on a note, or switching to another app
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setHelp(false) })
document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#helpPanel, #helpBtn')) setHelp(false)
})
window.addEventListener('blur', () => setHelp(false))

// 6. Canvas: edit mode (move, resize, fit)

function makeWindowHandle(handle, mode) {
    let activePointer = null

    handle.addEventListener('pointerdown', (event) => {
        activePointer = event.pointerId
        dragging = true
        handle.setPointerCapture(event.pointerId)
        window.api.grabCanvas(mode)
    })

    // main reads the real cursor and does the math, the page only says "it moved"
    handle.addEventListener('pointermove', (event) => {
        if (event.pointerId !== activePointer) return
        window.api.dragCanvas().then(shiftContent)
    })

    const stop = () => {
        if (activePointer === null) return
        activePointer = null
        dragging = false
        window.api.saveCanvas()
        settleContent()
    }
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
}

// When the canvas grows or shrinks from its left / top side its corner moves:
// shift notes (and a dragged bar) the other way so they stay still on screen
function shiftContent({ dx, dy }) {
    if (dx || dy) {
        [...canvas.querySelectorAll('.note'), masterBar].forEach(element => {
            if (!element.style.left) return // the bar is still in its default centered spot
            element.style.left = (parseInt(element.style.left) - dx) + 'px'
            element.style.top = (parseInt(element.style.top) - dy) + 'px'
        })
    }
    if (!dragging) settleContent() // a late answer from main, after the gesture ended
}

// Once a canvas edit ends: keep every note inside and save
function settleContent() {
    canvas.querySelectorAll('.note').forEach(clampToCanvas)
    saveNotes()
}

makeWindowHandle(document.getElementById('moveHandle'), 'move')

makeWindowHandle(document.getElementById('resizeHandle'), 'se')

// Invisible strips on every side and corner of the canvas (edit mode only)
document.querySelectorAll('.canvasEdge').forEach(edge => makeWindowHandle(edge, edge.dataset.dir))

document.getElementById('fitHandle').addEventListener('click', () => {
    window.api.fitCanvas().then(shiftContent)
})

window.addEventListener('resize', () => {
    if (dragging) return // mid-gesture the notes wait, settleContent() runs when it ends
    canvas.querySelectorAll('.note').forEach(clampToCanvas)
    saveNotes()
})

// 7. Global shortcuts (messages from main)

// global shortcut activation
window.api.onAddNote(addNote)
window.api.onToggleNotes(toggleNotes)
window.api.onToggleBar(toggleBar)
window.api.onToggleEditing(toggleEditing)

// 8. Startup

loadNotes()