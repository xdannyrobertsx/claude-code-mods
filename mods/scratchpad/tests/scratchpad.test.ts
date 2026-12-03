import { expect, test } from 'claude-code/testing'
import type { Engine, Mounted } from 'claude-code/testing'
import type { FsEntry, On, RenderSurface } from 'claude-code'

const USER_DIR = '/private/tmp/claude-502'
const SESSION_ID = 'sess-1'
const ROOT = `${USER_DIR}/-proj/${SESSION_ID}/scratchpad`
const REAL_SESSION_ID = 'b25cfda4-b722-430b-9ce6-d79439ba69d7'
const REAL_SHORT_SCRATCHPAD = `${USER_DIR}/s/907799370891/scratchpad`
const SESSION_ID_WITH_A_SHORT_HASH = '00000000-0000-4000-9122-10f47deb5116'
const ZERO_PADDED_SHORT_SCRATCHPAD = `${USER_DIR}/s/035403442020/scratchpad`
const SCROLL = { offset: 0, bodyRows: 20 }
const TERMINAL_COLUMNS = 254
const FIFTH_OF_TERMINAL = 51
const FOLDER_CLOSED = '📁'
const FOLDER_OPEN = '📂'
const MAX_ENTRIES = 2000

const entry = (name: string, kind: FsEntry['kind']): FsEntry => ({
  name,
  kind,
  size: 0,
  mtimeMs: 0,
  isLink: false,
})

const TMP_FOLDERS = [entry('claude-502', 'dir'), entry('other', 'dir')]

const TREE: Record<string, FsEntry[]> = {
  [ROOT]: [entry('.env', 'file'), entry('notes.md', 'file'), entry('out', 'dir')],
  [`${ROOT}/out`]: [entry('a.txt', 'file')],
}

const manyFiles = (count: number) =>
  Array.from({ length: count }, (_, index) => entry(`file-${index}.txt`, 'file'))

const HUGE_FOLDER_BESIDE_A_FILE: Record<string, FsEntry[]> = {
  [ROOT]: [entry('huge', 'dir'), entry('notes.md', 'file')],
  [`${ROOT}/huge`]: manyFiles(MAX_ENTRIES + 1),
}

const HUGE_FOLDER_BESIDE_A_FOLDER: Record<string, FsEntry[]> = {
  [ROOT]: [entry('a', 'dir'), entry('b', 'dir')],
  [`${ROOT}/a`]: manyFiles(MAX_ENTRIES),
  [`${ROOT}/b`]: [entry('deep.txt', 'file')],
}

const leftOutMarkerOf = (dir: string) => `${dir}/`

const firstFolderUnder = (parent: string, path: string) => path.slice(parent.length + 1).replace(/\/.*$/, '')

const fakeHost = (
  on: On,
  { hasScratchpad = true, sessionId = SESSION_ID, scratchpad = ROOT, tree = TREE } = {},
) => {
  const host = {
    isUp: false,
    openedColumns: undefined as number | undefined,
    copied: [] as string[],
    toasts: [] as string[],
  }

  on('session.id', () => ({ value: sessionId }))
  on('session.root', () => ({ value: '/proj' }))
  on('session.cwd', () => ({ value: '/proj' }))
  const listing = (path: string) => {
    if (path === '/private/tmp') return TMP_FOLDERS
    if (path === USER_DIR) return [entry(firstFolderUnder(USER_DIR, scratchpad), 'dir')]
    return tree[path.replace(scratchpad, ROOT)] ?? []
  }

  on('fs.list', ($, e) => ({ value: listing(e.path) }))
  on('fs.exists', ($, e) => ({ value: hasScratchpad && e.path === scratchpad }))
  on('ui.panes', () => ({
    value: host.isUp
      ? [{ id: 'scratchpad', title: 'Scratchpad', isShown: true, isFocused: false, isPlaced: true }]
      : [],
  }))
  on('ui.open', ($, e) => {
    host.isUp = true
    host.openedColumns = e.columns
    return { value: { isPlaced: true as const } }
  })
  on('ui.close', () => {
    host.isUp = false
    return { value: undefined }
  })
  on('ui.copy', ($, e) => {
    host.copied.push(e.text)
    return { value: { isCopied: true as const } }
  })
  on('ui.toast', ($, e) => {
    host.toasts.push(e.text)
    return { value: undefined }
  })

  return host
}

const mountBand = ($: Engine, surface: RenderSurface) =>
  $.ui.mount({
    plugin: 'scratchpad',
    surface,
    component: 'AbovePrompt',
    viewport: { columns: TERMINAL_COLUMNS, rows: 60 },
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 3,
      bodyColumns: 80,
      scroll: SCROLL,
      view: {},
    },
  })

