# Spec: editable-project-waterfall


---

## 1. Goal

Zendico is one self-contained file, `zendico.html`, that **is the editor** for a project waterfall, in the spirit of github.com/nyblnet/bento. Open it in any modern browser and you see the project: phases cascade down and to the right as a staircase on a horizontal timeline, with finish-to-start arrows, tasks, milestones, owners and % done. You edit directly on the canvas: click text to edit it, drag a phase to move it, drag an edge to change its duration. There are "+" affordances, keyboard shortcuts and multi-level undo/redo. The project is plain JSON in one `<script type="application/json" id="zendico-doc">` block near the top of the file. Save (Ctrl+S) rewrites the file with the project inside, using the File System Access API, or downloads a copy where that API is missing. The file also has a read-only view mode (`#view`), PNG/SVG export, Copy/Paste JSON and `window.zendico` for agents. It has light and dark themes, makes zero network requests and works from `file://`. The design should feel like a premium tool.

**Out of scope (v1):** any dependency type other than linear finish→start between consecutive phases; resource levelling and working calendars (weekends count as days); task-level dependencies; dragging to reorder (reordering is by keyboard, toolbar or inspector only); multiple projects per file; collaboration and sync; persisting the File System Access handle across sessions (no IndexedDB); print stylesheets; localisation (English only, dates as `2 Nov 2026`); CSV import; storing zoom, snap or cascade in the file.

---

## 2. Files

| Path | Action | What |
|---|---|---|
| `zendico.html` | **Replace entirely** | The whole app: CSP, the doc block with the sample project, CSS, the static shell markup, `<script id="zendico-core">` and `<script id="zendico-ui">`. |
| `tests/load-core.mjs` | **Modify** | Generalised `extractScript` that matches any attribute order, plus `readDoc()`. See §3.12. |
| `tests/core-csv.test.mjs` | **Delete** | Obsolete. |
| `tests/core-format.test.mjs` | **Delete** | Obsolete. |
| `tests/core-json.test.mjs` | **Delete** | Obsolete. |
| `tests/core-number.test.mjs` | **Delete** | Obsolete. |
| `tests/core-waterfall.test.mjs` | **Delete** | Obsolete. |
| `tests/html-static.test.mjs` | **Delete** (task 1). The tester recreates it. | Rewritten for the new product. |
| `README.md` | **Replace entirely** | Task 6. |
| `tests/core-dates.test.mjs`, `tests/core-doc.test.mjs`, `tests/core-ops.test.mjs`, `tests/core-layout.test.mjs`, `tests/core-history.test.mjs`, `tests/core-serialize.test.mjs`, `tests/html-static.test.mjs` | **Create (tester)** | One test per numbered edge case tagged [core] or [static]. |

Leave `docs/specs/zendico-dashboard.md` and `docs/reviews/zendico-dashboard.md` as history. `CLAUDE.md` already describes the new product; do not touch it.

### 2.1 Required skeleton of `zendico.html` (exact order)

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="generator" content="Zendico 1">
<title>Website relaunch · Zendico</title>
<script type="application/json" id="zendico-doc">
{ ...sample doc from §4.6, serialized exactly as serializeDoc would emit it... }
</script>
<style id="zendico-css">...</style>
</head>
<body>
<div id="zendico-app" class="app"> ...static shell, §5.2... </div>
<script id="zendico-core">...</script>
<script id="zendico-ui">...</script>
</body>
</html>
```

Rules:
- `<html>` carries **only** `lang="en"`. `data-theme` and `data-mode` are set at runtime, after the snapshot.
- The only `<script>` in `<head>` is the doc block. The doc block is the first `<script>` in the file.
- Every direct child of `<body>` has an `id` starting with `zendico-`. The boot snapshot (§5.10) strips anything else.
- Every container whose content is generated at runtime is **empty** in the static markup (list in §5.2).
- The literal text `<script` must not appear inside `zendico-core` or `zendico-ui`, and neither must `</script`. Build tag strings from pieces (`'<scr' + 'ipt'`).

---

## 3. Interfaces: `ZendicoCore` (pure, DOM-free; `globalThis.ZendicoCore = Object.freeze({...})`)

`'use strict'`. No `window`, `document`, `localStorage`, `navigator`, `setTimeout`, `setInterval`, `Date.now()`, `new Date()` with no arguments, or `Math.random`. `Date.UTC` and `new Date(ms)` are allowed for day arithmetic. No function mutates its arguments. Every op returns a new doc, or **the same reference** when nothing changed, so the UI can detect a no-op with `===`.

### 3.1 Types (JSDoc in code)

```
ISODate   = string  "YYYY-MM-DD", a real calendar date within MIN_DATE..MAX_DATE
Day       = integer days since 1970-01-01 (UTC day number)
ColorKey  = one of PALETTE
Doc = {
  format: "zendico", version: 1,
  id: string,                 // /^[A-Za-z0-9_-]{1,64}$/, not reserved
  title: string, subtitle: string,
  start: ISODate,             // project start (anchor for the first phase, axis lower bound)
  phases: Phase[], milestones: Milestone[]
}
Phase = { id, name, owner, start: ISODate, end: ISODate, progress: int 0..100,
          color: ColorKey, note: string, collapsed: boolean, tasks: Task[] }
Task  = { id, name, owner, start: ISODate, end: ISODate, done: boolean }
Milestone = { id, name, date: ISODate }
Issue = { path: string, message: string }    // path like "phases[2].tasks[0].end"
Result = { ok: boolean, doc: Doc|null, errors: Issue[], warnings: Issue[] }
```

**End dates are inclusive.** A phase from 2026-11-02 to 2026-11-02 lasts 1 day. Duration = `diffDays(start, end) + 1`. Finish→start means the successor's earliest start is `predecessor.end + 1`.

Key order in normalized output is fixed: Doc `format, version, id, title, subtitle, start, phases, milestones`; Phase `id, name, owner, start, end, progress, color, note, collapsed, tasks`; Task `id, name, owner, start, end, done`; Milestone `id, name, date`.

### 3.2 Constants

```
FORMAT = "zendico"; VERSION = 1
MIN_DATE = "1970-01-01"; MAX_DATE = "2199-12-31"
PALETTE = ["indigo","violet","sky","teal","green","amber","coral","rose","slate"]   // frozen
ZOOMS = ["week","month","quarter","fit"]; SNAPS = ["day","week"]
RESERVED_IDS = ["__proto__","constructor","prototype","hasOwnProperty","toString","valueOf"]
LIMITS = { maxDocChars: 2000000, maxPhases: 100, maxTasksPerPhase: 100, maxTasksTotal: 2000,
           maxMilestones: 100, maxTitle: 120, maxSubtitle: 240, maxName: 80, maxTaskName: 120,
           maxOwner: 60, maxNote: 2000, maxWarnings: 100, historyCap: 200, historyMaxChars: 50000000,
           maxCanvasWidth: 100000 }
LAYOUT = { PAD_X: 32, PAD_BOTTOM: 32, AXIS_H: 56, LANE_H: 40, TOP_GAP: 12,
           PHASE_ROW_H: 64, BLOCK_H: 44, TASK_ROW_H: 28, TASK_BAR_H: 14, AFTER_TASKS_GAP: 8,
           PX_PER_DAY: { week: 24, month: 6, quarter: 2 }, FIT_MIN: 0.25, FIT_MAX: 48,
           PAD_DAYS: { week: 7, month: 14, quarter: 30 }, MIN_BLOCK_W: 4, ARROW_STUB: 10 }
```
All constant objects and arrays are deep-frozen.

### 3.3 Dates (UTC day numbers; no timezone involvement anywhere)

```
parseDate(s): Day|null          // strict /^\d{4}-\d{2}-\d{2}$/, real date (round-trip via Date.UTC),
                                // within MIN_DATE..MAX_DATE; anything else -> null (non-strings too)
formatDate(day): ISODate        // inverse; zero-padded; uses getUTC* only
isValidDate(s): boolean
addDays(iso, n): ISODate        // result clamped to MIN_DATE..MAX_DATE
diffDays(a, b): int             // b - a in days
dayOfWeek(iso): 0..6            // 0 = Monday ... 6 = Sunday
startOfWeek(iso)                // Monday on or before
startOfMonth(iso); startOfQuarter(iso); startOfYear(iso)
addMonths(iso, n)               // day clamped to the target month's length (Jan 31 +1 = Feb 28/29)
isoFromParts(y, m, d): ISODate|null   // m 1-12; used by the UI for "today" from LOCAL Y/M/D
clampDate(iso): ISODate
snapDate(iso, snap, mode)       // snap "day" -> iso unchanged. snap "week":
                                //   mode "start"|"move": nearest Monday (Mon-Thu -> back to Monday,
                                //   Fri-Sun -> next Monday)
                                //   mode "end": nearest Sunday (Mon-Wed -> previous Sunday,
                                //   Thu-Sun -> next Sunday; Sunday stays)
labelDate(iso, style)           // "short" "2 Nov" | "medium" "2 Nov 2026" | "long" "Mon 2 Nov 2026"
                                // English month/day abbreviations from fixed arrays (no Intl)
labelRange(a, b)                // same day "2 Nov 2026"; same year "2 Nov – 4 Dec 2026";
                                // else "7 Dec 2026 – 12 Feb 2027" (en dash with spaces)
formatDuration(days)            // 1 -> "1 day"; 2..13 -> "N days"; >=14 -> round(days/7) + " weeks"
```

### 3.4 Text helpers

```
cleanLine(s, max)  // String(s) if string else ""; CR/LF/U+2028/U+2029/TAB -> " "; strip other C0/C1
                   // controls and bidi controls U+202A-U+202E, U+2066-U+2069; trim; truncate to max
                   // code points (Array.from). Returns string.
cleanText(s, max)  // same, but keeps "\n" (CRLF/CR normalised to "\n"); trims the end only
slugify(s)         // NFKD, strip combining marks, lowercase, [^a-z0-9]+ -> "-", trim "-", max 60,
                   // "" -> "project"
escapeHtml(s)      // & < > " -> &amp; &lt; &gt; &quot;
estimateTextWidth(s, px)   // deterministic: per char factor x px: "ilj.,:;'!|t f" 0.30,
                           // "mwMW@" 0.85, other A-Z 0.66, 0-9 0.56, space 0.28, else 0.52
