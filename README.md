# RoomFit: 2D Apartment Layout Planner

RoomFit is a small web app for planning where furniture goes before a move. You draw the
apartment or house to scale, add furniture with real measurements, and see right away
if something overlaps, sticks through a wall, or blocks a door.

It runs fully locally: no account, no server, no internet. Your work is saved in the
browser's local storage automatically and can be exported to a JSON file.

## Running it

Open `index.html` in any modern browser (Chrome, Edge, Firefox). That's it.

If you'd rather serve it (for example to test on a phone on the same network):

```powershell
python -m http.server 5178
```

then visit <http://localhost:5178>.

> Data is stored per browser *and* per address: the file:// version and the
> http://localhost version keep separate saves. Use **Export / Import** to move layouts between them.

## Features

| Area | What you can do |
| --- | --- |
| **Rooms** | Drag out rectangular rooms, then type exact sizes in the Selection panel. Drag corner handles to resize. |
| **Walls** | Click corner points to draw any shape, such as L-shaped rooms or angled walls. While drawing, **type a length and press Enter** to place an exact wall in the direction of the mouse. Shift locks to 90°. |
| **Doors & windows** | Click a wall and they snap onto it. Doors show their swing arc. Flip the swing side (**F**) or the hinge (**H**). Drag the ends to change the width. |
| **Furniture** | Place pieces from the library, move them, and rotate them with the handle (snaps to 15°) or **R** for 90°. Edit the name, size, color, and angle. Pieces snap flush against walls. |
| **Fit check** | Red means two pieces overlap. Orange means a piece goes past the walls or blocks a door swing. Click a warning to select that piece. |
| **Units** | Toggle **ft/in ↔ m/cm** at any time. Inputs accept `6' 8"`, `80"`, `6ft 8in`, `203 cm`, `2.03m`, and so on. |
| **Library** | Common furniture is included. Add your own pieces with exact dimensions, or save any placed piece to the library. |
| **Layouts** | Keep several layouts (e.g. "Option A" / "Option B"). New, duplicate, rename, delete. |
| **Measure** | Drag to measure any distance (Shift = straight). |
| **Save / share** | Auto-saves locally. **Export** writes all layouts and the library to JSON, **Import** loads them back, and **Save PNG** saves an image of the current view. |
| **Undo / redo** | Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z). |

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| 1–6 | Select, Room, Walls, Door, Window, Measure |
| Drag empty space / Space+drag / right-drag | Pan |
| Mouse wheel | Zoom around the cursor |
| R / Shift+R | Rotate selection ±90° |
| Arrow keys (Shift = bigger step) | Nudge selection |
| Ctrl+D | Duplicate |
| Delete | Delete selection |
| F / H | Flip door swing side / switch hinge |
| Hold Alt | Temporarily turn snapping off |
| 0 | Fit layout to screen |
| Esc | Cancel drawing / deselect |

## How it works

- **Plain HTML, CSS, and JavaScript**, with no frameworks or build step: `index.html`, `styles.css`, `app.js`.
- Everything is drawn on an HTML `<canvas>`. Positions are stored in **inches** internally, and the unit
  toggle only changes how lengths are shown and how typed numbers without a unit are read.
- **Overlap detection** uses the separating-axis theorem, so it works for rotated furniture too.
- **"Past the walls"** checks every corner and edge midpoint of a piece against the union of room rectangles
  and closed wall shapes.
- **Door clearance** samples points across each door's quarter-circle swing and checks them against furniture.
- State is saved to `localStorage` (debounced), and undo/redo keeps snapshots of the current layout.

## Project structure

```
index.html   page layout: toolbar, side panels, canvas
styles.css   styling
app.js       all app logic: state, units, geometry, tools, rendering, panels, import/export
```

## Project docs and deploy

- [`CLAUDE.md`](CLAUDE.md): the spec. Rules, data model, units, fit-check rules, workflow.
- [`LOG.md`](LOG.md): build log, one entry per step: what was planned, what changed, what
  broke, and what was decided.
- `.github/workflows/deploy.yml`: on every push to `main`, it syntax-checks `app.js` and
  publishes the site to GitHub Pages (set the repo's Pages source to "GitHub Actions").

## Credits

Built for TCSS 490 (Autumn 2026) as an extra artifact. Developed with help from Claude Code (Anthropic).