const mountPane = ($: Engine, surface: RenderSurface) =>
  $.ui.mount({
    plugin: 'scratchpad',
    surface,
    component: 'Pane',
    requestId: 'scratchpad',
    props: {
      title: 'Scratchpad',
      isFocused: false,
      bodyColumns: 40,
      placement: 'dock',
      scroll: SCROLL,
      view: {},
    },
  })

const openSidebar = async ($: Engine, surface: RenderSurface) => {
  const band = await mountBand($, surface)
  await band.press({ key: 'toggle' })
  return band
}

const openPane = async ($: Engine, surface: RenderSurface) => {
  await openSidebar($, surface)
  return mountPane($, surface)
}

const styleOf = async (pane: Pick<Mounted, 'find'>, name: RegExp) =>
  (await pane.find({ type: 'Text', text: name }))?.props

for (const surface of ['terminal', 'desktop'] as const) {
  test(`a closed sidebar shows a closed folder (${surface})`, async ($, on) => {
    fakeHost(on)
    const band = await mountBand($, surface)
    expect(await band.find({ type: 'Text', text: new RegExp(FOLDER_CLOSED) })).toBeDefined()
  })

  test(`the folder icon opens with the sidebar (${surface})`, async ($, on) => {
    fakeHost(on)
    const band = await openSidebar($, surface)
    expect(await band.find({ type: 'Text', text: new RegExp(FOLDER_OPEN) })).toBeDefined()
  })

  test(`the toggle opens the sidebar (${surface})`, async ($, on) => {
    const host = fakeHost(on)
    await openSidebar($, surface)
    expect(host.isUp).toBe(true)
  })

  test(`the sidebar takes a fifth of the terminal's width (${surface})`, async ($, on) => {
    const host = fakeHost(on)
    await openSidebar($, surface)
    expect(host.openedColumns).toBe(FIFTH_OF_TERMINAL)
  })

  test(`the toggle offers to hide an open sidebar (${surface})`, async ($, on) => {
    fakeHost(on)
    const band = await openSidebar($, surface)
    expect((await band.find({ key: 'toggle' }))?.props.label).toBe('Hide scratchpad')
  })

  test(`the toggle closes an open sidebar (${surface})`, async ($, on) => {
    const host = fakeHost(on)
    const band = await openSidebar($, surface)
    await band.press({ key: 'toggle' })
    expect(host.isUp).toBe(false)
  })

  test(`the toggle offers to show a closed sidebar (${surface})`, async ($, on) => {
    fakeHost(on)
    const band = await openSidebar($, surface)
    await band.press({ key: 'toggle' })
    expect((await band.find({ key: 'toggle' }))?.props.label).toBe('Scratchpad')
  })

  test(`the pane lists files inside folders (${surface})`, async ($, on) => {
    fakeHost(on)
    const pane = await openPane($, surface)
    expect(await pane.find({ key: `${ROOT}/out/a.txt` })).toBeDefined()
  })

  test(`folders are bold (${surface})`, async ($, on) => {
    fakeHost(on)
    const pane = await openPane($, surface)
    expect(await styleOf(pane, /out\/$/)).toMatchObject({ bold: true })
  })

  test(`dotfiles are dim (${surface})`, async ($, on) => {
    fakeHost(on)
    const pane = await openPane($, surface)
    expect(await styleOf(pane, /\.env$/)).toMatchObject({ dimColor: true })
  })

  test(`other files are plain (${surface})`, async ($, on) => {
    fakeHost(on)
    const pane = await openPane($, surface)
    const style = await styleOf(pane, /notes\.md$/)
    expect({ bold: Boolean(style?.bold), dimColor: Boolean(style?.dimColor), color: style?.color }).toEqual({
      bold: false,
      dimColor: false,
      color: undefined,
    })
  })

  test(`pressing a folder collapses it (${surface})`, async ($, on) => {
    fakeHost(on)
    const pane = await openPane($, surface)
    await pane.press({ key: `${ROOT}/out` })
    expect(await pane.find({ key: `${ROOT}/out/a.txt` })).toBeUndefined()
  })

  test(`pressing a collapsed folder expands it (${surface})`, async ($, on) => {
    fakeHost(on)
    const pane = await openPane($, surface)
    await pane.press({ key: `${ROOT}/out` })
    await pane.press({ key: `${ROOT}/out` })
    expect(await pane.find({ key: `${ROOT}/out/a.txt` })).toBeDefined()
  })

  test(`a huge folder doesn't hide the files beside it (${surface})`, async ($, on) => {
    fakeHost(on, { tree: HUGE_FOLDER_BESIDE_A_FILE })
    const pane = await openPane($, surface)
    expect(await pane.find({ key: `${ROOT}/notes.md` })).toBeDefined()
  })

  test(`collapsing a folder makes room for what it crowded out (${surface})`, async ($, on) => {
    fakeHost(on, { tree: HUGE_FOLDER_BESIDE_A_FOLDER })
    const pane = await openPane($, surface)
    await pane.press({ key: `${ROOT}/a` })
    expect(await pane.find({ key: `${ROOT}/b/deep.txt` })).toBeDefined()
  })

  test(`a folder cut short by the limit ends in a marker (${surface})`, async ($, on) => {
    fakeHost(on, { tree: HUGE_FOLDER_BESIDE_A_FILE })
    const pane = await openPane($, surface)
    expect(await pane.find({ key: leftOutMarkerOf(`${ROOT}/huge`) })).toBeDefined()
  })

  test(`a folder the limit never reached shows a marker (${surface})`, async ($, on) => {
    fakeHost(on, { tree: HUGE_FOLDER_BESIDE_A_FOLDER })
    const pane = await openPane($, surface)
    expect(await pane.find({ key: leftOutMarkerOf(`${ROOT}/b`) })).toBeDefined()
  })

  test(`a fully listed folder has no marker (${surface})`, async ($, on) => {
    fakeHost(on)
    const pane = await openPane($, surface)
    expect(await pane.find({ key: leftOutMarkerOf(`${ROOT}/out`) })).toBeUndefined()
  })

  test(`the marker is dim (${surface})`, async ($, on) => {
    fakeHost(on, { tree: HUGE_FOLDER_BESIDE_A_FILE })
    const pane = await openPane($, surface)
    expect(await styleOf(pane, /…$/)).toMatchObject({ dimColor: true })
  })

  test(`pressing a file copies its full path (${surface})`, async ($, on) => {
    const host = fakeHost(on)
    const pane = await openPane($, surface)
    await pane.press({ key: `${ROOT}/notes.md` })
    expect(host.copied).toEqual([`${ROOT}/notes.md`])
  })

  test(`copying a path says so in a toast (${surface})`, async ($, on) => {
    const host = fakeHost(on)
    const pane = await openPane($, surface)
    await pane.press({ key: `${ROOT}/notes.md` })
    expect(host.toasts).toEqual(['Copied path of notes.md'])
  })

  test(`it finds a scratchpad filed under the folder the session started in (${surface})`, async ($, on) => {
    const started = `${USER_DIR}/-somewhere-else/${SESSION_ID}/scratchpad`
    fakeHost(on, { scratchpad: started })
    const pane = await openPane($, surface)
    expect(await pane.find({ key: `${started}/out/a.txt` })).toBeDefined()
  })

  test(`it finds a scratchpad filed under the session's short id (${surface})`, async ($, on) => {
    fakeHost(on, { sessionId: REAL_SESSION_ID, scratchpad: REAL_SHORT_SCRATCHPAD })
    const pane = await openPane($, surface)
    expect(await pane.find({ key: `${REAL_SHORT_SCRATCHPAD}/out/a.txt` })).toBeDefined()
  })

  test(`the short id ignores the session id's case (${surface})`, async ($, on) => {
    fakeHost(on, { sessionId: REAL_SESSION_ID.toUpperCase(), scratchpad: REAL_SHORT_SCRATCHPAD })
    const pane = await openPane($, surface)
    expect(await pane.find({ key: `${REAL_SHORT_SCRATCHPAD}/out/a.txt` })).toBeDefined()
  })

  test(`a short id below twelve digits keeps its leading zeros (${surface})`, async ($, on) => {
    fakeHost(on, { sessionId: SESSION_ID_WITH_A_SHORT_HASH, scratchpad: ZERO_PADDED_SHORT_SCRATCHPAD })
    const pane = await openPane($, surface)
    expect(await pane.find({ key: `${ZERO_PADDED_SHORT_SCRATCHPAD}/out/a.txt` })).toBeDefined()
  })

  test(`a session without a scratchpad says it couldn't find one (${surface})`, async ($, on) => {
    fakeHost(on, { hasScratchpad: false })
    const pane = await openPane($, surface)
    expect(await pane.find({ type: 'Text', text: /Couldn't find/ })).toBeDefined()
  })
}