hash32(s)          // FNV-1a 32-bit, 8 lowercase hex chars
```

### 3.5 Validation and normalization

```
parseDoc(text): Result
validateDoc(input): Result
createEmptyDoc({ id, title, start }): Doc   // valid doc, no phases/milestones, title default "Untitled project"
```

`parseDoc`: if not a string, error `"(root)": "Expected text"`. If `text.length > LIMITS.maxDocChars`, error "Project data is too large". If the trimmed text starts with `<`, run `extractDocJson` (§3.10) first (so a whole .html file can be pasted); null gives the error "No Zendico project found in this HTML". Then `JSON.parse` in try/catch; on failure, error "Invalid JSON: <message>". Then `validateDoc`.

`validateDoc` **never mutates or copies input objects**. It reads own properties only (`Object.prototype.hasOwnProperty.call`), builds fresh object literals with whitelisted keys, and never uses `for…in`, spread or `Object.assign` on input. Unknown keys (including `__proto__`, `settings`, `constructor`) are dropped with a warning `"<path>.<key>": "Unknown field ignored"`. Warnings are capped at `maxWarnings`; on overflow the last one says `"(root)": "…and N more"`. `ok === (errors.length === 0)`. When ok is false, `doc` is null.

Fatal (**errors**):
1. Input is not a plain object (null, array, primitive).
2. `format !== "zendico"`: "Not a Zendico project".
3. `version` is not the number 1. For an integer > 1: "Made with a newer Zendico (version N)". Otherwise "Unsupported version".
4. `phases` present but not an array; `milestones` present but not an array; a phase's `tasks` present but not an array.
5. Count limits exceeded: phases > 100, tasks in one phase > 100, total tasks > 2000, milestones > 100.
6. A phase, task or milestone that is not a plain object.
7. A phase/task `start` or `end`, or a milestone `date`, that is missing or not a valid ISODate.
8. Doc `start` missing or invalid **and** there are no phases (otherwise this is a warning, see below).

Normalizations (**warnings**, value fixed):
- `id` (doc): invalid or missing gives `"zd_" + hash32(cleanLine(title) + "|" + rawStart)`, which is stable across reloads.
- Item `id`: invalid (regex or reserved), missing or duplicate (uniqueness is global across phases, tasks and milestones, first wins) gives `nextId(prefix)` with `p`/`t`/`m`: the smallest `prefix + n` (n ≥ 1) not yet used in the output or in the remaining valid input ids.
- `title`: non-string gives "Untitled project". Strings go through `cleanLine` with maxTitle; a truncation warns. An empty string is allowed.
- `subtitle`: `cleanLine` with maxSubtitle; default `""`.
- `start` (doc) invalid with phases present: the earliest phase start.
- Phase `name`: `cleanLine` with maxName; empty or missing gives "Untitled phase". Task name: "Untitled task" (maxTaskName). Milestone name: "Milestone".
- `owner`: `cleanLine` with maxOwner; default `""`.
- `end < start` (phase or task): swap them.
- `progress`: a finite number is rounded and clamped to 0..100. A missing value gives 0 **silently**. Anything else gives 0 with a warning.
- `color`: not in PALETTE gives `PALETTE[index % 9]`, silently if missing, with a warning if invalid.
- `note`: `cleanText` with maxNote; default `""`.
- `collapsed`, `done`: `=== true` gives true. Missing gives false silently. A non-boolean gives false with a warning.
- Missing `phases` / `milestones` / `tasks` give `[]` silently.

Validation does **not** reject overlaps, gaps, tasks outside their phase or milestones outside phases. Those are legal states (§3.8 flags overlaps as `conflict`).

### 3.6 Model helpers

```
findItem(doc, id) -> { kind: "phase"|"task"|"milestone", item, phaseIndex, index } | null
allIds(doc) -> string[]
nextId(doc, prefix) -> string            // smallest prefix+n not used anywhere in doc
projectStats(doc) -> { start, end, days, weeksLabel, progress, phaseCount, taskCount, doneTasks }
   // start/end = min phase start / max phase end (no phases: doc.start, doc.start, days 0);
   // progress = round(sum(progress_i * dur_i) / sum(dur_i)), 0 if no phases
describeDoc(doc) -> { level: 1|2, text: string }[]   // screen-reader outline, see §5.9
```

### 3.7 Edit operations (pure)

Common rules: an unknown id gives back the same doc reference. All resulting dates are clamped to MIN_DATE..MAX_DATE. Text patches go through cleanLine/cleanText with the same limits as validation. Patch keys that are not listed are ignored. `opts.cascade` defaults to `true`.

**Cascade semantics ("shift following").** Phases are ordered and the array order is the waterfall order. With cascade on, an operation that moves a phase's **end** by `delta` days (a move, or an end-edge resize) shifts **every following phase by the same `delta`**, along with all of their tasks. This keeps every gap and overlap downstream as it was. Changing a **start** edge never cascades. Moving earlier pulls followers earlier by the same amount. Preceding phases and milestones are never touched. When cascade is off, only the target changes. **Delta clamping:** the effective delta is clamped so that no affected date (target and cascaded phases, plus their tasks) leaves MIN_DATE..MAX_DATE. The same clamped delta is applied to everything.

**Insert semantics ("push").** `addPhase` and `duplicatePhase` with cascade on: if the next phase starts on or before the new phase's end, shift all following phases (and their tasks) by `diffDays(next.start, newEnd) + 1`. Otherwise nothing shifts.

```
updateProject(doc, patch{title?, subtitle?, start?})          // invalid start ignored
updatePhase(doc, id, patch{name?, owner?, progress?, color?, note?, collapsed?})
   // empty cleaned name -> keep old name; progress clamp/round, non-finite ignored; bad color ignored
movePhase(doc, id, delta, opts{cascade}) -> doc                 // shifts start, end and its tasks
resizePhase(doc, id, edge: "start"|"end", iso, opts{cascade}) -> doc
   // start: newStart = min(iso, end); tasks unchanged; no cascade
   // end:   newEnd = max(iso, start); cascade followers by (newEnd - oldEnd) if cascade
addPhase(doc, opts{afterId?, cascade}) -> { doc, id }
   // index = afterId found ? its index + 1 : end of list
   // start = previous phase ? previous.end + 1 : doc.start; if that is Sat/Sun -> next Monday
   // end = start + 13 days; name "New phase"; owner ""; progress 0; note ""; collapsed false; tasks []
   // color = PALETTE[index % 9]; if equal to previous phase's color, take the next palette key
duplicatePhase(doc, id, opts{cascade}) -> { doc, id }
   // copy inserted at index+1; start = original.end + 1; same duration; name = cleanLine(name + " (copy)", maxName)
   // tasks copied with new ids, shifted by the same offset; then the push rule
deletePhase(doc, id)                                            // no shifting
reorderPhase(doc, id, dir: -1|1)                                // swaps array position only; dates unchanged
addTask(doc, phaseId) -> { doc, id }
   // phase.collapsed = false; start = last task ? lastTask.end + 1 : phase.start, then min(start, phase.end)
   // end = min(start + 4, phase.end), and >= start; name "New task"; owner ""; done false
updateTask(doc, taskId, patch{name?, owner?, done?})
moveTask(doc, taskId, delta)                                    // clamped; never cascades
resizeTask(doc, taskId, edge, iso)                              // same clamping rules as resizePhase, no cascade
duplicateTask(doc, taskId) -> { doc, id }                       // inserted after, same dates, " (copy)"
deleteTask(doc, taskId)
reorderTask(doc, taskId, dir)                                   // within its phase
addMilestone(doc, opts{date?}) -> { doc, id }
   // date = valid opts.date ? it : (last phase ? last phase end : doc.start); name "Milestone"
updateMilestone(doc, id, patch{name?, date?})
moveMilestone(doc, id, delta)
duplicateMilestone(doc, id) -> { doc, id }                      // date + 7 days, " (copy)"
deleteMilestone(doc, id)
```

### 3.8 Layout (pure)

```
layout(doc, opts{ zoom, viewportWidth, today: ISODate|null, editable: boolean }) -> Layout
```
Bad inputs: `zoom` not in ZOOMS gives "month". A `viewportWidth` that is not finite or is below 320 gives 320. An invalid `today` gives null. `editable` defaults to true. Every numeric output is rounded to 2 decimals. The same input always gives the same output.

**Range.** `minDay` = min(doc.start, all phase/task starts, milestone dates). `maxDay` = max(all phase/task ends, milestone dates, doc.start). If there are no phases or milestones, `maxDay = minDay + 90`.
- For week/month/quarter: `ppd = PX_PER_DAY[zoom]`. `rangeStart` = unit start (week: startOfWeek; month: startOfMonth; quarter: startOfQuarter) of `minDay - PAD_DAYS[zoom]`. `rangeEnd = maxDay + PAD_DAYS[zoom]`. If `PAD_X*2 + days*ppd < viewportWidth`, extend `rangeEnd` until it fills the viewport.
- For fit: `pad = max(3, round(0.02 * (maxDay - minDay)))`, `rangeStart = minDay - pad`, `rangeEnd = maxDay + pad`, `ppd = clamp((viewportWidth - 2*PAD_X) / days, FIT_MIN, FIT_MAX)`.
- `days = diffDays(rangeStart, rangeEnd) + 1`. If `days*ppd > maxCanvasWidth`, then `ppd = maxCanvasWidth / days` (reported as `ppd`).
- `x(iso) = PAD_X + diffDays(rangeStart, iso) * ppd`. `width = 2*PAD_X + days*ppd`.

**Tick rules.** `rules` is the zoom itself, except fit, which uses `ppd >= 14 ? "week" : ppd >= 3.5 ? "month" : "quarter"`.
- week: `major` = first day of each month in range, plus rangeStart. Label "November 2026". `minor` = each Monday, label day of month ("2"). `grid` = each Monday `{strong:false}` and each month start `{strong:true}`. `weekends` = `[{x, w}]` for each Sat+Sun pair (w = 2*ppd).
- month: `major` = Jan 1 of each year, plus rangeStart. Label "2026". `minor` = each month start, label "Nov". `grid` = month starts (strong at year starts). `weekends: []`.
- quarter: `major` = years. `minor` = quarter starts, label "Q1"…"Q4". `grid` = quarter starts strong, other month starts faint.
Major labels at rangeStart use rangeStart's x. Minor ticks only include dates inside the range.

**Vertical.** `y = AXIS_H`. If milestones exist or `editable`, a milestone lane `{y, h: LANE_H}` is placed and `y += LANE_H`. Then `y += TOP_GAP`. For each phase in array order: `rowY = y`; block `{x: x(start), w: max(MIN_BLOCK_W, dur*ppd), y: rowY + (PHASE_ROW_H-BLOCK_H)/2, h: BLOCK_H}`; `y += PHASE_ROW_H`. If `!collapsed && tasks.length`: one row per task (`TASK_ROW_H`, bar `y = row + (TASK_ROW_H-TASK_BAR_H)/2`). If editable, one extra ghost row for `addTask`. Then `y += AFTER_TASKS_GAP`. If editable, there is a ghost `addPhase` row after the last phase. `height = y + PAD_BOTTOM`.

**Labels.** Phase meta text = `owner ? owner + " · " + progress + "%" : progress + "%"`. `reserve = taskCount ? 52 : 12`. `labelMode = "inside"` if `14 + max(estimateTextWidth(name,13), estimateTextWidth(meta,11.5)) + reserve <= w`, else `"right"` with `labelX = x + w + 10`. Inside: `labelX = x + 14`. `nameY = block.y + 18`, `metaY = block.y + 33`. Task label is always right of the bar: `labelX = x + w + 8`.

**Arrows.** For each consecutive pair (p, q): `sx = p.x + p.w`, `sy = p.y + p.h/2`, `ex = q.x`, `ey = q.y + q.h/2`. With `gap = ex - sx`:
- If `gap >= 2*ARROW_STUB`: `path = "M sx sy H (sx+10) V ey H (ex-2)"`.
- Else: `midY = q.rowY` and `path = "M sx sy H (sx+10) V midY H (ex-12) V ey H (ex-2)"`.
- `conflict = diffDays(p.end, q.start) < 1` (q starts on or before p's end).
Numbers in the path are formatted with the same 2-decimal rounding, separated by single spaces.

**Output:**
```
Layout = {
  zoom, rules, ppd, width, height, rangeStart, rangeEnd,
  axis: { h: AXIS_H, major: [{x, iso, label}], minor: [{x, iso, label}],
          grid: [{x, strong}], weekends: [{x, w}] },
  today: { x, iso } | null,              // x = x(today) + ppd/2; null when outside the range
  lane: { y, h } | null,
  phases: [{ id, index, rowY, x, y, w, h, progressW /* = w*progress/100 */, color, name, owner,
             progress, start, end, days, durationLabel, collapsed, taskCount, doneCount,
             labelMode, labelX, nameY, metaY, meta,
             tasks: [{ id, x, y, w, h, rowY, name, owner, start, end, done, labelX }],  // [] if collapsed
             addTask: { x, y, h } | null }],   // ghost row, editable only, expanded only
  milestones: [{ id, name, date, x /* x(date)+ppd/2 */, y /* lane.y + LANE_H/2 */, size: 12,
                 labelX /* x + 12 */, labelVisible }],  // sorted by date then id; a label that
                                                        // overlaps the previous visible label is hidden
  arrows: [{ fromId, toId, path, conflict }],
  addPhase: { x, y, w, h } | null          // editable only; x = after last phase end (or doc.start),
                                           // w = max(120, 14*ppd), h = BLOCK_H
}
```

### 3.9 History (pure, snapshot stack)

The UI uses snapshots because docs are small (§3.2 caps). Entries hold JSON strings, so they are immutable.
```
historyCreate(doc, opts{cap = LIMITS.historyCap, maxChars = LIMITS.historyMaxChars}) -> H
   H = { past: Entry[], present: Entry, future: Entry[], cap, maxChars }
   Entry = { json: string, label: string, key: string|null }   // initial label "Open"
