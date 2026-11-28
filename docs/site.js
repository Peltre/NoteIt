// 1. Nav

// Show the nav's bottom line once the page scrolls
const navShell = document.getElementById('navShell')
const onScroll = () => navShell.classList.toggle('scrolled', window.scrollY > 8)
window.addEventListener('scroll', onScroll, { passive: true })
onScroll()

// Phones: the burger opens the links as a dropdown; a link, Esc or a tap outside closes it
const navToggle = document.getElementById('navToggle')

function setMenu(open) {
    navShell.classList.toggle('open', open)
    navToggle.setAttribute('aria-expanded', String(open))
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu')
}

navToggle.addEventListener('click', () => setMenu(!navShell.classList.contains('open')))
document.getElementById('navMenu').addEventListener('click', (event) => {
    if (event.target.closest('a')) setMenu(false)
})
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setMenu(false) })
document.addEventListener('click', (event) => { if (!navShell.contains(event.target)) setMenu(false) })

// 2. Demo copy

// One entry per language: the page's lang picks it, so a language switch only has to change <html lang>
const DEMO_TEXT = {
    en: {
        doc: 'Q4 forecast',
        tabs: ['File', 'Home', 'Insert'],
        sheet: 'Q4',
        head: ['Region', 'Oct', 'Nov', 'Dec', 'Q4'],
        regions: ['North', 'South', 'Central', 'West', 'Online'],
        total: 'Total',
        sum: 'SUM',
        chart: 'Q4 by month',
        noteA: 'This week',
        itemsA: ['Update Q4 forecast', "Review Luis's slides", 'Book room 3B'],
        line1: 'Check Q4 totals',
        line2: 'Send Andre the deck',
        play: 'Play demo',
        pause: 'Pause demo'
    },
    es: {
        doc: 'Pronóstico Q4',
        tabs: ['Archivo', 'Inicio', 'Insertar'],
        sheet: 'Q4',
        head: ['Región', 'Oct', 'Nov', 'Dic', 'Q4'],
        regions: ['Norte', 'Sur', 'Centro', 'Oeste', 'En línea'],
        total: 'Total',
        sum: 'SUMA',
        chart: 'Q4 por mes',
        noteA: 'Esta semana',
        itemsA: ['Actualizar forecast', 'Revisar slides Luis', 'Apartar sala 3B'],
        line1: 'Revisar totales Q4',
        line2: 'Mandar deck a Andre',
        play: 'Reproducir demo',
        pause: 'Pausar demo'
    }
}
const T = DEMO_TEXT[document.documentElement.lang] || DEMO_TEXT.en

// The app's own placeholders, shown as the app shows them
const APP_UI = { title: 'Título', line: 'Escribe aquí...' }

// Sales per region for Oct, Nov, Dec (in $k); totals are computed, so the sheet always adds up
const FORECAST = [
    [41.2, 42.8, 44.4],
    [30.1, 32.0, 34.1],
    [46.0, 47.5, 49.2],
    [28.4, 29.6, 30.9],
    [64.8, 70.1, 75.4]
]

// 3. Demo stage

const STAGE_W = 600 // the stage is drawn as a 600x440 screen and scaled to the box
const SPEED = 1.15 // every move, pause and keystroke runs this much faster
const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']
const SHEET_ROWS = 18
const TOTAL_ROW = FORECAST.length + 2
const TOTAL_REF = 'E' + TOTAL_ROW // the Q4 total starts empty: the demo writes its formula
const BELOW_TOTAL = 'E' + (TOTAL_ROW + 1) // where the selection lands after Enter
const NEW_NOTE = { x: 250, y: 140 } // where the app drops a new note (default 220x200), over the table
const NOTE_SIZE = { width: 230, height: 120 } // resized to something compact...
const NOTE_SPOT = { x: 356, y: 290 } // ...and parked in the bottom right corner

const $ = (id) => document.getElementById(id)
const demo = $('demo')
const stage = $('stage')
const cursor = $('sCursor')
const notes = $('sNotes')
const noteA = $('sNoteA')
const noteB = $('sNoteB')
const rowsB = $('sRowsB')
const plusBtn = $('sPlus')
const eyeBtn = $('sEyeBtn')
const eye = $('sEye')
const nameBox = $('sName')
const formulaBox = $('sFormula')
const playBtn = $('playBtn')

