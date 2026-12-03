# plan: open a pressed file in the person's editor

## context

pressing a file in the memory or scratchpad sidebar copies its path,
and that stays the default. this plan adds an opt-in switch: with
`CLAUDE_MODS_OPEN_IN_EDITOR=1`, a press opens the file in `$VISUAL`,
or `$EDITOR` if `VISUAL` isn't set. when the editor can't open, the
press falls back to copying the path, and a toast says why.

depends on [shared-sidebar](shared-sidebar.md): the press handling
lives in `shared/sidebar.tsx`, so both mods get this from one change.
do that plan first.

## what the api gives us

all from the `claude-code` type declarations; nothing here has been
checked live yet:

- `$.env.get('<literal>')` gives the value or `undefined`. names must
  be string literals, and `claude plugin validate` lists them
  ([mod api traps](../../docs/mod-api-traps.md#on-needs-a-literal-event-name)
  has the same rule for `on()`).
- `$.process.run(argv, { terminal: true })` hands the terminal to the
  child "as an external editor gets it": drawing and input pause until
  it exits, there's no time limit, and no shell runs. it rejects:
  - on the desktop app and on windows
  - with remote input
  - while another program or a question to the person holds the
    terminal

  those rejections are the fallback cases.

## behaviour

| situation | press does |
| --- | --- |
| `CLAUDE_MODS_OPEN_IN_EDITOR` unset, empty or `0` | copies the path, as today |
| `=1` with `VISUAL`/`EDITOR` set | runs the editor on the file, with the terminal |
| `=1`, no editor set (or only spaces) | copies, with the toast `No $VISUAL or $EDITOR set; copied path of <name>` |
| `=1`, `process.run` rejects | copies, with the toast `Couldn't open <name> in <editor>: <reason>; copied its path` |
| `=1`, the editor exits non-zero | the toast `<editor> exited with <code>`, no copy, because the editor did run |
| any other value, e.g. `yes` | copies, with the toast `CLAUDE_MODS_OPEN_IN_EDITOR must be 1 or 0, not "yes"` (fails loudly) |

- the editor command is split on whitespace, so `code -w` gives
  `['code', '-w', <path>]`. a quoted editor path with spaces isn't
  supported; it fails to start, and the press falls back to copying
  with a toast. the README says so.
- read the variables on each press, not once per session, so a change
  made with `$.env.set` or a settings reload takes effect.
- folders in scratchpad still collapse and expand, and `…` rows still
  can't be pressed. only file rows change.

## code

- `shared/sidebar.tsx`: `copyPath` becomes `pressFile($, item, surface)`.
  it picks open-or-copy, and keeps copying as its own function.
  constants: `OPEN_IN_EDITOR_ON = '1'` and `OPEN_IN_EDITOR_OFF = '0'`.
  small functions: `editorCommand` (`VISUAL` ?? `EDITOR`, trimmed and
  split), `openInEditor`, `copyPath`. each `$.env.get` call names its
  variable literally.
- `mods/memory/hooks/register.tsx` and
  `mods/scratchpad/hooks/register.tsx`: the `onPress` of file rows
  calls `pressFile` instead of `copyPath`.
- run `node scripts/sync-shared.ts`. never edit the copies.
- versions: a behaviour change, so bump `memory` and `scratchpad` to
  `0.2.0` ([versions and publishing](../../docs/versions-and-publishing.md)).
  turn-markers only gets the synced file and doesn't load it, so no
  bump.

## tests: agree on these before writing code

add them to `memory.test.ts` and `scratchpad.test.ts`. the fake host
answers `env.get` for the three names and records `process.run`
calls (argv and init); a flag makes it reject or exit non-zero. one
assert each:

- `with the editor option at 0, pressing a file copies its path`
- `with the editor option on, pressing a file opens it in $VISUAL`
  (argv is `[visual, path]`)
- `with no $VISUAL, a pressed file opens in $EDITOR`
- `$VISUAL wins over $EDITOR`
- `an editor command's own arguments come before the path`
- `the editor is handed the terminal` (`init.terminal === true`)
- `the editor runs without a time limit` (no `timeoutMs`)
- `with the option on and no editor set, a press copies the path`
- `with no editor set, a toast says so`
- `an editor variable of only spaces counts as unset`
- `an editor that can't start falls back to copying the path`
- `an editor that can't start says why in a toast`
- `an editor that exits non-zero says so in a toast`
- `an editor that exits non-zero doesn't copy the path`
- `an unknown option value copies the path`
- `an unknown option value is named in a toast`
- scratchpad only: `with the option on, pressing a folder still collapses it`

the existing `pressing a file copies its full path` test stays as the
default-is-unchanged check. break `pressFile` once on purpose, for
example by ignoring `VISUAL` or skipping the fallback, and check that
a test goes red each time.

## docs (same change)

- `mods/memory/README.md` and `mods/scratchpad/README.md`, under how
  to customize:
  - the variable and its values
  - `VISUAL`/`EDITOR`
  - setting it in the shell, or in the `env` block of `settings.json`
  - the fallback
  - that the desktop app always copies
  - the whitespace split
- `docs/mods/memory.md` and `docs/mods/scratchpad.md`: one line on
  presses, linking to the shared section added by shared-sidebar,
  which describes `pressFile` once.
- `docs/mod-api-traps.md`: add whatever the live check turns up
  (below) that the types don't say.

## verification

1. `node scripts/sync-shared.ts --check`, then `claude plugin validate`
   on the marketplace and all three mods. check that validate lists
   `CLAUDE_MODS_OPEN_IN_EDITOR`, `VISUAL` and `EDITOR` for memory and
   scratchpad. also note whether it lists them for turn-markers, which
   carries the file without loading it.
2. `claude plugin test` on all three mods.
3. live, with `claude --plugin-dir mods/scratchpad` and then
   `mods/memory`. these are the unconfirmed parts:
   - set by `settings.json` `env`, then by the shell: does
     `$.env.get` see both?
   - a terminal editor (`nvim`): does the terminal hand over and come
     back cleanly, and does the sidebar redraw?
   - a gui editor that waits (`code -w`): the session pauses until
     the tab closes. is that acceptable, or should the README steer
     toward `code` without `-w`?
   - the desktop app: does a press fall back to copying, with a
     readable reason?
4. branch, then open a pr.
