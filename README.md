# Zendico

**A project waterfall that edits itself, in one HTML file.**

Phases cascade down and to the right as a staircase on a timeline, linked by finish-to-start arrows, with tasks, milestones, owners and % done. You edit directly on the canvas: click text to change it, drag a phase to move it, drag an edge to resize it. Press Ctrl+S and the file rewrites itself with your project inside it.

- One file: `zendico.html`.
- No install, no build step, no server, no dependencies.
- Zero network requests, enforced by a Content Security Policy.
- Light and dark themes, a present mode, and PNG/SVG export.

Inspired by [bento](https://github.com/nyblnet/bento), where a single HTML file is both the document and its editor.

## Quick start

1. Download [`zendico.html`](https://github.com/ErdemKlyc/zendico/raw/main/zendico.html).
2. Double-click it. It opens from `file://` and shows the sample project "Website relaunch".
3. Edit it on the canvas, then press **Ctrl+S** to save.

## Your projects are HTML files

A Zendico project is a copy of `zendico.html` with your project data embedded in it as JSON. **One project is one `.html` file.**

- **Open a project:** double-click its file. The project opens straight into the editor.
- **Save:** Ctrl+S writes the changes back into the same file.
  - **Chrome and Edge** use the File System Access API: you pick the file once, and later saves write to it in place.
  - **Other browsers** download an updated copy named after the project. Replace the old file with it.
- **Start a new project:** use New project, then Save as (Ctrl+Shift+S) under a new name. Or just copy the file.
- **Share:** send the file. Anyone with a browser can view it, and edit it too.
- **Get the raw data:** Copy JSON and Paste JSON move the project through the clipboard, which works for scripts and version control. PNG and SVG export give you a picture.

The project data sits in one block near the top of the file, so it is easy to diff and to edit by hand:

```html
<script type="application/json" id="zendico-doc">{ "format": "zendico", "version": 1, ... }</script>
```

## Editing

- **Text:** click a phase, task, milestone or the title to edit it inline. Enter or F2 edits the selected item.
- **Move:** drag a phase. Arrow keys nudge it by 1 day, Shift+arrow by 7.
- **Resize:** drag a phase or task edge.
- **Cascade:** moving or resizing a phase shifts every phase after it by the same amount. Inserting a phase pushes the following phases only where they overlap. Cascade can be turned off.
- **Snap:** drags snap to days or weeks.
- **Add:** use the `+` handles, or N, T and M for a phase, task or milestone.
- **Details:** the inspector holds exact dates, owner, colour, progress and notes. On narrow screens it opens as a bottom sheet.
- **Undo:** multi-level undo and redo cover every edit. A whole drag counts as one step.
- **Safety net:**
  - The browser warns you before closing with unsaved changes.
  - If the tab crashes, a recovery banner offers to restore your draft.

## Keyboard shortcuts

On macOS, use Cmd wherever this table says Ctrl.

| Keys | Action |
|---|---|
| Ctrl+S / Ctrl+Shift+S | Save / Save as |
| Ctrl+Z / Ctrl+Shift+Z, Ctrl+Y | Undo / Redo |
| Ctrl+D | Duplicate selection |
| Delete, Backspace | Delete selection (with Undo toast) |
| ← / → (Shift for 7 days) | Move selection by 1 day |
| Alt+↑ / Alt+↓ | Reorder phase or task |
| Enter, F2 | Rename selection |
| Space | Expand/collapse a phase, or toggle a task done |
| N / T / M | New phase / task / milestone |
| 1 / 2 / 3 / 0 | Zoom week / month / quarter / fit |
| P | Present (view) mode |
| ? | Show all shortcuts |
| Escape | Cancel, deselect or leave view mode |

## Present mode

Press **P**, or open the file with `#view` at the end of the address (for example `zendico.html#view`). Present mode is read-only. It fits the whole project to the screen and hides the editing tools.

## The schedule model

- **Phases** contain **tasks**. **Milestones** are single dates on the timeline.
- **Dates** use the `YYYY-MM-DD` format, and end dates are inclusive: a phase from 2026-11-02 to 2026-11-02 lasts one day.
- **Overlaps and gaps** are allowed. Overlapping phases are flagged, not rejected.
- **Progress** is 0–100 per phase. A task is either done or not done.
- **Colours** come from a palette of nine: indigo, violet, sky, teal, green, amber, coral, rose and slate.

<details>
<summary>JSON format</summary>

**Fields by object:**

| Object | Fields |
|---|---|
| Doc | `format` ("zendico"), `version` (1), `id`, `title`, `subtitle`, `start`, `phases`, `milestones` |
| Phase | `id`, `name`, `owner`, `start`, `end`, `progress`, `color`, `note`, `collapsed`, `tasks` |
| Task | `id`, `name`, `owner`, `start`, `end`, `done` |
| Milestone | `id`, `name`, `date` |

**Limits:**
- 100 phases.
- 100 tasks per phase, and 2,000 tasks in total.
- 100 milestones.
- 2,000,000 characters of JSON.

Invalid input is rejected with a list of errors. Problems Zendico can repair, such as a missing colour or a swapped date range, are fixed automatically and reported as warnings.

</details>

## Scripting API

`window.zendico` is available from the browser console or from automation:

- `zendico.getDoc()` returns a copy of the project.
- `zendico.loadDoc(jsonOrObject)` loads a project. It returns `{ ok, errors, warnings }` and never throws.
- `zendico.serialize()` returns the full HTML of the file, ready to write to disk.

## Privacy

Zendico makes no network requests. It uses localStorage only for optional per-browser conveniences:
- the theme;
- zoom, snap and cascade preferences;
- a crash-recovery draft, which is deleted when you save.

If storage is blocked, everything still works.

## Browser support

Zendico has been tested in Chromium-based browsers (Chrome and Edge). It should work in current Firefox and Safari, which use the download fallback for saving, but they have not been fully verified yet. Issue reports are welcome.

## Development

Everything lives in `zendico.html`. Inside it:
- `zendico-core` is the DOM-free logic: dates, validation, edit operations, layout, history and serialisation.
- `zendico-ui` handles rendering, input and saving.

Run the tests with Node 20 or later. There is nothing to install:

```sh
node --test
```

The tests load `zendico-core` directly from `zendico.html`. The design spec is [`docs/specs/editable-project-waterfall.md`](docs/specs/editable-project-waterfall.md).

**Repo layout:**

```
zendico.html     the app (and the default project)
tests/           node:test suite for the core logic and the HTML shell
docs/specs/      design specs
```

**Line endings:** keep them as LF. The file must round-trip through save byte for byte, so `.gitattributes` pins LF.

## License

[MIT](LICENSE)