new ResizeObserver(([entry]) => {
    stage.style.transform = `scale(${entry.contentRect.width / STAGE_W})`
}).observe(demo)

const sum = (values) => values.reduce((a, b) => a + b, 0)
const fmt = (n) => n.toFixed(1)

// Build the grid: header row, then the table in A1:E7, then empty cells
const cells = {}
const colHeads = {}
const rowHeads = {}
const formulas = {}
let totalValue = ''

function buildSheet() {
    const grid = $('sGrid')
    const add = (text, cls) => {
        const el = document.createElement('div')
        el.className = 'c ' + cls
        el.textContent = text
        grid.appendChild(el)
        return el
    }

    const monthTotals = [0, 1, 2].map(m => sum(FORECAST.map(region => region[m])))
    const table = [
        T.head,
        ...FORECAST.map((months, i) => [T.regions[i], ...months.map(fmt), fmt(sum(months))]),
        [T.total, ...monthTotals.map(fmt), fmt(sum(monthTotals))]
    ]

    add('', 'rim')
    COLS.forEach(col => { colHeads[col] = add(col, 'rim') })

    for (let r = 1; r <= SHEET_ROWS; r++) {
        rowHeads[r] = add(r, 'rim')
        const values = table[r - 1] || []
        COLS.forEach((col, c) => {
            const inTable = c < 5 && r <= TOTAL_ROW
            const cls = [c > 0 ? 'num' : '', r === 1 && inTable ? 'head' : '', r === TOTAL_ROW && inTable ? 'total' : ''].join(' ')
            cells[col + r] = add(values[c] ?? '', cls)
        })
    }

    totalValue = cells[TOTAL_REF].textContent
    cells[TOTAL_REF].textContent = ''

    // Chart: one bar per month, drawn to scale from zero
    const tallest = Math.max(...monthTotals)
    $('sBars').innerHTML = monthTotals.map((total, m) =>
        `<div><span>${fmt(total)}</span><i style="height:${Math.round(total / tallest * 64)}px"></i><span>${T.head[m + 1]}</span></div>`
    ).join('')
}

function selectCell(ref) {
    Object.values(cells).forEach(el => el.classList.remove('sel'))
    Object.values(colHeads).concat(Object.values(rowHeads)).forEach(el => el.classList.remove('hl'))
    cells[ref].classList.add('sel')
    colHeads[ref[0]].classList.add('hl')
    rowHeads[ref.slice(1)].classList.add('hl')
    nameBox.textContent = ref
    formulaBox.textContent = formulas[ref] ?? cells[ref].textContent
}

// Write the Q4 total like a person would: type the formula in the cell, Enter, the value shows up
async function writeTotal() {
    const cell = cells[TOTAL_REF]
    const formula = `=${T.sum}(E2:E${TOTAL_ROW - 1})`
    cell.classList.add('editing')
    await type(cell, formula, 45, () => { formulaBox.textContent = cell.textContent })
    await wait(300)
    cell.classList.remove('editing')
    cell.textContent = totalValue
    formulas[TOTAL_REF] = formula
    cell.classList.add('fresh')
    selectCell(BELOW_TOTAL)
}

// Clear it again as the round ends, so the next round can write it
async function clearTotal() {
    const cell = cells[TOTAL_REF]
    cell.classList.add('clearing')
    await wait(400)
    cell.textContent = ''
    cell.classList.remove('clearing', 'fresh')
    delete formulas[TOTAL_REF]
}

// Fill every string from the chosen language
$('sDoc').textContent = T.doc
document.querySelectorAll('#sTabs span').forEach((el, i) => { el.textContent = T.tabs[i] })
$('sSheetTab').textContent = T.sheet
$('sChartTitle').textContent = T.chart
$('sTitleA').textContent = T.noteA
noteA.querySelectorAll('[data-a] .t').forEach((el, i) => { el.textContent = T.itemsA[i] })
noteB.querySelector('.s-title').dataset.placeholder = APP_UI.title
buildSheet()

// 4. Demo clock: play / pause

// The script only moves while the demo is on screen, the tab is visible and nobody paused it
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
let paused = reduceMotion
let onScreen = true
let wake = null

const held = () => paused || !onScreen || document.hidden