historyPush(H, doc, meta{label, key?}) -> H
   // JSON.stringify(doc) === present.json -> same H reference (no-op)
   // key non-null and === present.key -> coalesce: present replaced (new json, same key), past unchanged
   // otherwise past.push(present), present = new entry
   // always: future = []
   // trim: drop oldest past entries while past.length > cap or total chars of past+present > maxChars
historyUndo(H) -> H     // no past -> same H; else present -> future front; last past -> present (key reset to null)
historyRedo(H) -> H     // mirror; key reset to null
historyCanUndo(H), historyCanRedo(H) -> boolean
historyDoc(H) -> Doc    // JSON.parse(present.json)
historyUndoLabel(H), historyRedoLabel(H) -> string|null   // label of the entry that would be undone/redone
```
Every function returns a new H object and never mutates its argument.

### 3.10 Serialization (pure)

```
serializeDoc(doc) -> string
   // JSON.stringify(doc, null, 2), then replace each of < > & U+2028 U+2029 with < > &    
   // (lowercase hex). Result never contains "<" so "</script" and "<!--" cannot occur.
   // JSON.parse(serializeDoc(d)) deep-equals d.
extractDocJson(source) -> string|null
   // inner text of the doc block; null unless exactly one block matches
serializeFile(snapshot, doc) -> string
```
`DOC_BLOCK_RE` is built from string pieces at runtime: `new RegExp('(<scr' + 'ipt\\b[^>]*\\bid="zendico-' + 'doc"[^>]*>)([\\s\\S]*?)(</scr' + 'ipt>)', 'gi')`. The regex tolerates attribute order and `data-*=""` forms, since the DOM re-serializes them.

`serializeFile(snapshot, doc)`:
1. If `snapshot` is not a string, throw `TypeError("snapshot must be a string")`.
2. Count matches of DOC_BLOCK_RE. If the count is not 1, throw `Error("zendico: expected exactly one zendico-doc block, found " + n)`.
3. Replace the block's inner text with `"\n" + serializeDoc(doc) + "\n"` using a **replacer function**, never a replacement string (user text with `$&`, `$1` or `$$` must survive verbatim).
4. Title: find the first `<title>…</title>` (regex built from pieces, case-insensitive). If it starts **before** the doc block's index, replace it with `<title>` + `escapeHtml(t ? t + " · Zendico" : "Zendico")` + `</title>`, where `t = cleanLine(doc.title, 120)`. Otherwise leave it.
5. Return the result. The function is idempotent: `serializeFile(serializeFile(s, a), b) === serializeFile(s, b)`.

### 3.11 Exports (exact key set of `ZendicoCore`)

`FORMAT, VERSION, MIN_DATE, MAX_DATE, PALETTE, ZOOMS, SNAPS, RESERVED_IDS, LIMITS, LAYOUT, parseDate, formatDate, isValidDate, addDays, diffDays, dayOfWeek, startOfWeek, startOfMonth, startOfQuarter, startOfYear, addMonths, isoFromParts, clampDate, snapDate, labelDate, labelRange, formatDuration, cleanLine, cleanText, slugify, escapeHtml, estimateTextWidth, hash32, parseDoc, validateDoc, createEmptyDoc, findItem, allIds, nextId, projectStats, describeDoc, updateProject, updatePhase, movePhase, resizePhase, addPhase, duplicatePhase, deletePhase, reorderPhase, addTask, updateTask, moveTask, resizeTask, duplicateTask, deleteTask, reorderTask, addMilestone, updateMilestone, moveMilestone, duplicateMilestone, deleteMilestone, layout, historyCreate, historyPush, historyUndo, historyRedo, historyCanUndo, historyCanRedo, historyDoc, historyUndoLabel, historyRedoLabel, serializeDoc, extractDocJson, serializeFile`

### 3.12 Test helper `tests/load-core.mjs` (exact)

```js
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
export const HTML_PATH = new URL('../zendico.html', import.meta.url);
export function readHtml() { return readFileSync(HTML_PATH, 'utf8'); }
export function extractScript(html, id) {
  const m = html.match(new RegExp(`<script\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</script>`));
  if (!m) throw new Error(`script #${id} not found`);
  return m[1];
}
export function readDoc() { return JSON.parse(extractScript(readHtml(), 'zendico-doc')); }
export function loadCore() {
  const ctx = vm.createContext({});          // no window/document: proves core is DOM-free
  vm.runInContext(extractScript(readHtml(), 'zendico-core'), ctx, { filename: 'zendico-core.js' });
  if (!ctx.ZendicoCore) throw new Error('ZendicoCore not defined');
  return ctx.ZendicoCore;
}
// vm-realm objects fail deepStrictEqual; always compare via plain(...)
export const plain = (x) => JSON.parse(JSON.stringify(x));
```
Note that backslashes in the template literal are doubled (`\\b`, `[\\s\\S]`). This is the escape fix from the previous build.

---

## 4. Product behaviour (shared definitions)

### 4.1 Palette (CSS tokens; diagram colours by key)

| key | light | dark |
|---|---|---|
| indigo | #5b5bd6 | #8b8dff |
| violet | #8e4ec6 | #c08cf5 |
| sky | #0b8bd9 | #4cb8f5 |
| teal | #0d9488 | #2dd4bf |
| green | #3a9a4b | #5fd17a |
| amber | #c98a04 | #f5b83d |
| coral | #e5603b | #ff8a65 |
| rose | #d6336c | #f472a6 |
| slate | #64748b | #94a3b8 |

Each key is a token `--c-<key>`. A phase block is drawn in three layers: a soft track (fill = key colour, `fill-opacity` = `--block-soft` (light .14, dark .22)), the progress fill (same colour, `--block-fill` (light .32, dark .44), width `progressW`, clipped to the rounded block) and a 3px solid accent stripe on the left inner edge. Text inside blocks uses the neutral `--text`/`--text-2`, so it stays readable on every key in both themes.

### 4.2 Theme tokens

Light (`:root`): `--bg #f7f7f8; --surface #ffffff; --surface-2 #f2f3f5; --border #e4e5e9; --border-strong #d3d5db; --text #16171a; --text-2 #5c5f66; --text-3 #8b8e96; --grid #eceef1; --grid-strong #dfe1e6; --weekend rgba(16,24,40,.025); --accent #4f46e5; --accent-soft rgba(79,70,229,.10); --today #e5484d; --danger #d93636; --success #2f9e5a; --warning #c27c0e; --arrow #a4a8b1; --shadow-sm 0 1px 2px rgba(16,24,40,.06); --shadow-md 0 4px 12px rgba(16,24,40,.08), 0 1px 3px rgba(16,24,40,.06); --shadow-lg 0 12px 32px rgba(16,24,40,.14)`.

Dark: `--bg #0e0f12; --surface #16181d; --surface-2 #1c1f25; --border #262a31; --border-strong #333842; --text #ececf0; --text-2 #a3a7b0; --text-3 #737781; --grid #1f2228; --grid-strong #2a2e36; --weekend rgba(255,255,255,.02); --accent #8b8dff; --accent-soft rgba(139,141,255,.14); --today #ff6369; --danger #ff6b6b; --success #4cc38a; --warning #f5b83d; --arrow #5b606b;` shadows use rgba(0,0,0,.35–.5).

Dark tokens apply under `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {…} }` and again under `:root[data-theme="dark"] {…}`. `body` has an explicit `background: var(--bg)`.

### 4.3 Type, shape, motion

- Font stack: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. No web fonts.
- Scale: 12 / 13 / 14 (base) / 16 / 20 / 28px. Doc title is 28px/650, letter-spacing -0.02em. Subtitle is 14px `--text-2`.
- All dates, durations and percentages use `font-variant-numeric: tabular-nums`.
- Radii: 6px for controls, 10px for blocks, 14px for panels and dialogs. Task bars use 7px.
- Transitions: 180ms `cubic-bezier(.2,.8,.2,1)` on hover, selection, panels and toasts (150–250ms range). Under `prefers-reduced-motion: reduce`, all transition and animation durations are 0.
- Icons are inline SVG paths (1.75px strokes, 16px). No icon fonts.

