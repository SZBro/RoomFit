# RoomFit build log

## 2026-12-13 — Step 1: requirements and plan

**Planned.** Make a web app that runs locally, for planning a move: lay out an
apartment or house in 2D and place furniture with real dimensions to see what fits.
Before building, I asked about stack, units, how rooms are drawn, and which extras matter.

**Changed.** Nothing yet. I ran `git init` in `Layout/`: the folder was inside a git
repo that covered the whole user folder, so the project now has its own repo.

**Broke.** Nothing.

**Decided.**
- Plain HTML/CSS/JS with no build step, so it opens with a double-click and saves
  to `localStorage`. JSON export/import is the backup and the way to move data.
- Units: a ft/in ↔ m/cm toggle, with lengths stored internally in inches.
- Rooms: both rectangles (fast, exact) and point-by-point walls (for L-shapes and angles).
- Extras, all requested: rotation plus collision warnings, a furniture library, doors
  and windows with swing arcs, and multiple saved layouts.

**Next.** Build the page shell, then the app logic.

## 2026-12-13 — Step 2: page shell and styles

**Planned.** Lay out the screen: a toolbar, a left panel, the canvas, a right panel,
and a status bar.

**Changed.**
- `index.html`:
  - Toolbar: the six tools, undo/redo, the units toggle, Snap, Lock walls, Fit, Save
    PNG, Export, Import.
  - Left panel: layout picker (new, duplicate, rename, delete) and the furniture
    library with an "Add furniture" form.
  - Right panel: Selection, Fit check, Shortcuts.
- `styles.css`: a three-column grid, panel and button styles, and the warning colors
  (red for overlap, orange for outside the walls or a blocked door).

**Broke.** Nothing.

**Decided.** The canvas takes the remaining space, and all controls live in the side
panels so the drawing area stays clear.

**Next.** The app logic.

## 2026-12-13 — Step 3: app logic

**Planned.** All behavior in `app.js`: state and storage, units, geometry, tools,
rendering, panels, and import/export.

**Changed.** `app.js` (one IIFE):
- **State:**
  - Layouts hold `rooms`, `polys`, `items` and `openings`. The library and settings sit
    beside them.
  - A sample 1-bedroom layout and 16 common furniture pieces ship as defaults.
  - Saved to `localStorage` (debounced, and flushed on page unload).
  - Everything loaded goes through `normalizeLayout`.
- **Units:** `parseLen` and `fmtLen` (formats in CLAUDE.md).
- **Geometry:**
  - Rotated-rectangle corners and point tests.
  - Separating-axis overlap, point-in-polygon, polygon area and centroid.
  - Nearest wall segment, for snapping doors and windows.
  - Door swing geometry and sampling.
- **Tools:**
  - Select: move, rotate handle, room corner handles, wall-shape vertex handles,
    door/window end handles.
  - Room: drag out a rectangle.
  - Walls: click points, or type a length and press Enter.
  - Door and Window: click a wall; doors pick the floor side automatically.
  - Measure: drag between two points.
- **View:** pan by dragging empty space, Space, or right-drag; zoom with the wheel
  around the cursor; Fit; a scale bar; and a grid that adapts to the zoom.
- **Fit check:** overlap, past the walls, and door swing blocked, listed in the panel.
- **Panels:**
  - Selection: name, size, rotation, color, and actions (rotate, duplicate, save to
    library, front/back, delete).
  - Library: click a piece to place it.
- **Undo/redo:** snapshots of the current layout.
- **Keyboard:** 1–6 for tools; R and Shift+R; F and H for doors; arrow keys to nudge;
  Ctrl+D; Delete; 0 to fit; Esc.
- **Export:** JSON of everything; Import adds layouts and merges the library; Save PNG.

**Broke.**
- Opening `index.html` as a `file://` page in the built-in browser pane showed the
  page with no layout. The pane loads files outside a server as a static snapshot, so
  `app.js` never ran. I added `.claude/launch.json` (`python -m http.server 5178`) and
  tested over `http://localhost`. In a normal browser, double-clicking the file works.
- Room names and sizes were drawn on top of the furniture (the sofa covered "Living
  room"). I moved the room labels before the furniture in the draw order and centered
  them in the room.
- Furniture labels were cut off when the name or size was wider than the piece. Text
  is now squeezed to fit (`fillText`'s max-width argument) inside the clip box.
- My first test of typed wall lengths seemed to fail. The browser tool's "type" action
  inserts text without key events; sending real key presses worked. That was a test
  problem, not an app bug.
- I first wrote `render` and then reassigned it to add the warnings and status update.
  I replaced that with direct calls at the end of `render`.

**Decided.**
- Walls are drawn as thin lines, and room sizes are **interior** sizes, so the numbers
  match a tape measure and the fit check is exact.
- Clicking inside a room selects it. "Lock walls" exists so arranging furniture never
  moves a room by accident.
- Touching edges don't count as an overlap, so pieces can sit flush together.
- Pieces flush against a wall count as inside (0.3 in tolerance).
- After drawing a room, wall shape, door or window, the tool goes back to Select so the
  new thing can be named and sized right away.
- Rotation snaps to 15° with Snap on (Alt for free rotation). Magnet-to-wall only works
  for pieces at multiples of 90°.

**Next.** A README, then the course workflow files.

## 2026-12-13 — Step 4: README and first commit

**Planned.** Document how to run the app and what it does, then commit.

**Changed.**
- `README.md`: how to run it, a feature table, shortcuts, how it works, and the file
  layout.
- First commit (`e3e2dde`): app, styles, page, README, launch config.

**Broke.** Nothing. Git warned that it will switch the files to Windows line endings
(CRLF); that's harmless.

**Decided.** I kept `.claude/launch.json` in the repo so the browser test setup is
reproducible.

**Next.** Match the Mathle artifact setup: a spec file, this log, and a Pages deploy.

## 2026-12-13 — Step 5: spec, build log and GitHub Pages deploy

**Planned.** Use the same structure as the Mathle artifact: `CLAUDE.md` as the spec and
rules, `LOG.md` with one entry per step, and deploying to GitHub Pages on every push to
`main`.

**Changed.**
- `CLAUDE.md`: stack constraints (no build step, must work on `file://`), the file
  map, units, the data model and storage key, fit-check rules, tools, a "Later" list,
  and the workflow including the LOG.md entry format.
- `LOG.md`: this file, with steps 1–4 filled in from what was done.
- `.github/workflows/deploy.yml`:
  - On a push to `main` (or a manual run), it runs `node --check app.js`.
  - It copies only `index.html`, `styles.css` and `app.js` into `_site/` and deploys
    that folder with `actions/deploy-pages`.
- `README.md`: links to `CLAUDE.md` and `LOG.md`.

**Broke.** Nothing.

**Decided.**
- No Node project or npm: the CI's syntax check uses the `node` that ships on the runner.
- Only the three site files are published, not the docs or the `.claude/` folder.
- The repo's Pages source has to be set to "GitHub Actions" (Settings → Pages) once
  the repo is on GitHub. The workflow can't switch it on by itself.

**Next.** Create the GitHub repo and push, turn on Pages, and put the live link on the
portfolio card.
