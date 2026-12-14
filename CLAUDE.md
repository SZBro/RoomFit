# RoomFit

A local 2D layout planner for moving. The user draws an apartment or house to scale,
adds furniture with real measurements, and sees right away whether things fit: overlaps,
pieces sticking through walls, and furniture blocking a door's swing.

Course project: TCSS 490 extra artifact. Keep `LOG.md` updated (see Workflow).

## Stack
- Plain HTML / CSS / JavaScript. **No framework, no build step, no dependencies.**
- Must run by double-clicking `index.html` (a `file://` URL). That rules out ES module
  `<script type="module">` imports, which browsers block on `file://`: keep `app.js` a
  classic script (one IIFE).
- Drawing is on a single `<canvas>`; panels are plain DOM.
- Deployed as a static site on **GitHub Pages** (`.github/workflows/deploy.yml`).
- Never use `eval()` or `new Function()`. Put user text into the DOM with `textContent`,
  never `innerHTML` (the only `innerHTML` is the tool hint, which escapes typed input).

## Files
| file | what it holds |
|------|---------------|
| `index.html` | toolbar, left panel (layouts, furniture library), canvas, right panel (selection, fit check, shortcuts), status bar |
| `styles.css` | all styling |
| `app.js` | everything else: state, units, geometry, tools, rendering, panels, import/export |
| `.claude/launch.json` | `roomfit` = `python -m http.server 5178`, for testing in the browser pane |

## Units
- All lengths are stored in **inches** (floats). The ft/in ↔ m/cm toggle only changes
  display and how a bare number is read.
- `parseLen` accepts `6' 8"`, `6'8`, `6ft 8in`, `80"`, `203 cm`, `2.03m`, `2030mm`.
  A bare number is inches (ft/in mode) or cm (m/cm mode); a bare number right after
  feet is inches.
- `fmtLen` shows ft/in to the nearest ½ inch (`6' 8"`, `5'`, `8"`), and metric as cm
  under 3 m, otherwise m to 2 decimals.
- Snap step: 3 in or 5 cm. Hold Alt to turn snapping off for one action.

## Model (`localStorage` key `roomfit.v1`)
```
{ version, units: "imperial"|"metric", snap, lockWalls, currentId,
  layouts: [ { id, name, rooms, polys, items, openings } ],
  library: [ { id, name, w, d, color } ] }
```
- room: `{ id, name, x, y, w, h, color }`, an axis-aligned rectangle (x, y = top-left)
- poly: `{ id, name, points: [{x,y}], closed, color }`, walls drawn point by point
- item: `{ id, name, x, y, w, d, rot, color }`, x/y = center, `rot` in degrees,
  front = the local +y side (drawn with a small mark)
- opening: `{ id, kind: "door"|"window", x, y, len, rot, hinge: "left"|"right", flip }`,
  x/y = center on the wall, `rot` = wall direction, `flip` = swing to the other side
- Everything loaded (storage or an imported file) goes through `normalizeLayout`, so bad
  data gets defaults instead of crashing.

## Fit check (recomputed on every render)
- **Overlap** (red): separating-axis test on the rotated rectangles. Touching edges are
  not an overlap (0.05 in tolerance).
- **Past the walls** (orange, dashed): any corner or edge midpoint of a piece is outside
  every room rectangle and closed wall shape. Only checked when the layout has a floor.
- **Blocks a door** (orange): sample points across each door's quarter-circle swing
  fall inside a piece.
- Each warning is listed in the Fit check panel; clicking one selects the piece.

## Tools
Select (1), Room (2), Walls (3), Door (4), Window (5), Measure (6).
- Walls: typing a length + Enter places a wall in the cursor's direction (snapped to 90°
  within 8°). Enter with nothing typed, double-click, or clicking the first point closes
  the shape.
- Doors/windows snap to the nearest wall; a door picks the side that is floor.
- Furniture snaps flush to axis-aligned walls when its rotation is a multiple of 90°.
- "Lock walls" makes only furniture selectable.

## Later (not v1)
Wall thickness; curved walls; tracing over an uploaded floor-plan image; multiple floors;
labels for outlets/radiators; sharing a layout by link; touch pinch-zoom.

## Workflow
- Build in small steps and commit after each working step.
- Append to `LOG.md` after each step: what was planned, what changed, what broke, and
  what was decided (format below).
- Check every change in a browser (the `roomfit` launch config), with no console errors,
  before committing. Run `node --check app.js` too.
- Test both units and both opening methods (`file://` and `http://localhost`) when
  touching units, storage or script loading.
- Ask before adding any dependency or build step.

### LOG.md entry format
```
## YYYY-MM-DD — Step N: <short title>

**Planned.** …
**Changed.** … (files and what they now do)
**Broke.** … (or "Nothing.")
**Decided.** …
**Next.** …
```