function release() {
    if (held() || !wake) return
    const resume = wake
    wake = null
    resume()
}

async function hold() {
    while (held()) await new Promise(resolve => { wake = resolve })
}

// Script time: every duration in the script is divided by SPEED here
async function wait(ms) {
    let left = ms / SPEED
    while (left > 0) {
        await hold()
        const step = Math.min(left, 40)
        await new Promise(resolve => setTimeout(resolve, step))
        left -= step
    }
}

new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting
    release()
}).observe(demo)

document.addEventListener('visibilitychange', release)

function setPlayButton() {
    playBtn.setAttribute('aria-label', paused ? T.play : T.pause)
    playBtn.querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause')
}

playBtn.addEventListener('click', () => {
    paused = !paused
    setPlayButton()
    release()
})

setPlayButton()

// 5. Demo actions

let cursorX = 0
let cursorY = 0

// Center of any element in stage units
function centerOf(el) {
    const box = el.getBoundingClientRect()
    const area = stage.getBoundingClientRect()
    const k = area.width / STAGE_W
    return [(box.left + box.width / 2 - area.left) / k, (box.top + box.height / 2 - area.top) / k]
}

function place(x, y, ms) {
    cursorX = x
    cursorY = y
    cursor.style.transitionDuration = ms / SPEED + 'ms'
    cursor.style.transform = `translate(${x - 2}px, ${y - 2}px)`
}

async function moveToPoint(x, y, ms = 800) {
    place(x, y, ms)
    await wait(ms + 80)
}

async function moveTo(el, ms) {
    const [x, y] = centerOf(el)
    await moveToPoint(x, y, ms)
}

async function click(target = null) {
    cursor.classList.add('down')
    if (target) target.classList.add('press')
    const ripple = document.createElement('div')
    ripple.className = 's-ripple'
    ripple.style.left = cursorX + 'px'
    ripple.style.top = cursorY + 'px'
    stage.appendChild(ripple)
    setTimeout(() => ripple.remove(), 600)
    await wait(150)
    cursor.classList.remove('down')
    if (target) setTimeout(() => target.classList.remove('press'), 150)
}

// Press, glide the cursor and the note together, release (used for both drag and resize)
async function glide(note, mode, dx, dy, apply, ms) {
    cursor.classList.add('down')
    await wait(160)
    note.style.setProperty('--move', ms / SPEED + 'ms')
    note.classList.add(mode)
    place(cursorX + dx, cursorY + dy, ms)
    apply()
    await wait(ms + 80)
    note.classList.remove(mode)
    cursor.classList.remove('down')
}

// Drag a note by the free space of its header, like the app (title and buttons don't drag)
async function dragNote(note, to, ms = 1000) {
    await moveToPoint(note.offsetLeft + 100, note.offsetTop + 19, 750)
    await glide(note, 'moving', to.x - note.offsetLeft, to.y - note.offsetTop, () => {
        note.style.left = to.x + 'px'
        note.style.top = to.y + 'px'
    }, ms)
}

// Resize a note from its bottom right grip, with the diagonal resize cursor
async function resizeNote(note, to, ms = 800) {
    await moveTo(note.querySelector('.s-grip'), 750)
    cursor.classList.add('resize')
    await glide(note, 'sizing', to.width - note.offsetWidth, to.height - note.offsetHeight, () => {
        note.style.width = to.width + 'px'
        note.style.height = to.height + 'px'
    }, ms)
    await wait(120)
    cursor.classList.remove('resize')
}

// Uneven typing reads as a person, not a machine: a little jitter, a beat after each word
async function type(el, text, speed = 55, onType = null) {
    for (const ch of text) {
        el.textContent += ch
        if (onType) onType()
        await wait(speed - 20 + Math.random() * 45 + (ch === ' ' ? 60 : 0))
    }
}

// Rows of the new note behave like the app: text lines, turned into items from the header button
function addRow(type = 'text', text = '') {
    const row = document.createElement('div')
    row.className = 's-row' + (type === 'item' ? ' item' : '')
    row.innerHTML = '<span class="box"></span><span class="t"></span>'
    row.querySelector('.t').textContent = text
    row.querySelector('.t').dataset.placeholder = APP_UI.line
    rowsB.appendChild(row)
    return row
}