### 4.4 Diagram visuals

- Axis: a sticky top band, `--surface` with a bottom border. Major labels are 12px/600 `--text`. Minor labels are 11px `--text-3`.
- Grid lines are 1px (`--grid`, strong lines `--grid-strong`). Weekends get `--weekend` bands (week zoom only).
- Today: a 1.5px `--today` line through all rows, with a "Today" pill at the bottom of the axis.
- Phase block: rx 10. The name is 13px/600; the meta line is 11.5px `--text-2`. Hover adds `--shadow-md`. When selected, a 2px `--accent` ring is drawn 3px outside the block. Edge grips (3×16px rounded) are visible on hover or selection.
- A phase with tasks shows a chevron and a "2/5" count at the block's inner right edge (or right of the label in "right" mode). Clicking it toggles `collapsed`.
- Task bar: soft fill of its phase colour. A done task uses the solid fill with a small check mark; its label gets `--text-3`, opacity .7 and a line-through. The label is 12px `--text-2`; the owner is shown after " · ".
- Arrows: a 1.5px `--arrow` stroke with round joins and a filled 6px arrowhead marker. `conflict` arrows are dashed `4 3` in `--warning` and have a `<title>` reading "Starts before <prev> ends".
- Milestone: a 12px diamond (rotated square) filled `--text` with a 2px `--surface` stroke, a dashed vertical guide line (`--grid-strong`) to the bottom, and a 12px/600 label.
- Ghosts (edit mode only): "+ Add phase" is a dashed rounded rectangle in `--border-strong` with `--text-3` text; it turns accent on hover. "+ Add task" is a text row at `addTask`. The milestone lane shows a "+" diamond under the pointer on hover; clicking it adds a milestone at that date.
- Every block, task and milestone contains an SVG `<title>` with its `describeDoc` text (a native tooltip).

### 4.5 Keyboard shortcuts (Cmd on macOS = Ctrl)

