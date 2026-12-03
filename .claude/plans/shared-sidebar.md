# plan: move the sidebar plumbing into shared/

## context

memory and scratchpad each carry their own copy of the same sidebar
code: open/close/toggle, the 2 s refresh tick, the `ui.close`
bookkeeping, the toggle button and copy-path-with-toast
(`mods/memory/hooks/register.tsx:119-175`,
`mods/scratchpad/hooks/register.tsx:161-241`). docs/mods/memory.md already
says it's "built like scratchpad". [shared code](../../docs/shared-code.md)
says to move code into `shared/` once a second mod needs it. this
change does that. what the person sees doesn't change.

decisions taken: the lifecycle, the button and copyPath all move.
the sync stays as it is, so turn-markers gets an unused `sidebar.tsx`
and memory and scratchpad get an unused `colors.ts`. that costs
nothing at runtime, because `hooks.json` loads only `./register.tsx`.

## the helper: `shared/sidebar.tsx` (new)

a factory that each mod calls once, with its own pane and atom:

```ts
type SidebarConfig = {
  pane: string             // pane id
  title: string
  widthShare: number       // memory 0.25, scratchpad 0.2
  refreshMs: number        // 2000 in both
  isOpen: Atom<boolean>    // the mod's own atom, so state keys stay per mod
  refresh: ($: EngineInterface) => Promise<void>
}

export const sidebar = (config: SidebarConfig) => ({
  toggle($, terminalColumns),     // isPaneUp ? close : refresh, open, set isOpen
  refreshWhileUp($),              // session.start body: $.clock.every(refreshMs, ...)
  noteClosed($, paneId),          // ui.close body: clear isOpen if it's our pane
  toggleButton(elements, $, columns, look),  // look: isOpen => { label, icon }
})

export const copyPath = ($, item: { path: string; name: string }, surface) => ...
```

- the code moves over as it stands; nothing new is written. the
  "closing our own pane doesn't run our ui.close hook" comment moves
  with `close`. shared/ may keep comments.
- `on()` needs a literal event name
  ([mod api traps](../../docs/mod-api-traps.md#on-needs-a-literal-event-name)),
  so each mod keeps its own `on('session.start')`, `on('ui.close')`
  and `on('ui.render', { component: 'AbovePrompt' })` lines. their
  bodies shrink to one call each. the `hasSurvey` check stays in the
  mod's hook.
- the exact type of `elements` and how `look` is passed in get settled
  while writing it. keep few arguments, and no flag arguments.

## mods

- add an empty `hooks/shared/` to `mods/memory` and
  `mods/scratchpad`, then run `node scripts/sync-shared.ts`. never edit
  the copies.
- `mods/memory/hooks/register.tsx` and
  `mods/scratchpad/hooks/register.tsx`:
  - delete `isPaneUp`, `sidebarWidth`, `openSidebar`, `closeSidebar`,
    `toggleSidebar` and `copyPath`.
  - `import { sidebar, copyPath } from './shared/sidebar'`, and build
    one `const memorySidebar = sidebar({...})` (and a
    `scratchpadSidebar` the same way).
  - drop the constants the helper now owns: `WIDTH_SHARE` and
    `REFRESH_MS` move into the config literal.
  - memory's look: icon 🧠, label `Memory` / `Hide memory`.
    scratchpad's: 📁/📂, `Scratchpad` / `Hide scratchpad`.
  - scratchpad's `toggleFolder` still calls its own `refresh`.
- turn-markers changes only through the sync: it gets a copy of
  `sidebar.tsx`.
- versions: behaviour doesn't change, so per
  [versions and publishing](../../docs/versions-and-publishing.md)
  no bump.

## tests: agree on these before writing code

the existing tests are black-box (they mount the mod), so they should
pass unchanged. these new tests cover shared behaviour that no test
covers today. add them to both `memory.test.ts` and
`scratchpad.test.ts`, on both surfaces, one assert each:

| test name | asserts |
| --- | --- |
| `the toggle is hidden while a survey shows` | the band renders no `toggle` button when `hasSurvey: true` |
| `closing the pane offers to show the sidebar again` | after the host's `ui.close` for the pane, the toggle's label is the closed one |
| `an open pane shows a new file after one refresh` | with `mock.clock`: add a file, `advance(REFRESH_MS)`, and the pane lists it |
| `an open pane doesn't refresh before the interval` | `advance(REFRESH_MS - 1)`, and the new file isn't listed (the at-the-limit check) |
| `a closed pane isn't refreshed` | pane closed, `advance(REFRESH_MS)`, and no `fs.list` of the folder happens after the close |
| `a failed copy says why in a toast` | `ui.copy` answers `isCopied: false` with a reason, and the toast is `Couldn't copy: <reason>` |

memory only, to match scratchpad's existing tests:
`the toggle offers to show a closed sidebar` and
`copying a path says so in a toast`.

break each helper function once on purpose, for example by inverting
the `isPaneUp` check or skipping `noteClosed`. one of the new tests
has to go red each time.

## docs (same change)

- `docs/shared-code.md`: "today it holds the palette" becomes the
  palette and the sidebar. update the sync source date.
- `docs/mods/memory.md`: replace "built like scratchpad: same toggle…"
  with the fact that both use `shared/sidebar.tsx`. bump its sources'
  symbols and dates, and the test count.
- `docs/mods/scratchpad.md`: the `code` source lists `toggleSidebar`,
  which moves, so update it. update the test count. "staying current"
  and "closing" still describe the behaviour, so point "closing" at
  the shared helper.
- optional: a short `docs/sidebar.md` (or a section in
  shared-code.md) that both mod docs link to, instead of each
  restating the lifecycle. decide while writing. lean toward a section
  in shared-code.md to keep the bundle small.

## verification

1. `node scripts/sync-shared.ts --check`: clean.
2. `claude plugin validate .`, then `claude plugin validate mods/memory`,
   `mods/scratchpad` and `mods/turn-markers`: no warnings.
3. `claude plugin test` on all three mods (turn-markers too, since its
   `hooks/shared/` changed). everything should be green, old and new
   tests.
4. live: `claude --plugin-dir mods/memory` and
   `claude --plugin-dir mods/scratchpad`. toggle open and closed, close
   the pane by hand and check the label resets, add a file while it's
   open and see it appear, and press a row to copy its path.
5. branch, then open a pr. nothing goes to main directly.