// Point just past the end of a line's text, where a click leaves the caret
function endOf(row) {
    const box = textOf(row).getBoundingClientRect()
    const area = stage.getBoundingClientRect()
    const k = area.width / STAGE_W
    return [(box.right - area.left) / k + 3, (box.top + box.height / 2 - area.top) / k]
}

const textOf = (row) => row.querySelector('.t')
const boxOf = (row) => row.querySelector('.box')

function caretOn(row) {
    rowsB.querySelectorAll('.caret').forEach(el => el.classList.remove('caret'))
    if (row) textOf(row).classList.add('caret')
}

// A fresh note at the app's default size and drop position, shown at once like the app
function showNoteB() {
    rowsB.innerHTML = ''
    noteB.style.left = NEW_NOTE.x + 'px'
    noteB.style.top = NEW_NOTE.y + 'px'
    noteB.style.width = ''
    noteB.style.height = ''
    noteB.style.zIndex = 3 // newest note on top, always under the bar and the cursor
    noteB.hidden = false
}

function setNotesHidden(hidden) {
    notes.classList.toggle('off', hidden)
    eye.setAttribute('href', hidden ? '#i-eye-off' : '#i-eye')
}

// Delete like the app: a note with text asks for a second click on the red button
async function deleteNoteB() {
    const deleteBtn = noteB.querySelector('.del')
    await moveTo(deleteBtn, 750)
    await click()
    deleteBtn.classList.add('confirm')
    await wait(550)
    await click()
    deleteBtn.classList.remove('confirm')
    noteB.hidden = true // the app removes it at once
    await clearTotal()
}

// 6. Demo script

// Resting frame for reduced motion: the finished scene, at once
if (reduceMotion) {
    showNoteB()
    Object.assign(noteB.style, { left: NOTE_SPOT.x + 'px', top: NOTE_SPOT.y + 'px', width: NOTE_SIZE.width + 'px', height: NOTE_SIZE.height + 'px' })
    addRow('item', T.line1).classList.add('done')
    addRow('item', T.line2)
    cells[TOTAL_REF].textContent = totalValue
    formulas[TOTAL_REF] = `=${T.sum}(E2:E${TOTAL_ROW - 1})`
}
selectCell(BELOW_TOTAL)
place(500, 330, 0)

async function playDemo() {
    await hold()
    await wait(600)
    for (;;) {
        // A new note from the control bar lands over the table
        await moveTo(plusBtn, 850)
        await click(plusBtn)
        showNoteB()
        const first = addRow()
        await wait(250)

        // Click inside the note to start typing on its first line
        await moveTo(first, 600)
        await click()
        caretOn(first)
        await wait(250)
        await type(textOf(first), T.line1)
        await wait(300)

        // The header check button turns that line into an item; the caret is gone after it
        const listBtn = noteB.querySelector('.list')
        await moveTo(listBtn, 700)
        await click(listBtn)
        first.classList.add('item')
        caretOn(null)
        await wait(350)

        // Click back at the end of the line, then Enter brings the next item
        await moveToPoint(...endOf(first), 650)
        await click()
        caretOn(first)
        await wait(350)
        const second = addRow('item')
        caretOn(second)
        await wait(200)
        await type(textOf(second), T.line2)
        caretOn(null)
        await wait(350)

        // Too big and in the way: shrink it from the grip, then park it in the corner
        await resizeNote(noteB, NOTE_SIZE)
        await wait(200)
        await dragNote(noteB, NOTE_SPOT)
        await wait(300)

        // A click on the sheet lands on the spreadsheet, not on the notes canvas: fill in the Q4 total
        await moveTo(cells[TOTAL_REF], 800)
        await click()
        selectCell(TOTAL_REF)
        await wait(300)
        await writeTotal()
        await wait(600)

        // Totals checked, so tick that item off
        await moveTo(boxOf(first), 800)
        await click()
        first.classList.add('done')
        await wait(700)

        // Hide every note from the bar, then bring them back
        await moveTo(eyeBtn, 850)
        await click(eyeBtn)
        setNotesHidden(true)
        await wait(1100)
        await click(eyeBtn)
        setNotesHidden(false)
        await wait(600)

        // Done with it: delete, and the next round starts from here
        await deleteNoteB()
        await wait(500)
    }
}

playDemo()