| Keys | Action |
|---|---|
| Ctrl+S / Ctrl+Shift+S | Save / Save as (always opens the picker) |
| Ctrl+Z | Undo |
| Ctrl+Shift+Z, Ctrl+Y | Redo |
| Ctrl+D | Duplicate the selection |
| Delete, Backspace | Delete the selection (toast with Undo) |
| ← / → | Move the selection 1 day earlier / later (phase: cascade per pref) |
| Shift+← / Shift+→ | Move 7 days |
| Alt+↑ / Alt+↓ | Reorder the selected phase, or a task within its phase |
| Enter, F2 | Edit the selection's name inline |
| Space | Phase: expand/collapse tasks. Task: toggle done |
| N / T / M | New phase after the selection (or at the end) / new task in the selected phase (or the selected task's phase) / new milestone |
| 1 / 2 / 3 / 0 | Zoom week / month / quarter / fit |
| P | Toggle view (present) mode |
| ? | Shortcut overlay |
| Escape | Close the overlay, dialog or inline editor (cancel), else cancel a drag, else deselect, else leave view mode |

Shortcuts are ignored while focus is in an `input`, `textarea`, `select` or contenteditable element. Exceptions: Escape, Enter (handled by the editor), and Ctrl+S, which commits the editor and then saves. Inside an inline editor, Ctrl+Z/Y are native text undo. In view mode, only P, Escape, ?, Ctrl+S and 0–3 are active (0–3 are ignored because view mode is always fit).

### 4.6 Sample doc (ship verbatim in the doc block, via serializeDoc formatting)

```json
{
  "format": "zendico", "version": 1, "id": "zd_sample_relaunch",
  "title": "Website relaunch",
  "subtitle": "Rebuild of acme.example on the new design system and headless CMS",
  "start": "2026-10-05",
  "phases": [
    { "id": "p1", "name": "Discovery", "owner": "Lena Ortiz", "start": "2026-10-05", "end": "2026-10-30",
      "progress": 100, "color": "indigo", "note": "", "collapsed": true, "tasks": [
        { "id": "t1", "name": "Stakeholder interviews", "owner": "Lena Ortiz", "start": "2026-10-05", "end": "2026-10-09", "done": true },
        { "id": "t2", "name": "Analytics and content audit", "owner": "Omar Haddad", "start": "2026-10-12", "end": "2026-10-21", "done": true },
        { "id": "t3", "name": "Requirements brief", "owner": "Lena Ortiz", "start": "2026-10-22", "end": "2026-10-30", "done": true } ] },
    { "id": "p2", "name": "Design", "owner": "Maya Chen", "start": "2026-11-02", "end": "2026-12-04",
      "progress": 80, "color": "violet", "note": "Brand refresh approved on 18 Nov.", "collapsed": false, "tasks": [
        { "id": "t4", "name": "Information architecture", "owner": "Maya Chen", "start": "2026-11-02", "end": "2026-11-13", "done": true },
        { "id": "t5", "name": "Visual design system", "owner": "Ines Duarte", "start": "2026-11-09", "end": "2026-11-27", "done": true },
        { "id": "t6", "name": "Page templates", "owner": "Maya Chen", "start": "2026-11-23", "end": "2026-12-04", "done": false } ] },
    { "id": "p3", "name": "Build", "owner": "Sam Okafor", "start": "2026-12-07", "end": "2027-02-12",
      "progress": 0, "color": "sky", "note": "", "collapsed": false, "tasks": [
        { "id": "t7", "name": "Front-end components", "owner": "Sam Okafor", "start": "2026-12-07", "end": "2027-01-15", "done": false },
        { "id": "t8", "name": "CMS integration", "owner": "Kai Brandt", "start": "2027-01-04", "end": "2027-02-05", "done": false },
        { "id": "t9", "name": "Content migration", "owner": "Omar Haddad", "start": "2027-01-18", "end": "2027-02-12", "done": false } ] },
    { "id": "p4", "name": "Test", "owner": "Priya Nair", "start": "2027-02-15", "end": "2027-03-12",
      "progress": 0, "color": "teal", "note": "", "collapsed": true, "tasks": [
        { "id": "t10", "name": "QA and cross-browser testing", "owner": "Priya Nair", "start": "2027-02-15", "end": "2027-03-05", "done": false },
        { "id": "t11", "name": "Accessibility audit", "owner": "Ines Duarte", "start": "2027-02-22", "end": "2027-03-03", "done": false },
        { "id": "t12", "name": "User acceptance testing", "owner": "Lena Ortiz", "start": "2027-03-01", "end": "2027-03-12", "done": false } ] },
    { "id": "p5", "name": "Launch", "owner": "Jonas Weber", "start": "2027-03-15", "end": "2027-03-26",
      "progress": 0, "color": "amber", "note": "", "collapsed": true, "tasks": [
        { "id": "t13", "name": "Launch communications", "owner": "Jonas Weber", "start": "2027-03-15", "end": "2027-03-19", "done": false },
        { "id": "t14", "name": "DNS cutover and go-live", "owner": "Kai Brandt", "start": "2027-03-22", "end": "2027-03-24", "done": false },
        { "id": "t15", "name": "Post-launch monitoring", "owner": "Sam Okafor", "start": "2027-03-24", "end": "2027-03-26", "done": false } ] }
  ],
  "milestones": [
    { "id": "m1", "name": "Design sign-off", "date": "2026-12-04" },
    { "id": "m2", "name": "Go live", "date": "2027-03-24" }
  ]
}
```
The doc block's text must be exactly `"\n" + serializeDoc(sampleDoc) + "\n"` with 2-space indentation; the compact layout above is only for readability. All phases start on a Monday and end on a Friday, and the dates leave no gaps or overlaps.

---

## 5. Behaviour: UI (`<script id="zendico-ui">`)

### 5.1 State

```
SNAPSHOT: string          // pristine file source (§5.10), taken as the first statement
H: History                // content history (§3.9)
savedJson: string         // JSON.stringify(doc) at the last successful save, or at boot
fileDocJson: string       // JSON of the doc as loaded from the file at boot (for draft comparison)
prefs: { zoom: "week"|"month"|"quarter"|"fit", snap: "day"|"week", cascade: boolean }
                          // localStorage "zendico.prefs"; defaults {month, day, true}; per viewer, not in the file
theme: "light"|"dark"|null  // localStorage "zendico.theme"; null = follow the OS
mode: "edit"|"view"
selection: { kind: "phase"|"task"|"milestone", id } | null
fileHandle: FileSystemFileHandle | null   // memory only
editor: inline editor state | null; drag: drag state | null; saving: boolean; saveQueued: boolean
```
The current doc is always `historyDoc(H)`, cached and re-parsed only when `H.present` changes. `dirty = JSON.stringify(doc) !== savedJson`. All mutations go through `commit(newDoc, label, key?)`. If `newDoc === doc`, it does nothing. Otherwise it calls `historyPush`, then schedules a render, a draft write and a status update.

A single `rerender()` runs at most once per animation frame. It computes the layout with `{zoom: mode==="view" ? "fit" : prefs.zoom, viewportWidth: canvasScroll.clientWidth, today, editable: mode==="edit"}` and rebuilds the canvas, the inspector, the floating toolbar, the header text and the outline. `today = isoFromParts(local year, month, day)` from `new Date()`, recomputed on each render.

### 5.2 Static shell (inside `#zendico-app`; the ids are the contract)

```
header.topbar
  .brand (wordmark "Zendico", 16px/700, with a small staircase glyph)
  .doc-head:   h1#doc-title (empty)  p#doc-subtitle (empty)  p#doc-stats (empty)
  .actions:    #status (empty pill) · #btn-undo · #btn-redo · .seg#zoom-seg [W][M][Q][Fit] ·
               #btn-cascade (toggle, aria-pressed) · #sel-snap (Day/Week) · #btn-add (menu: Phase, Milestone) ·
               #btn-inspector (toggle) · #btn-view ("Present") · #btn-theme · #btn-more (menu) · #btn-save (primary "Save")
#recovery-banner (empty, hidden)
main.workspace
  #canvas-scroll (overflow:auto; tabindex="-1")
     #canvas-stage (empty)       // runtime: div.axis-sticky > svg#axis-svg ; svg#diagram-svg ; div#inline-editor
  aside#inspector (aria-label="Inspector")  > #inspector-body (empty)
#floating-toolbar (empty, hidden, role="toolbar")
#view-exit (button "Exit view", hidden)
dialog#dlg-shortcuts, dialog#dlg-json, dialog#dlg-confirm   (static headings and buttons only; lists filled at runtime)
#toast-region (empty, aria-live="polite")
#live (empty, aria-live="polite", visually hidden)       // announcements
section#sr-outline.visually-hidden aria-label="Project outline" > ol#sr-outline-list (empty)
p#kbd-hint.visually-hidden (static text: "Arrow keys move by one day, Shift plus arrow by one week. Enter renames. Delete removes. Space expands tasks or marks a task done.")
```
The empty containers (the static test checks them): `doc-title, doc-subtitle, doc-stats, status, recovery-banner, canvas-stage, inspector-body, floating-toolbar, toast-region, live, sr-outline-list`.

More menu items: Save as…, Download a copy, Export PNG, Export SVG, Copy JSON, Paste JSON…, New project…, Match system theme, Keyboard shortcuts.

Layout: the topbar is 64px with `--surface` and a bottom border. The workspace is a flex row: the canvas fills the space, and the inspector is 320px wide with `--surface` and a left border. On widths of 1100px and up, the inspector is open by default; below that it is closed. Below 720px, the topbar wraps (title row, then an actions row that scrolls horizontally), the inspector becomes a bottom sheet (max-height 60vh, rounded top, `--shadow-lg`) that opens on selection, and Present and Save stay visible.

### 5.3 Rendering

Rendering uses `createElement`, `createElementNS`, `setAttribute` and `textContent` only. Colours are written through `paint(token)`. In interactive mode it returns `var(--token)`. In export mode it returns the resolved value from `getComputedStyle(document.documentElement).getPropertyValue('--token').trim()`.

- `svg#axis-svg` (height AXIS_H, width layout.width) sits in `.axis-sticky` (`position: sticky; top: 0; z-index: 2`). It holds the axis background, major/minor labels, tick marks and the Today pill.
- `svg#diagram-svg` has `viewBox="0 AXIS_H width height-AXIS_H"` and the matching size. Its z-order: weekends, grid, milestone guides, today line, arrows, phase rows (block, progress, stripe, labels, grips, task rows), milestone lane (diamonds, labels), then ghosts.
- `#diagram-svg` has `role="group"` and `aria-label="Waterfall diagram of <title>"`. Each phase `<g>` has `data-kind="phase" data-id`, `tabindex="0"` (in edit mode; `-1` in view mode), `role="button"`, an `aria-label` from describeDoc's phase line, `aria-describedby="kbd-hint"` and `aria-pressed` (selected or not). Tasks and milestones work the same way. DOM order equals the visual order (phase, its tasks, next phase…, then milestones), so Tab moves through the plan in reading order.
- Text that can be edited has `data-field` (`name`, `owner`) and the `editable` class, which gives it `cursor: text` and a hover underline in `--border-strong`.
- After a rebuild, if focus was inside the canvas, the element whose `data-id` equals the selection is focused again (`preventScroll: true`).
- Header: `#doc-title` and `#doc-subtitle` get their text from the doc. When the title is empty, they show the placeholder "Untitled project" via a `data-placeholder` attribute and CSS `::before` (the subtitle uses "Add a subtitle", edit mode only). `#doc-stats` reads `labelRange(start,end) · formatDuration(days) · progress% done · doneTasks/taskCount tasks` in tabular nums. `document.title` follows the same rule as serializeFile's title.
- Empty state (no phases): a centred card over the canvas reads "Plan your first phase", with the buttons "Add phase" and "Paste JSON…". In view mode it reads "This project has no phases yet."

### 5.4 Selection, floating toolbar, inspector

- Clicking a block or bar that does not start a drag selects it. So does focusing it. Clicking empty canvas or pressing Escape deselects. The selection is cleared when its id no longer exists, for example after an undo.
- **Floating toolbar** (phase selected, edit mode, no drag in progress): a `--surface` pill with `--shadow-lg` and radius 10, positioned 8px above the block, or below it if there is less than 48px above. It follows scrolling. Its buttons:
  - **Colour**: a popover with the 9 swatches, a `role="radiogroup"` with arrow-key support.
  - **% done**: a popover with a range input (step 5), a number input (0–100) and quick chips 0/25/50/75/100. A drag on the slider commits once on `change`; `input` events preview only.
  - **Add task**, **Add phase after**, **Duplicate**, **Delete**.
  Each button has an `aria-label` and a `title` that includes its shortcut. When a task is selected, the toolbar shows: Mark done/undone, Duplicate, Delete. For a milestone: Duplicate, Delete.
- **Inspector** (`#inspector-body`), rebuilt on render; any field with focus keeps its focus and caret by skipping the rebuild while it is focused:
  - Nothing selected, **Project**: Title, Subtitle, Start date, then the editor prefs "Shift following phases when moving" (cascade) and "Snap to" (Day/Week), then the stats.
  - **Phase**: Name, Owner, Start, End (`input type="date"`), Duration (number of days; changing it sets end = start + n − 1 via `resizePhase` end), Progress (range + number), Colour swatches, Note (textarea, 4 rows), the task list (a checkbox for done, the name and the range; clicking a row selects that task), "Add task", and Move up/Move down (reorder), Duplicate and Delete.
  - **Task**: Name, Owner, Start, End, Done checkbox, the phase name (a link-button that selects the phase), Duplicate, Delete.
  - **Milestone**: Name, Date, Duplicate, Delete.
  - Text inputs commit on `change` (blur or Enter). Date inputs commit on `change`: an invalid or empty value reverts the input without committing. Start goes through `resizePhase` start, End through `resizePhase` end with the cascade pref. Each commit is one history entry labelled for its field, for example "Change Design end date".

### 5.5 Inline text editing (canvas and header)

- **Header title/subtitle**: the `h1` and `p` themselves get `contenteditable` on click (edit mode only).
- **SVG text** (phase name and owner, task name and owner, milestone name): a single `div#inline-editor` is absolutely positioned inside `#canvas-stage`, over the text's `getBBox`, plus 6px of horizontal padding and a minimum width of 120px. It uses the same font size and weight, has a `--surface` background, a 2px `--accent` ring and radius 6, and its starting text is the current value with all of it selected. The SVG text is hidden (`visibility: hidden`) while editing. An empty owner field opens with the placeholder "Add owner".
- Set `contenteditable="plaintext-only"` when `'plaintext-only'` is supported (feature-detected: assign it and read it back), otherwise `"true"`. In both cases:
  - `paste`: `preventDefault()`. Take `clipboardData.getData('text/plain')` and `cleanLine` it with the field's max, then insert it at the selection via Range (`deleteContents`, `insertNode(document.createTextNode(text))`, collapse after).
  - `drop`, `dragover`: `preventDefault()` (no drops).
  - `beforeinput`: `preventDefault()` for `inputType` starting with `format`, and for `insertParagraph`, `insertLineBreak` and `insertFromDrop`.
  - `keydown` Enter (with or without Shift): commit. Escape: cancel (restore and close). `blur`: commit.
  - `input`: if `textContent` exceeds the field's max, truncate it and move the caret to the end.
- **Commit:** `v = cleanLine(textContent, max)`. If `v` equals the old value, close without a history entry. An empty value for a name or title reverts (names are required; the title may be empty only via the inspector, where an empty title shows the placeholder). An empty owner or subtitle is allowed. Otherwise the editor calls the matching op (`updateProject`, `updatePhase`, `updateTask` or `updateMilestone`) with the label `Rename <old>`.
- Any history-changing command (undo/redo, a shortcut op, save, mode switch, selection change) first **commits** an open editor.
- Clicking editable text in edit mode selects the item and opens the editor for that field, provided the pointer did not move more than 4px (otherwise it is a drag). Enter or F2 opens the editor on the selected item's name.

### 5.6 Drag and resize (mouse and pen only; edit mode only)

- On `pointerdown` (primary button, `pointerType !== "touch"`) on a phase block, a task bar or a milestone diamond, the hit zone decides the action. Within `min(8, w/3)` px of the left or right edge of a block or bar it is a resize (cursor `ew-resize`). Elsewhere it is a move (`grab`, then `grabbing`). The handler calls `setPointerCapture`, and drag mode starts after 4px of movement.
- During the drag, `dxDays = Math.round(dx / ppd)` (dx includes the change in container scroll). Then:
  - **Move**: `rawStart = addDays(origStart, dxDays)`; `snapped = snapDate(rawStart, prefs.snap, "move")`; `delta = diffDays(origStart, snapped)`. The preview doc is `movePhase(dragStartDoc, id, delta, {cascade: prefs.cascade})`.
  - **Resize**: `raw = addDays(origEdge, dxDays)`; `snapped = snapDate(raw, prefs.snap, edge)`. The preview is `resizePhase(dragStartDoc, id, edge, snapped, {cascade})`.
  - Tasks use `moveTask`/`resizeTask` and milestones use `moveMilestone` (no cascade).
  The preview is always computed from `dragStartDoc`, never cumulatively, and is rendered without touching history. A tooltip pill near the pointer shows `labelRange(start, end) · formatDuration`; when the move cascades and following phases moved, it adds "· N following phases shifted".
- Alt held during a drag snaps by day, whatever the pref.
- Auto-scroll: when the pointer is within 32px of an edge of `#canvas-scroll`, scroll by `(32 - distance) / 2` px per frame.
- On `pointerup`, commit the preview as **one** history entry ("Move Design", "Resize Design", …) if it differs from the start. Escape or `pointercancel` restores `dragStartDoc` with no history entry.
- Touch: no drag. A tap selects, and on narrow screens opens the bottom-sheet inspector. Native scrolling and pinch stay enabled (`touch-action: pan-x pan-y pinch-zoom` on the canvas).

### 5.7 Commands, undo/redo, keyboard

- Commands are the ops in §3.7, called with `prefs.cascade` where it applies. Every command that adds an item selects the new item. Adding a phase scrolls it into view and opens the inline name editor. Adding a task or milestone opens its editor too.
- **Nudges** (arrow keys) use the history key `"nudge:" + id + ":" + burst`. `burst` increments when more than 1000ms passes since the last nudge, so a run of rapid nudges is one undo step.
- **Undo/redo** commit any open editor, call `historyUndo`/`historyRedo`, re-render, and announce "Undid: <label>" or "Redid: <label>" in `#live`. The undo and redo buttons are disabled when they cannot act and show the label in their `title`.
- **Delete** shows a toast, "Deleted <name>", with an **Undo** button. That button calls undo only if `H.present` is still the delete entry; otherwise the toast just closes.
- Zoom changes (W/M/Q/Fit, or 1/2/3/0) set `prefs.zoom`, save the prefs and keep the horizontal centre date in view (compute the date at the viewport centre before the change, then scroll so it is centred after).
- The `?` overlay (`dialog#dlg-shortcuts`) lists §4.5 in a two-column grid of `<kbd>` elements built with textContent.

### 5.8 View mode

- Entered by `#btn-view`, by P, or by the URL hash `#view` at boot or on `hashchange`. It sets `html[data-mode="view"]`, hides the topbar actions, the inspector, the toolbar, the ghosts, the grips and the selection, disables editing and dragging, and renders with zoom `fit` (re-rendered on resize via a ResizeObserver on `#canvas-scroll`, throttled to one per frame). The header keeps the title, subtitle and stats, larger and centred to the canvas.
- `#view-exit` ("Exit view", bottom right, opacity .6, 1 on hover or focus) and Escape leave view mode.
- Entering view mode sets the hash to `#view` and leaving it clears the hash, both via `history.replaceState(null, "", url)` in try/catch, falling back to assigning `location.hash`.
- Tooltips (`<title>`) still work. Inline editing, the shortcuts that change the doc and drags do nothing.

### 5.9 Accessibility

- The canvas items are focusable buttons (§5.3). Focus selects. The keyboard covers every operation in §4.5, and the inspector is a normal form with `<label for>` on every field.
- `#sr-outline-list` is rebuilt (debounced 300ms) from `describeDoc` as a nested `ol`: phases at level 1 with their tasks at level 2, then a "Milestones" item with the milestones. describeDoc's texts:
  - Phase: `"<name>. Owner <owner>. <labelRange> (<formatDuration>). <progress>% done. <done> of <n> tasks done."` The owner part is omitted when empty and the task part when n = 0. When the phase overlaps its predecessor, append `" Starts before <prev name> ends."`
  - Task: `"<name>, <labelRange>[, owner <owner>][, done]."`
  - Milestone: `"Milestone <name>, <labelDate long>."`
- Announcements in `#live`: save results, undo/redo, the result of a drag ("Design moved to 9 Nov – 11 Dec 2026"), add and delete.
- Every icon button has an `aria-label`. Toggles use `aria-pressed`. Menus use `aria-haspopup`/`aria-expanded`, with arrow-key navigation and Escape to close. Dialogs use `<dialog>` with `showModal()` (focus is trapped natively) and return focus to the opener on close.
- Focus ring: `:focus-visible` outline 2px `--accent`. On SVG items, a ring rect is shown via `.item:focus-visible .ring { opacity: 1 }`.
- Contrast: `--text-2` on `--surface` is at least 4.5:1 in both themes, and so is block text on soft fills (neutral text, low-opacity fills).

### 5.10 Save model

**Boot snapshot (the first statement of the UI IIFE, before anything touches the DOM):**
```
function takeSnapshot() {
  var root = document.documentElement.cloneNode(true);
  // 1. <html>: remove every attribute except lang.
  // 2. <head>: remove children that are not META, TITLE, STYLE#zendico-css or SCRIPT#zendico-doc.
  // 3. <body>: remove every attribute; remove element children whose id does not start with "zendico-".
  return '<!doctype html>\n' + root.outerHTML + '\n';
}
```
This works because the static markup keeps every runtime container empty (§2.1) and the UI script runs synchronously at the end of `<body>`, before any rendering. Raw-text elements (`script`, `style`) serialize verbatim. The first save may normalise whitespace around `</body>`; later saves are byte-stable apart from the doc block and `<title>`. `outerHTML` may be **read** exactly once in the UI, here, and is never assigned.

**Boot sequence:**
1. `SNAPSHOT = takeSnapshot()`.
2. `parseDoc(document.getElementById('zendico-doc').textContent)`.
   - If it fails: render the error state, a centred card "This file's project data could not be read" with the error list as `<li>` textContent and the buttons "Start a new project" (`createEmptyDoc` with a new id and today's date) and "Paste JSON…". Saving still works if SNAPSHOT has exactly one doc block.
   - If it has warnings: `console.warn` them and show a toast "Loaded with N automatic fixes".
3. Load the theme and prefs (try/catch). Apply `data-theme` if the user chose one.
4. `H = historyCreate(doc)`; `savedJson = fileDocJson = JSON.stringify(doc)`.
5. Draft check (§5.11).
6. Mode from the hash. Render. Bind events. Expose `window.zendico`.

**Save** (`save({ forcePicker })`, from Ctrl+S, `#btn-save` or Save as):
1. Commit any open editor. If `saving`, set `saveQueued = true` and return. After the current save finishes, run one more save if the doc changed meanwhile.
2. `text = serializeFile(SNAPSHOT, doc)` in try/catch. On failure, toast "Couldn't build the file: <message>" and stop.
3. If `typeof window.showSaveFilePicker === "function"`:
   - If there is no `fileHandle` or `forcePicker` is set, call `showSaveFilePicker({ suggestedName: slugify(doc.title) + ".zendico.html", types: [{ description: "Zendico project", accept: { "text/html": [".html"] } }] })`. On `AbortError`, return false silently (the state stays dirty).
   - Then `const w = await fileHandle.createWritable(); await w.write(text); await w.close();`.
   - On success: `savedJson = JSON.stringify(doc)`, remove the draft, set the status to "Saved", show the toast "Saved to <handle.name>" and announce it.
   - On any other error (`NotAllowedError`, `SecurityError`, write failure): `fileHandle = null`, toast "Couldn't write the file (<name>). Downloaded a copy instead.", then fall through to download.
4. **Download fallback:** `Blob([text], {type: "text/html"})`, `URL.createObjectURL`, a temporary `<a download="<slug>.zendico.html">` clicked, then `URL.revokeObjectURL` after 1000ms. Mark it saved (`savedJson`, remove the draft) with the status "Saved (downloaded)" and the toast "Downloaded <slug>.zendico.html. Replace your old file with it to keep the changes."
5. The status pill shows "Unsaved changes" (an amber dot) when dirty, "Saving…" while saving, and "Saved" (a green check) otherwise.

**beforeunload:** when dirty, `e.preventDefault(); e.returnValue = ""`.

### 5.11 Draft (crash recovery only)

- Key `"zendico.draft." + doc.id`. Value `JSON.stringify({ v: 1, savedAt: Date.now(), baseJson: fileDocJson, doc })`.
- Written 600ms (debounced) after any change while dirty. Removed when not dirty (an undo back to the saved state, or a save). Every access is in try/catch; a failed write is ignored apart from a `console.warn` once per session.
- At boot, read the draft. If it parses, `v === 1`, `validateDoc(draft.doc).ok` holds and `JSON.stringify(normalized draft doc) !== fileDocJson`, show `#recovery-banner`: "Unsaved changes from <relative time, e.g. "12 minutes ago"> were found. [Restore] [Discard]". When `draft.baseJson !== fileDocJson`, the text adds "The file has changed since then."
  - Restore: `commit(draftDoc with id forced to the file's id, "Restore draft")`. This leaves the state dirty, and Undo returns to the file version.
  - Discard: remove the draft key. Either way, hide the banner.
- A corrupt draft (bad JSON or an invalid doc) is removed silently.

### 5.12 Export, JSON exchange, agent API

- **Export SVG:** build a fresh standalone SVG from the current layout with `editable: false`, the current zoom (fit in view mode) and export-mode `paint`, so every colour is resolved. It contains the axis and diagram in one `<svg xmlns=… width height viewBox>`, a `--bg` background rect, `font-family` set to the stack, a header area 72px tall with the title (20px/650) and subtitle (13px), and no selection, grips or ghosts. It is downloaded as `<slug>.svg` with the type `image/svg+xml` and an `<?xml version="1.0" encoding="UTF-8"?>` prolog.
- **Export PNG:** the same SVG string goes into `Blob` → object URL → `Image` → canvas at `scale = min(2, 16384/w, 16384/h)` → `toBlob("image/png")` → download `<slug>.png`. Errors give the toast "PNG export failed".
- **Copy JSON:** `JSON.stringify(doc, null, 2)` (unescaped) via `navigator.clipboard.writeText`. If that fails, open `dlg-json` in read-only mode with the text selected, plus a note "Press Ctrl+C to copy". The toast says "Project JSON copied".
- **Paste JSON…:** opens `dlg-json` with a textarea and a live validation list (errors in `--danger`, the first 20 warnings in `--warning`, built with textContent). **Apply** is disabled until `parseDoc` succeeds. Applying runs `commit(result.doc with id = current doc id, "Paste JSON")`, so it is one undoable step.
- **New project…:** a confirm dialog ("Replace this project with an empty one? You can undo this."), then `createEmptyDoc({ id: newDocId(), title: "Untitled project", start: today })` committed as "New project". `newDocId()` = `"zd_"` + 10 base36 chars from `crypto.getRandomValues`.
- **`window.zendico`** = `Object.freeze({ version: "1.0.0", getDoc, loadDoc, serialize })`:
  - `getDoc()` returns a deep copy (`JSON.parse(JSON.stringify(doc))`).
  - `loadDoc(input)` accepts a string or an object and returns `{ ok, errors, warnings }`. A string goes through `parseDoc`; an object goes through `validateDoc`. It never throws. On ok it applies the doc like Paste JSON (keeping the current id), re-renders, and returns `{ok: true, …}`.
  - `serialize()` returns `serializeFile(SNAPSHOT, doc)`.

### 5.13 Security rules (enforced by review and the static test)

1. User data reaches the DOM only through `textContent`, `setAttribute` (for `aria-label`, `title`, `data-*` and SVG geometry) and `value`. Never through `innerHTML`, `outerHTML =`, `insertAdjacentHTML`, `document.write`, `DOMParser` or `createContextualFragment`.
2. No `eval`, no `new Function`, no string arguments to `setTimeout`/`setInterval`, no `javascript:` URLs, and no `setAttribute('on…')`.
3. Colours reach attributes only as palette keys, validated against PALETTE and mapped to `var(--c-<key>)`. Ids are validated by regex before being used as `data-id`. Lookups by id use `Array.find` or a `Map`, never plain-object indexing.
4. Contenteditable is plain text only (§5.5): paste becomes text, drop is blocked, and formatting input is blocked. The value is read with `textContent` and cleaned.
5. The doc block is written only through `serializeDoc` (with `<`, `>` and `&` escaped). The `<title>` is written only through `escapeHtml`.
6. Zero network: the CSP meta (§2.1), no `src`/`href` pointing at http(s) or `//`, no `@import`, no `@font-face`, no `<link>`. Object URLs (`blob:`) only for downloads and export.
7. Storage is limited to the keys `zendico.theme`, `zendico.prefs` and `zendico.draft.<id>`, every access in try/catch. A stored pref is validated on read (unknown values give the defaults).

---

## 6. Edge cases ([core] = node test, [static] = node test on the file text, [ui] = manual/reviewer check)

**Dates**
1. [core] `parseDate("2026-02-29")` is null; `"2028-02-29"` is valid; `"2026-2-3"`, `"2026-02-03T00:00"`, `" 2026-02-03"`, `20260203` and null give null.
2. [core] `parseDate("1969-12-31")` and `"2200-01-01"` give null (range); `MIN_DATE` and `MAX_DATE` are valid.
3. [core] `addDays("2026-03-28", 2)` is `"2026-03-30"` across the EU DST change, and `addDays("2026-10-31", 2)` is `"2026-11-02"`. Run once with `process.env.TZ` set to `"America/Los_Angeles"` and once with `"Pacific/Kiritimati"` (spawn or set before load) to prove there is no timezone off-by-one.
4. [core] `diffDays(a, b) === -diffDays(b, a)`, and `addDays(a, diffDays(a, b)) === b`, over 500 random pairs.
5. [core] `addDays(MAX_DATE, 5) === MAX_DATE` and `addDays(MIN_DATE, -1) === MIN_DATE` (clamped).
6. [core] `addMonths("2026-01-31", 1) === "2026-02-28"`, `addMonths("2028-01-31", 1) === "2028-02-29"` and `addMonths("2026-12-15", 1) === "2027-01-15"`.
7. [core] `dayOfWeek("2026-11-02") === 0` (Monday) and `startOfWeek("2026-11-08") === "2026-11-02"` (Sunday maps to the previous Monday).
8. [core] `snapDate` with week: Thu 2026-11-05 in "move" gives 2026-11-02; Fri 2026-11-06 gives 2026-11-09; in "end" mode Wed 2026-11-04 gives 2026-11-01, Thu gives 2026-11-08 and a Sunday stays. Day mode gives the identity.
9. [core] `labelRange` for the same day, the same year and across years matches §3.3 exactly, with the en dash. `formatDuration` of 1, 5, 13, 14, 33 and 70 gives "1 day", "5 days", "13 days", "2 weeks", "5 weeks" and "10 weeks".

**Validation**
10. [core] The sample doc in the file validates with 0 errors and 0 warnings, and `validateDoc(sample).doc` deep-equals the sample (the normalized form is a fixed point).
11. [core] Non-object inputs (`null`, `[]`, `"x"`, `5`) give ok false with a `(root)` error. `parseDoc` of text that is not JSON gives "Invalid JSON: …".
12. [core] `format: "bento"` gives an error. `version: 2` gives the error "newer Zendico (version 2)". `version: "1"` gives an error.
13. [core] Prototype pollution: `parseDoc('{"format":"zendico","version":1,"start":"2026-01-05","__proto__":{"polluted":1},"phases":[{"__proto__":{"x":1},"id":"__proto__","name":"A","start":"2026-01-05","end":"2026-01-09"}]}')` gives ok, `({}).polluted === undefined`, no own `__proto__` key anywhere in the output, the phase id regenerated as `p1`, and an "Unknown field ignored" warning for both.
14. [core] A duplicate id across a phase and a task: the first wins and the second gets the next free id with a warning. A reserved id like `constructor` is regenerated.
15. [core] A phase with `end < start` gets swapped with a warning. A task missing `end` is an error with path `phases[0].tasks[1].end`.
16. [core] `progress` of 150 gives 100, -3 gives 0, 42.6 gives 43, "50" gives 0 with a warning, and a missing value gives 0 with no warning.
17. [core] An invalid colour gives `PALETTE[index % 9]` with a warning; a missing colour assigns it silently.
18. [core] Strings: a name with `"\n"`, `"‮"` or NUL is cleaned; a 500-char name is truncated to 80 code points with a warning; an emoji at the boundary is not split (code points). A note keeps its `"\n"`.
19. [core] Limits: 101 phases, 101 tasks in one phase, 2001 tasks in total and 101 milestones each give an error. Exactly 100/100/2000/100 are ok.
20. [core] `parseDoc` with text longer than 2,000,000 chars gives the "too large" error without calling JSON.parse (check timing, or that a 2,000,001-char invalid-JSON string reports "too large", not "Invalid JSON").
21. [core] Unknown root keys (`settings`, `foo`) are dropped with warnings. More than 100 warnings are capped, ending with an "…and N more" entry.
22. [core] A missing doc `id` derives `"zd_" + hash32(...)`, and the same input gives the same id twice.
23. [core] A missing doc `start` with phases gives the earliest phase start plus a warning; with no phases it is an error.
24. [core] `parseDoc` of a whole zendico.html text (the file itself) gives ok and the sample doc. HTML without a doc block gives "No Zendico project found in this HTML".

**Ops and cascade**
25. [core] `movePhase(sample, "p2", 7, {cascade: true})`: p2 moves +7, p3–p5 each move +7 (tasks too), p1 and the milestones are unchanged, and the input object is unchanged (deep-frozen input does not throw).
26. [core] `movePhase` with cascade false: only p2 and its tasks move. Then `layout(...).arrows` for p2→p3 has `conflict: true`.
27. [core] `movePhase(sample, "p3", -10, {cascade: true})` pulls p4 and p5 earlier by 10. The p2→p3 arrow becomes a conflict, and p1/p2 are untouched.
28. [core] `resizePhase(..., "end", +5 days, {cascade: true})` shifts followers by 5. `resizePhase(..., "start", …)` never shifts followers. A resize past the other edge clamps to a 1-day phase.
29. [core] Delta clamping: on a doc where the last phase ends at `MAX_DATE - 3`, `movePhase(first, +10, cascade)` applies +3 to every affected phase, and no date exceeds MAX_DATE.
30. [core] `addPhase` after p2 with cascade true: the new phase starts 2026-12-07 (p2 end + 1 = Saturday 12-05, so the next Monday) and ends 2026-12-20, and p3 is pushed so that it starts 2026-12-21, with p4/p5 shifted by the same amount. With cascade false, nothing else moves.
31. [core] `addPhase` on an empty doc starts at `doc.start` (moved to Monday when that is a weekend). The id is `p1` when unused. The colour differs from the previous phase's.
32. [core] `duplicatePhase` copies tasks with new unique ids and keeps the same duration. The name is "Design (copy)". A long name is truncated to 80.
33. [core] `reorderPhase` at the first index with dir -1 returns the same reference. A swap keeps the dates.
34. [core] `addTask` on a collapsed phase expands it. When the last task already ends on the phase end, the new task is 1 day long on the phase end.
35. [core] Ops on an unknown id return the identical reference (`===`). `updatePhase` with an identical value also returns the same reference.
36. [core] `updatePhase` with `name: "   "` keeps the old name. `color: "red"` is ignored. `progress: NaN` is ignored. Unknown patch keys (`id`, `start`, `__proto__`) are ignored.
37. [core] `nextId` skips used ids: with p1, p2 and p4 present it gives `p3`.

**Layout**
38. [core] The sample at zoom "month", width 1200, today "2026-12-02": 5 phases with strictly increasing `rowY`; `x` increases phase by phase (a staircase); 4 arrows, none in conflict; `today.x` lies between p2's x and x+w; 2 milestones; `lane` is non-null.
39. [core] `phases[i].w === days * ppd` (rounded); `progressW === w * progress / 100`; p1 `progressW === w`.
40. [core] A collapsed phase has `tasks: []` and keeps `taskCount`/`doneCount`. The expanded p2 lists 3 tasks with rows between p2's row and p3's row.
41. [core] `editable: false` gives `addPhase === null`, every `addTask === null`, a lane of null when there are no milestones, and a smaller `height` than editable mode.
42. [core] Zoom "fit" at viewport 800: `width` ≤ 800 + 1 and ≥ 800 - 1, unless clamped by FIT_MIN (test that with a 60-year span, where the width exceeds the viewport). Zoom "week" over a 60-year span gives `width ≤ maxCanvasWidth`.
43. [core] Ticks: month zoom has a minor tick at each month start with labels "Oct", "Nov"…, and majors include "2027". Week zoom has a minor tick every Monday and non-empty weekends. Quarter zoom has minor labels "Q4", "Q1"…
44. [core] An invalid zoom ("days") is treated as "month". A viewportWidth of NaN or 10 is treated as 320. An empty doc (no phases or milestones) produces a valid layout of 90+ days with `arrows: []`.
45. [core] Arrow routing: a gap ≥ 20px gives a 3-segment path starting `"M sx sy H"`. Overlapping phases give the 5-segment route via `q.rowY` and `conflict: true`.
46. [core] Labels: a 1-day phase at quarter zoom gets `labelMode "right"` and `labelX = x + w + 10`. Two milestones 1 day apart: the second label has `labelVisible: false`.
47. [core] Determinism: two calls with the same input give deep-equal output, and all numbers have at most 2 decimals.

**History**
48. [core] Push 3 docs, undo twice, redo once; `historyDoc` matches at each step, and the push after an undo clears `future`.
49. [core] Pushing a doc identical to the present returns the same H. Pushes with the same `key` coalesce into one entry, and a different key or a null key does not. After an undo, a push with the old key does **not** coalesce into the restored entry.
50. [core] Cap: 250 distinct pushes leave `past.length === 200`, and the oldest entries are dropped. `maxChars` trimming drops the oldest entries when the total exceeds the limit (test with a small `maxChars` option).
51. [core] Undo with no past and redo with no future return the same H. The H passed in is never mutated (deep-freeze it).

**Serialization**
52. [core] `serializeDoc` of a doc whose names contain `</script><script>alert(1)</script>`, `<!--`, `&amp;`, U+2028 and `$&`: the output has no `<` character, `JSON.parse` round-trips it exactly, and `serializeFile(readHtml(), doc)` still has exactly one doc block, which extracts back to the same doc.
53. [core] `serializeFile` keeps every byte outside the doc block and `<title>` identical to the snapshot (compare the prefix before the block and the suffix after it).
54. [core] Idempotence: `serializeFile(serializeFile(s, a), b) === serializeFile(s, b)`.
55. [core] `serializeFile` on a snapshot with 0 or 2 doc blocks throws the "expected exactly one" error. A non-string snapshot throws a TypeError.
56. [core] Title: a doc title `A & <B>` gives `<title>A &amp; &lt;B&gt; · Zendico</title>`. An empty title gives `<title>Zendico</title>`. A `<title>` that occurs after the doc block is not touched.
57. [core] The doc block regex accepts `<script type="application/json" id="zendico-doc" data-x="">` and an attribute order with `id` first.

**Static file**
58. [static] The CSP meta has exactly the directives in §2.1. There is no external `src`/`href`, no `<link>`, no `@import`, no `@font-face` and no `<script src>`.
59. [static] Exactly one doc block, whose JSON contains no raw `<` and parses to the sample. Order: doc block < `</head>` < `zendico-core` < `zendico-ui`. Exactly one core and one ui script.
60. [static] The core contains no `window|document|localStorage|navigator|setTimeout|setInterval`, `Date.now(`, `new Date()`, `Math.random`, `<script` or `</script` (case-insensitive). It contains `'use strict'` and `globalThis.ZendicoCore = Object.freeze(`.
61. [static] The UI contains no `innerHTML`, `insertAdjacentHTML`, `document.write`, `eval(`, `new Function`, `DOMParser`, `createContextualFragment`, `javascript:`, string timers or `setAttribute('on`. `outerHTML` occurs exactly once and is not followed by `=`. The UI contains no `<script` or `</script`.
62. [static] Every container listed in §5.2 is empty in the markup (`id="X"[^>]*></`). `<html lang="en">` has no other attributes. `<title>Website relaunch · Zendico</title>` is present.
63. [static] `loadCore()` exposes exactly the key set of §3.11 (compare sorted arrays).

**UI (manual or reviewer, in Chrome, plus a smoke test in Firefox and Safari)**
64. [ui] First open from `file://`: the sample renders as a staircase with arrows, the today line, two milestones, Design and Build expanded. The console has no errors and no network requests.
65. [ui] Click "Design" and type "Design & UX", then Enter: the canvas updates; Ctrl+Z restores "Design"; Ctrl+Shift+Z and Ctrl+Y redo. Pasting rich HTML (from a web page) inserts plain text only. Pasting multi-line text gives one line. Dropping a file onto the editor does nothing.
66. [ui] Drag Build right by about 2 weeks with cascade on: Test and Launch follow, the tooltip shows the dates and "2 following phases shifted", and the whole drag is one undo step. With cascade off, only Build moves and the Build→Test arrow turns dashed amber.
67. [ui] Drag Build's right edge: only the end changes, with week snap landing on a Sunday. Escape during a drag restores the doc with no history entry.
68. [ui] Keyboard only: Tab reaches the phases, tasks and milestones in order; arrows nudge (several rapid presses are one undo); Alt+↓ reorders; Space toggles tasks; Delete removes, and the toast's Undo restores; `?` opens the overlay.
69. [ui] Ctrl+S in Chrome: the first save opens the picker with `website-relaunch.zendico.html`. Later saves write silently. Reopening the saved file shows the edits, and the file source shows the readable JSON block at the top with `<title>` updated. Cancelling the picker keeps "Unsaved changes" and shows no error toast.
70. [ui] In Firefox (no File System Access): Ctrl+S downloads `<slug>.zendico.html`, which opens with the edits.
71. [ui] Saving a doc whose phase name is `</script><img src=x onerror=alert(1)>` and reopening it: the name shows literally, nothing executes, and the file still loads.
72. [ui] Make an edit, then close or reload the tab: the beforeunload prompt appears. Reload anyway: the recovery banner offers Restore/Discard, Restore brings the edits back (dirty), and Discard removes the draft. With localStorage blocked (Chrome third-party cookie setting, or a sandboxed iframe), the app still works with no draft and no errors.
73. [ui] Opening `zendico.html#view`, or pressing P, shows a read-only fit-to-width diagram with no chrome, re-fits on window resize, and Escape exits (clearing the hash).
74. [ui] Theme: follows the OS by default; the toggle switches, the choice persists across reloads, and "Match system theme" clears it. Every palette colour is readable in both themes. Under `prefers-reduced-motion`, there are no transitions.
75. [ui] Mobile (375px, touch emulation): the canvas pans in both directions, the axis stays sticky, a tap selects and opens the bottom-sheet inspector, editing dates there works, dragging does not move blocks, and nothing overflows horizontally outside the canvas.
76. [ui] Export PNG and SVG: the files open and show the diagram with the title, in the current theme, with no selection ring, grips or ghosts. The SVG has no `var(` references.
77. [ui] Copy JSON → Paste JSON with one phase's dates edited → Apply: the diagram updates in one undoable step. Invalid JSON shows errors and Apply stays disabled. Pasting a whole `.zendico.html` source works.
78. [ui] DevTools: `zendico.getDoc()` returns a copy (mutating it changes nothing); `zendico.loadDoc({format:"x"})` returns `{ok:false, errors:[…]}` and changes nothing; `zendico.loadDoc(validJsonString)` applies it; `zendico.serialize()` returns the full file text.
79. [ui] Corrupt the doc block by hand (invalid JSON): the error card lists the problem, and "Start a new project" gives an editable empty project that can be saved.
80. [ui] Empty project: the empty-state card appears; "Add phase" creates p1 at the project start and opens the name editor.
81. [ui] Rapid Ctrl+S twice during a slow save: exactly one extra save runs, with no interleaved writes.
82. [ui] A browser extension that injects a `<style>` into `<head>` or a `<div>` into `<body>` (simulate by adding one in DevTools **before** the UI script runs, or with a test page): the saved file does not contain it.

---

## 7. Acceptance criteria

1. `node --test` passes with the new test suite. The old CSV/number/waterfall/format/json tests no longer exist.
2. `zendico.html` is one file that opens from `file://` in current Chrome, Edge, Firefox and Safari with no console errors and zero network requests (DevTools Network panel is empty).
3. The sample "Website relaunch" project renders on first open: 5 phases as a descending staircase with finish→start arrows, a today line, 2 milestones, progress fills, owners and expandable tasks.
4. The project JSON is a readable, pretty-printed `<script type="application/json" id="zendico-doc">` block in `<head>`, before any other script. It contains no raw `<`.
5. Every text in §5.5 can be edited inline. Paste becomes plain text, and Enter commits.
6. Dragging a phase body moves its dates; dragging an edge changes start or end; snapping follows the Day/Week pref. With cascade on (the default), following phases shift by the same delta.
7. The floating toolbar and the inspector offer colour, % done, add task, add phase after, duplicate, delete and precise date inputs. The "+" ghosts add a phase at the end, a task and a milestone.
8. Every shortcut in §4.5 works as described. Undo/redo is multi-level (up to 200 steps), and a drag or a burst of nudges is a single step.
9. Ctrl+S rewrites the file in place via File System Access after the first pick, or downloads `<slug>.zendico.html` where that API is unavailable. A reopened saved file contains the edits, and `<title>` reflects the project title.
10. The dirty indicator, the beforeunload warning, and the localStorage draft with a restore banner all behave as in §5.10–5.11. All storage failures are harmless.
11. View mode (button, P, or `#view`) hides all editing chrome and fits the diagram to the width.
12. Light and dark themes follow the OS, have a persistent toggle, and keep every palette colour legible. There are no web fonts, transitions are 150–250ms, and none run under reduced motion.
13. PNG and SVG exports, Copy/Paste JSON and `window.zendico.{getDoc, loadDoc, serialize}` work as specified.
14. The core is DOM-free, deterministic and exposes exactly the keys in §3.11. Validation is prototype-pollution safe and enforces the limits in §3.2.
15. The security rules in §5.13 hold (static test plus review): no HTML sinks for user data, plain-text contenteditable, and an escaped doc block and title.
16. Keyboard-only use covers selection and every edit. Items have aria labels, and a hidden outline describes the whole project to screen readers.
17. On a 375px touch viewport, view, scroll and pan work, and selection with inspector editing works, without layout breakage.
18. README.md documents the new product (§8 task 6).

---

## 8. Task split (all tasks touch `zendico.html`, so they run **sequentially** in this order)

1. **[haiku] Scaffold.** Delete the 6 old test files (§2). Rewrite `tests/load-core.mjs` exactly as in §3.12. Replace `zendico.html` with the §2.1 skeleton: CSP, `<title>Website relaunch · Zendico</title>`, the doc block containing the §4.6 sample serialized with 2-space `JSON.stringify` (no `<`, `>` or `&` occur in it), an empty `<style id="zendico-css">`, the §5.2 static shell markup with the exact ids (containers empty, dialogs with static headings only), `<script id="zendico-core">` containing `'use strict'; globalThis.ZendicoCore = Object.freeze({});` and an empty `<script id="zendico-ui">` IIFE. Check: `node -e` with load-core's `readDoc()` parses.
2. **[sonnet] Core.** Implement all of §3 (dates, text, validation, model helpers, ops with cascade, layout, history, serialization) in `zendico-core`, with exactly the §3.11 export set and deep-frozen constants. Self-check with a scratch `node` script (not committed) for edge cases 3, 10, 13, 25, 30, 38, 52 and 54.
3. **[sonnet] UI part A: design system and rendering.** All CSS (§4.1–4.4, the responsive rules in §5.2, reduced motion, dark tokens). Theme and prefs loading (safe storage). Header, stats, the axis and diagram SVG rendering from `layout()` with `paint()` (§5.3), empty and error states, view mode and hash (§5.8), the outline and `#live` (§5.9), and SVG/PNG export (§5.12). Takes the boot snapshot first (§5.10, `takeSnapshot` only; saving comes in task 5).
4. **[sonnet] UI part B: interaction.** State/commit/history wiring (§5.1), selection and focus, the floating toolbar with popovers, the inspector (§5.4), inline editing with paste sanitising (§5.5), drag/resize/auto-scroll/snap (§5.6), commands, nudge coalescing, undo/redo, toasts with Undo, menus, the shortcut overlay and every key in §4.5 (§5.7), and the "+" ghosts.
5. **[sonnet] UI part C: save model and agent API.** Save with File System Access and the download fallback, queued saves and the status pill (§5.10). beforeunload. Drafts and the recovery banner (§5.11). Copy/Paste JSON, New project, and `window.zendico` (§5.12). The boot error path's "Start a new project".
6. **[haiku] README.md.** Replace it entirely: what Zendico is (one file that is its own editor), opening it, editing on the canvas (click, drag, edges, cascade, snap), the shortcuts table (§4.5), saving (File System Access vs download; "replace your old file"), view mode and `#view`, export, the JSON schema with the sample excerpt and the limits (§3.1, §3.2, §3.5), the agent API (`window.zendico`, editing the JSON block directly), privacy (no network, what localStorage holds) and running the tests (`node --test`).

After task 6: the tester writes `tests/core-*.test.mjs` and `tests/html-static.test.mjs` from §6 ([core] and [static] items). The reviewer verifies the [ui] items and §7.

---

## 9. Open questions

None block the build. The following product defaults were decided here; the orchestrator may overrule any of them before task 2:
- **Cascade = "shift following by the same delta"** (rigid, in both directions) for moves and end-resizes, and **"push only if overlapping"** for inserts. The alternative, MS-Project-style push-only for moves, was rejected as less predictable when moving earlier.
- **Zoom, snap and cascade are per-viewer preferences** (localStorage), not saved in the file. A shared file opens at month zoom, and in fit in view mode.
- **The sample ships with the fixed id `zd_sample_relaunch`.** Copies of the untouched sample share a draft key until "New project" is used. That is harmless, because the banner always asks before restoring.
- **Escaping:** the doc block escapes `<`, `>` and `&` as `<`, `>` and `&` (stricter than #549's `<\/`, and it also rules out `<!--`), per the orchestrator's task message.
