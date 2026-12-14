# 2D art prompts for the image chat: the missing sprites

- **Date:** 2026-12-14
- **Source:** [MISSING-MODELS.md](MISSING-MODELS.md) (the audit, checked on `main` at `90cbb1c`). Section
  numbers below are the audit's item numbers. Items 5 and 6 are split into one section per move or
  projectile (5a–5l, 6a–6h), because each needs its own art.
- **Name used here:** "the image chat" means the chat assistant whose built-in image generation you
  are using (the one with 1536×1024, 1024×1536 and 1024×1024 outputs). Its brand name is on the repo's
  originality denylist (`tools/qa/originality_scan.sh`, which CI runs on every branch), so this doc does
  not spell it out.
- **What this is:** ready-to-paste prompts for the image chat, plus the layout, colours,
  anchors and post-processing that make the result fit the game's atlases. Nothing here generates art,
  and no code is changed. Where the audit says a code change is needed to show the art, that change is
  listed under the item and is still to do.
- **Measured from the repo:** cell sizes, anchors and frame timing are from `src/`; colours were sampled
  from the shipped sheets in `assets/sprites/` (outline colours are the pixels next to transparency).
  Where the sheet and the code disagree, the prompts follow the sheet, because that is what the player
  sees. Example: Broccoli Head's jacket is violet on the sheet; the code fallback draws an orange hoodie.

## Summary

| Row | Asset | Images to request | Destination |
|---|---|---|---|
| 1 | Scattered golden tickets | 0 (code only) | none: uses props cells 0–2, which exist |
| 2 | Neon floater | 0 by recolour (recommended), or 1 | `assets/sprites/common/pills/pills_sheet.png` row 28 |
| 3 | Neon pellet pill | 0 by recolour (recommended), or 1 | `assets/sprites/common/pills/pills_sheet.png` row 29 |
| 4 | Broccoli Head hair-fix (exposed) pose | 2 (1 reference sheet, 1 strip) | `assets/sprites/common/bosses/bosses_sheet.png` row 21 (replace) |
| 5a | Tassel Fan poses (Rug Pull) | 2 | `assets/sprites/common/bosses/boss_moves_sheet.png` rows 36, 37 |
| 5b | Loom Columns poses (Rug Pull) | 2 | `boss_moves_sheet.png` rows 38, 39 |
| 5c | Fray Boomerang poses (Rug Pull) | 2 | `boss_moves_sheet.png` rows 40, 41 |
| 5d | Ink Seals poses (Library Demon) | 2 | `boss_moves_sheet.png` rows 42, 43 |
| 5e | Bookends poses (Library Demon) | 2 | `boss_moves_sheet.png` rows 44, 45 |
| 5f | Quill Fall poses (Library Demon) | 2 | `boss_moves_sheet.png` rows 46, 47 |
| 5g | Rail Burst poses (Broccoli Head) | 2 | `boss_moves_sheet.png` rows 48, 49 |
| 5h | Wheelie poses (Broccoli Head) | 2 | `boss_moves_sheet.png` rows 50, 51 |
| 5i | Board Drop poses (Broccoli Head) | 2 | `boss_moves_sheet.png` rows 52, 53 |
| 5j | Closing Bell poses (The Executive) | 3 (1 reference sheet, 2 strips) | `boss_moves_sheet.png` rows 54, 55 |
| 5k | Red Tape poses (The Executive) | 2 | `boss_moves_sheet.png` rows 56, 57 |
| 5l | Stamp poses (The Executive) | 2 | `boss_moves_sheet.png` rows 58, 59 |
| 6a | Tassel projectile | 1 | `assets/sprites/common/bosses/attacks_sheet.png` row 10 |
| 6b | Frayed roll projectile | 1 | `attacks_sheet.png` row 11 |
| 6c | Sliding book projectile | 1 | `attacks_sheet.png` rows 12–13 (one double-height row) |
| 6d | Diving quill projectile | 1 | `attacks_sheet.png` row 14 |
| 6e | Spinning wheel projectile | 1 | `attacks_sheet.png` row 15 |
| 6f | Hoverboard projectile | 1 | `attacks_sheet.png` row 16 |
| 6g | Red tape ribbon projectile | 1 | `attacks_sheet.png` row 17 |
| 6h | Rubber stamp projectile | 1 | `attacks_sheet.png` row 18 |
| 7 | Ballroom chandelier | 1 | new `assets/sprites/z3_capital_mansion/chandelier/chandelier_sheet.png` |
| 8 | Executive's chart-arrow mount | 1 | new `assets/sprites/common/bosses/executive_props_sheet.png`, cells 0–1 |
| 9 | Executive's flying tie | 1 | `executive_props_sheet.png`, cell 2 |
| 10 | Wizard Academy candle body | 1 | `assets/sprites/common/props/props_sheet.png` cell 51 |
| 11 | Enchanted broom | 1 | new `assets/sprites/z2_wizard_academy/broom/broom_sheet.png` |
| 12 | Duelist cape | 1 (+1 optional reference) | new `assets/sprites/common/cape/duelist_cape_sheet.png` |

**Total:** 41 generated images if rows 2 and 3 are recoloured (recommended), 43 if the image chat draws
them, plus 1 optional reference for row 12. Row numbers for new sheet rows are a proposal: the code reads them
from `boss_moves.json` and `attackArt`, so any free rows work if those point to them. Appending keeps
every existing index where it is. With all rows added the sheets grow to: `pills_sheet.png` 288×1440,
`boss_moves_sheet.png` 576×5760, `attacks_sheet.png` 192×608.

---

## 1. How to use this with the image chat

### 1.1 One-time setup

Raw generations stay out of git: `.gitignore` ignores `assets/**/_raw/`. Save the helper scripts from
section 1.7 as `assets/_raw/tools/*.py` (Python 3 with Pillow), then run from the repo root:

```bash
python3 assets/_raw/tools/make_refs.py
```

That writes enlarged (×4, nearest-neighbour, grey backdrop) crops of the shipped sheets to
`assets/_raw/refs/`. Attach those crops rather than the whole atlases: a 96 px sprite inside a
576×3456 sheet is too small for the image chat to read. Each crop's source rows are listed in the
script, so the attached image is exactly the shipped art.

### 1.2 What to attach

- **Every request:** the style lock (1.3) pasted first, then the row's prompt, in the same message.
  Attach the crops named under the row. Every row lists at least one crop from the same sheet family,
  so the outline, palette and pixel density are visible to the model.
- **Bosses (rows 4, 5a–5l):** that boss's poses crop and moves crop
  (`assets/_raw/refs/<boss>_poses_x4.png`, `<boss>_moves_x4.png`). For Broccoli Head and The Executive
  also attach their approved T-pose reference sheet (rows 4 and 5j) once it exists.
- **Projectiles (rows 6a–6h):** `assets/_raw/refs/attacks_x4.png` (the 10 shipped projectile rows) and
  the owning boss's moves crop, so the object matches what the boss holds or throws.
- **One chat per asset.** For two strips of one move (wind-up and strike), stay in the same chat and
  attach the accepted wind-up image when asking for the strike.

Shipped sources behind the crops (exact paths):

| Crop in `assets/_raw/refs/` | Source file | Rows (cell) |
|---|---|---|
| `rug_poses_x4.png` / `rug_moves_x4.png` | `assets/sprites/common/bosses/bosses_sheet.png` / `boss_moves_sheet.png` | 0–7 / 0–5 (96×96) |
| `demon_poses_x4.png` / `demon_moves_x4.png` | same two sheets | 8–15 / 6–11 |
| `broccoli_poses_x4.png` / `broccoli_moves_x4.png` | same two sheets | 16–23 / 12–23 |
| `executive_poses_x4.png` / `executive_moves_x4.png` | same two sheets | 24–31 / 24–35 |
| `attacks_x4.png` | `assets/sprites/common/bosses/attacks_sheet.png` | 0–9 (32×32) |
| `pill_floater_base_x4.png`, `pill_pellet_base_x4.png`, `pills_neon_x4.png` | `assets/sprites/common/pills/pills_sheet.png` | 22, 3, 14–20 (48×48) |
| `props_x4.png` | `assets/sprites/common/props/props_sheet.png` | 0–12 (48×48) |
| `sproto_idle_run_x4.png` | `assets/sprites/common/sproto/sproto_sheet.png` | 0–2 (64×64) |

### 1.3 Style lock (paste first, unchanged)

The wording follows the repo's existing locks: the sprite template in `prompts.md`, the boss pose prompt
in `prompts.md`, `docs/DESIGN.md` (art direction, originality) and the style anchor and negative block in
`docs/cutscene-art/STYLE_GUIDE.md`, adapted from story stills to sprites.

```text
STYLE LOCK, HPOS10I game sprite. 2D side-view pixel art game sprite, consistent palette, 16-bit style, matching the attached sprite sheets from the same game: an original early-1990s 16-bit console platformer look, bright, saturated and glossy. Crisp pixels on a true grid: every game pixel is one solid square block of exactly the block size given in the request, nearest-neighbor edges, no blur, no anti-aliasing, no soft gradients, no semi-transparent pixels, no painterly smear, no 3D render, no photograph. Dithering only where it reads as texture. Every sprite has a 1 game-pixel dark outline in the outline colour the request gives, never pure black. Light comes from the top-left: three to five steps of colour on each material, highlight top-left, shade bottom-right. Use only the colours the request lists. Readable silhouette at game size. Same right-facing camera (unless the request names another view), same proportions, same scale and the same base anchor in every frame; keep effects tight to the body. Original design only: no existing game characters, franchise designs, real people, logos, brands or printed text.
CANVAS: exactly the canvas size, grid and block size the request gives. Each frame sits fully inside its own cell and never touches or crosses the cell edge. The background is one flat colour edge to edge (the request names it): no gradient, no floor, no ground line, no cast shadow, no scenery, no border, no grid lines, no frame numbers, no labels.
NEGATIVE: no text, no letters, no numbers, no digits, no captions, no labels, no logos, no watermark, no signature, no UI, no HUD, no grid lines, no cell borders, no drop shadows, no glow halo outside the outline, no motion blur, no extra characters, no objects the request does not name.
```

### 1.4 Output rules

The image chat's output sizes are 1536×1024, 1024×1536 and 1024×1024; every request below uses one of
them. Each request names a layout, a **block size K** (image pixels per game pixel) and an **art area** (native
cell × K) centred in each layout cell. The cutter (1.7) reads each K×K block as one game pixel, so the
native size comes out exactly.

| Layout | Canvas | Cells (reading order) | Used by |
|---|---|---|---|
| L6 | 1536×1024 | 3 columns × 2 rows of 512×512: frames 1–3 top row left to right, 4–6 bottom row | 6-frame strips: pills, bosses, projectiles |
| L4 | 1536×1024 | 4 columns of 384×1024 | broom (4 frames) |
| L3 | 1536×1024 | 3 columns of 512×1024 | chandelier, cape (3 frames) |
| L2 | 1536×1024 | 2 columns of 768×1024 | chart arrow (2 frames) |
| L1 | 1024×1024 | 1 cell | tie, candle (1 frame) |
| REF | 1536×1024 | free layout | T-pose reference sheets (not cut) |

| Family | Native cell | K | Art area | Outline | Anchor in the native cell | Frame timing in game |
|---|---|---|---|---|---|---|
| Boss poses (4, 5a–5l) | 96×96 | 5 | 480×480 | `#302645` (deepest darks `#202137`) | Lowest opaque row y = 88 (stands on y = 89); body centred on x = 48 | Wind-up: once, spread over the telegraph. Strike: once in 26 ticks (60 Hz). Exposed: loop, 4 ticks a frame |
| Pills (2, 3) | 48×48 | 10 | 480×480 | `#241d36` (neon rows) | Lowest opaque row y = 39 (bottom anchor y = 40; the floater bobs at 38/37); centred on x = 24; faces right | Cols 1–4 motion loop, cols 5–6 charge flash |
| Projectiles (6a–6h) | 32×32 (book 32×64) | 15 (book 7) | 480×480 (book 224×448) | `#302645` | Centred in the cell; faces right (direction of travel) | 6-frame loop, 3 ticks a frame |
| Chandelier (7) | 96×48 | 5 | 480×240 | `#302645` | Hang point (chain top) at (48, 0) | Phase 1 frame 1; phase 2 alternates frames 2 and 3 |
| Arrow, tie (8, 9) | 80×32 | 9 (arrow), 12 (tie) | 720×288 / 960×384 | `#302645` | Arrow: boss origin at (40, 12). Tie: centre (40, 16) | Static; tie rotated by code |
| Candle (10) | 48×48 | 20 | 960×960 | very dark indigo, as the flame cells 24–29 | Dish bottom row y = 37; wick tip (24, 13) | Static |
| Broom (11) | 48×112 | 7 | 336×784 | `#241a33` | Pivot (band centre) at (24, 82) | 4-frame loop; sway by code |
| Cape (12) | 64×64 | 7 | 448×448 | `#202239` | Clasp at (32, 24) | 3 states; sway by code |

**Background.** Flat pure magenta `#FF00FF`, as in the repo's earlier generations (`prompts.md`). Rows 2
and 3 use flat pure green `#00FF00` instead, because the neon pills carry a pink highlight. If the image
chat offers a transparent background, that is fine too, as long as edges are hard (no partly transparent
pixels); the cutter treats any alpha under 50 % as empty.

**Palettes.** Every shipped sprite sheet uses binary alpha, and all but the props sheet use a small fixed
palette. The prompts list the exact colours; the cutter can snap every pixel to them (`--palette` /
`--colours`).

- **Boss family** (`bosses_sheet.png`, `boss_moves_sheet.png`, `attacks_sheet.png`, 44 colours; used by
  rows 4–9): outline `#302645`, deepest dark `#202137`, dark violets `#483455` `#49305e` `#55305f`;
  white `#f9f3e5`, cream `#fff0d0`; coral `#f3816b`, red `#dc5860`, dark red `#a8404e`, maroon `#713243`;
  golds `#ffe6ac` `#f5cc84` `#c6a095` `#987382`; skin `#edc8a8`; greens `#c5f0d5` `#b1dc93` `#76c478`
  `#57a267`; teals `#88d7c6` `#5eafa1` `#477d7c`; violets `#e1b8f4` `#bb81df` `#8c56c5` `#663b93`
  `#793884` `#cc75c4` `#a650a6`; greys `#b1bfd2` `#889cb0` `#7986a0` `#657991` `#485b73` `#3e5263`
  `#364058` `#565674` `#534668`.
- **Neon pills** (`pills_sheet.png` rows 14–20, 16 colours): outline `#241d36`; body `#49345d` `#685082`
  `#695087` `#956b9b`; pink highlight `#efb7df`; cyan `#77d8d6` `#a3fff3`; greys `#4f637a` `#5a687d`
  `#627187` `#798795` `#8193a6` `#b0c1c9`; charge orange `#ff9057` `#ffe3a1`.
- **Rows 10–12** use their code colours (listed in each row) with the outline of the sheet they join.

### 1.5 Requesting frame strips consistently

1. Start a new chat for the asset. Attach the crops and reference sheet. Paste the style lock, then the
   row's prompt, in one message.
2. Ask for one image. If the layout is wrong (frames merged, wrong cell count, text or grid lines),
   regenerate with the same message rather than editing.
3. When the layout is right but one frame drifts (different size, different colours, lost outline),
   send this in the same chat:

   ```text
   Edit the last image. Change only frame N (row R, column C of the grid): [what is wrong]. Keep every other frame pixel for pixel. Same character, same scale, same outline colour, same block size, same ground line, same flat background.
   ```

4. For the strike strip of a boss move, attach the accepted wind-up image and say: "Continue from this
   wind-up: frame 1 of the strike follows frame 6 of the wind-up." Same chat, same references.
5. Before cutting, check the scale: in every cell the sprite should be about the size the row gives
   (for example Broccoli Head about 44×72 game pixels, so about 220×360 image pixels at K = 5).
   The image chat tends to grow a character across frames; reject frames more than about 5 % off.
6. The cutter re-aligns every frame on the baseline (`--baseline`), so a few pixels of vertical drift
   are fixed in post. Horizontal drift is not; check that the body stays centred.

### 1.6 Post-processing

1. Save the generated PNG as `assets/_raw/gen/<row>-<name>.png` (for example
   `assets/_raw/gen/5a-tassel_fan-windup.png`).
2. Cut, key and downscale with the row's cutter arguments (listed under each row). `BOSS_PAL` is the
   boss family palette, the union of the three boss sheets (one sheet alone lacks a few colours); the
   array form works in both bash and zsh:

   ```bash
   BOSS_PAL=(assets/sprites/common/bosses/bosses_sheet.png assets/sprites/common/bosses/boss_moves_sheet.png assets/sprites/common/bosses/attacks_sheet.png)
   python3 assets/_raw/tools/cut_frames.py assets/_raw/gen/5a-tassel_fan-windup.png \
     assets/_raw/strips/5a-tassel_fan-windup.png --grid 3x2 --frames 6 --cell 96x96 --k 5 \
     --palette "${BOSS_PAL[@]}" --baseline 89
   ```

3. Open the strip at 800 % in a pixel editor (LibreSprite or Piskel, as `docs/higgsfield-workflow-guide.md`
   suggests). Fix stray pixels, a broken or double outline, and any frame whose body jumps sideways.
4. Place it on the atlas (the script grows or creates the sheet):

   ```bash
   python3 assets/_raw/tools/place_row.py assets/sprites/common/bosses/boss_moves_sheet.png \
     assets/_raw/strips/5a-tassel_fan-windup.png 36 96
   ```

   For a single cell use `ROW CELL_H COL CELL_W`, for example props cell 51 is
   `place_row.py assets/sprites/common/props/props_sheet.png <strip> 12 48 3 48`.
5. If the block grid did not line up (the strip looks noisy), crop the sprite by hand from the generated
   image, scale it with nearest-neighbour to the size the row gives, and redraw the outline.
6. Keep PNGs lossless, RGBA, binary alpha. Log each accepted generation in `prompts.md` (date, asset path,
   tool, the prompt) as the repo does for every generation. Describe the tool generically there too: its
   brand name fails `tools/qa/originality_scan.sh`.
7. Look at it in game: `npx vite --port 5180`, then the row's `?scene=...&mute` URL (from the audit).

### 1.7 Helper scripts (save under `assets/_raw/tools/`)

These were tested on synthetic input and on copies of the shipped sheets. They need Pillow.

`make_refs.py`:

```python
#!/usr/bin/env python3
"""Enlarged reference crops for the image chat (nearest neighbour x4, grey backdrop).
Run from the repo root. Writes to assets/_raw/refs/ (git-ignored)."""
import os
from PIL import Image

S = 'assets/sprites/common/'
CROPS = {  # name: (sheet, cell_w, cell_h, first_row, last_row)
    'rug_poses': (S + 'bosses/bosses_sheet.png', 96, 96, 0, 7),
    'demon_poses': (S + 'bosses/bosses_sheet.png', 96, 96, 8, 15),
    'broccoli_poses': (S + 'bosses/bosses_sheet.png', 96, 96, 16, 23),
    'executive_poses': (S + 'bosses/bosses_sheet.png', 96, 96, 24, 31),
    'rug_moves': (S + 'bosses/boss_moves_sheet.png', 96, 96, 0, 5),
    'demon_moves': (S + 'bosses/boss_moves_sheet.png', 96, 96, 6, 11),
    'broccoli_moves': (S + 'bosses/boss_moves_sheet.png', 96, 96, 12, 23),
    'executive_moves': (S + 'bosses/boss_moves_sheet.png', 96, 96, 24, 35),
    'attacks': (S + 'bosses/attacks_sheet.png', 32, 32, 0, 9),
    'pill_pellet_base': (S + 'pills/pills_sheet.png', 48, 48, 3, 3),
    'pill_floater_base': (S + 'pills/pills_sheet.png', 48, 48, 22, 22),
    'pills_neon': (S + 'pills/pills_sheet.png', 48, 48, 14, 20),
    'props': (S + 'props/props_sheet.png', 48, 48, 0, 12),
    'sproto_idle_run': (S + 'sproto/sproto_sheet.png', 64, 64, 0, 2),
}
os.makedirs('assets/_raw/refs', exist_ok=True)
for name, (path, cw, ch, r0, r1) in CROPS.items():
    sheet = Image.open(path).convert('RGBA')
    crop = sheet.crop((0, r0 * ch, sheet.width, (r1 + 1) * ch))
    back = Image.new('RGBA', crop.size, (200, 200, 200, 255))
    back.alpha_composite(crop)
    back.resize((crop.width * 4, crop.height * 4), Image.NEAREST).save(f'assets/_raw/refs/{name}_x4.png')
    print(f'assets/_raw/refs/{name}_x4.png')
```

`cut_frames.py`:

```python
#!/usr/bin/env python3
"""Cut a generated sprite image into native-size frames (Pillow only).

Each layout cell holds one frame. The art area (native cell x K) is centred
in the layout cell. Every KxK block becomes one game pixel (its most common
colour). The flat key colour becomes transparent. Optional: snap colours to
palette PNGs or a hex list and move each frame so its lowest pixel sits on a baseline.
"""
import argparse
import os
from PIL import Image

p = argparse.ArgumentParser()
p.add_argument('src')
p.add_argument('out')
p.add_argument('--grid', default='3x2', help='generated image layout: columns x rows')
p.add_argument('--frames', type=int, default=6, help='frames to keep, reading order')
p.add_argument('--cell', default='96x96', help='native cell: width x height')
p.add_argument('--k', type=int, required=True, help='image pixels per game pixel')
p.add_argument('--key', default='ff00ff', help='flat background colour (hex)')
p.add_argument('--tol', type=int, default=120, help='key tolerance, sum of RGB differences')
p.add_argument('--palette', nargs='+', default=[], help='PNGs whose opaque colours are the only colours allowed')
p.add_argument('--colours', default='', help='extra allowed colours, comma-separated hex')
p.add_argument('--baseline', type=int, help='lowest opaque row of every frame becomes baseline - 1')
a = p.parse_args()

im = Image.open(a.src).convert('RGBA')
cols, rows = map(int, a.grid.split('x'))
cw, ch = map(int, a.cell.split('x'))
bw, bh = im.width // cols, im.height // rows
key = tuple(int(a.key[i:i + 2], 16) for i in (0, 2, 4))
pal = {c[:3] for path in a.palette for c in Image.open(path).convert('RGBA').getdata() if c[3]}
pal |= {tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) for h in a.colours.split(',') if h}
pal = sorted(pal) or None

def snap(c):
    return min(pal, key=lambda q: sum((x - y) ** 2 for x, y in zip(c, q))) if pal else c

strip = Image.new('RGBA', (cw * a.frames, ch), (0, 0, 0, 0))
for f in range(a.frames):
    ox = (f % cols) * bw + (bw - cw * a.k) // 2
    oy = (f // cols) * bh + (bh - ch * a.k) // 2
    frame = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
    for y in range(ch):
        for x in range(cw):
            box = im.crop((ox + x * a.k, oy + y * a.k, ox + (x + 1) * a.k, oy + (y + 1) * a.k))
            r, g, b, al = max(box.getcolors(a.k * a.k))[1]
            if al < 128 or sum(abs(v - w) for v, w in zip((r, g, b), key)) <= a.tol:
                continue
            frame.putpixel((x, y), snap((r, g, b)) + (255,))
    bb = frame.getbbox()
    if a.baseline and bb:
        moved = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        moved.paste(frame, (0, a.baseline - bb[3]))
        frame = moved
    strip.paste(frame, (f * cw, 0))
os.makedirs(os.path.dirname(a.out) or '.', exist_ok=True)
strip.save(a.out)
print(f'{a.out}: {a.frames} frames of {cw}x{ch}')
```

`place_row.py`:

```python
#!/usr/bin/env python3
"""Paste a frame strip into an atlas, growing (or creating) the atlas as needed.

usage: place_row.py SHEET STRIP ROW CELL_H [COL CELL_W]
The strip's top-left lands at (COL * CELL_W, ROW * CELL_H). Whatever was in that
rectangle before is cleared first."""
import os
import sys
from PIL import Image

sheet_path, strip_path, row, cell_h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
col, cell_w = (int(sys.argv[5]), int(sys.argv[6])) if len(sys.argv) > 6 else (0, 0)
strip = Image.open(strip_path).convert('RGBA')
x, y = col * cell_w, row * cell_h
sheet = Image.open(sheet_path).convert('RGBA') if os.path.exists(sheet_path) else Image.new('RGBA', (0, 0))
w, h = max(sheet.width, x + strip.width), max(sheet.height, y + strip.height)
if (w, h) != sheet.size:
    grown = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    grown.paste(sheet, (0, 0))
    sheet = grown
sheet.paste(Image.new('RGBA', strip.size, (0, 0, 0, 0)), (x, y))
sheet.alpha_composite(strip, (x, y))
os.makedirs(os.path.dirname(sheet_path) or '.', exist_ok=True)
sheet.save(sheet_path)
print(f'{sheet_path}: {sheet.width}x{sheet.height}, strip at ({x}, {y})')
```

`neon_recolour.py` (rows 2 and 3; see there):

```python
#!/usr/bin/env python3
"""Neon rows for the floater and the pellet pill by recolouring the Zone 1 rows,
the same way rows 14-20 were made (same alpha, palette swapped). Run from the repo
root. Writes assets/_raw/neon/neon_floater_row.png and neon_pellet_row.png."""
import os
from PIL import Image

SHEET = 'assets/sprites/common/pills/pills_sheet.png'
MAP = {  # Zone 1 colour -> neon colour, read from rows 21->14, 24->19, 23->16, 25->20, 26->18, 2->17
    '192d3f': '241d36', '247278': '49345d', '3ca99b': '695087', '7b9eaf': '685082',
    '9be5d0': '77d8d6', 'c3dadc': '956b9b', 'f2f8e8': 'efb7df', 'ffd05e': 'a3fff3',
    '4f637a': '4f637a', '5a687d': '5a687d', '8193a6': '8193a6', 'b0c1c9': 'b0c1c9',
    'ff9057': 'ff9057', 'ffe3a1': 'ffe3a1',
}
rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
MAP = {rgb(k): rgb(v) for k, v in MAP.items()}
sheet = Image.open(SHEET).convert('RGBA')
row = lambda r: sheet.crop((0, r * 48, 288, r * 48 + 48))
os.makedirs('assets/_raw/neon', exist_ok=True)
for name, base, twin_base, twin_neon in (('neon_floater', 22, None, None), ('neon_pellet', 3, 24, 19)):
    src = row(base)
    out = Image.new('RGBA', src.size, (0, 0, 0, 0))
    tb = row(twin_base).load() if twin_base is not None else None
    tn = row(twin_neon).load() if twin_neon is not None else None
    s, o = src.load(), out.load()
    for y in range(48):
        for x in range(288):
            c = s[x, y]
            if not c[3]:
                continue
            # where the pellet matches the base sniper pixel for pixel, copy the neon sniper pixel
            if tb is not None and tb[x, y] == c and tn[x, y][3]:
                o[x, y] = tn[x, y]
            else:
                o[x, y] = MAP[c[:3]] + (255,)
    out.save(f'assets/_raw/neon/{name}_row.png')
    print(f'assets/_raw/neon/{name}_row.png')
```

### 1.8 Acceptance checklist (every row)

- [ ] Matches the attached shipped sprites: same outline colour and weight, same pixel density, same
      top-left light, colours only from the row's list (after snapping, nothing looks posterised).
- [ ] Readable at game size: view the cut strip at 100 % and at 300 %, next to the shipped row it joins.
- [ ] Frames line up: the anchor (feet, hang point, clasp, centre) is on the same pixel in every frame;
      no frame is bigger or smaller than its neighbours; loops run without a pop from the last frame to
      the first.
- [ ] No text, letters, digits, logos, watermark, grid lines, floor, shadow or scenery; background
      fully transparent after cutting; binary alpha.
- [ ] Original: no resemblance to an existing game character or a real person (`docs/DESIGN.md`).

---

## 2. Prompts per row

### Row 1. Scattered golden tickets (pickup): code only, no art

The art exists: props cells 0 (`ticket`), 1 (`ticketTurn`), 2 (`ticketEdge`) in
`assets/sprites/common/props/props_sheet.png`. The tickets Sproto drops when hurt draw a 10×6 polygon
instead (`ScatteredTicket.drawTicket()`, `src/player/scattered_ticket.ts:145-181`).

**Code change (not made):** make `ScatteredTicket.draw()` use the placed ticket's drawing
(`drawTicket()` in `src/levels/objects/ticket_art.ts:48-50`, which picks cell 0, 1 or 2 from the spin
squash). No prompt: request art only if the shipped ticket looks wrong when scattered, which the audit
did not find.

---

### Row 2. Neon floater (enemy, Neon Rush Remix)

- **In game:** a tier-2 pill robot held up by a little propeller, hovering on a sine path (bobs and
  drifts). Zone 4 shows the mint Zone 1 floater (row 22) today. Hurtbox 24×16 at the node origin.
- **Recommended: no generation.** Every shipped neon row is a pixel-exact recolour of its Zone 1 row (same
  alpha, palette swapped: rows 21→14, 23→16, 2→17, 26→18, 24→19, 25→20; checked on the sheet), and
  `src/levels/z4/neon_pills.ts:1-5` says "only the palette changes". Run
  `python3 assets/_raw/tools/neon_recolour.py`; it writes `assets/_raw/neon/neon_floater_row.png`
  (288×48, 6 frames) with the same map. Check the seam stripe: on the neon chaser that stripe is cyan
  `#77d8d6`; the script makes the floater's grey-blue `#7b9eaf` pixels `#685082`, so repaint the seam
  pixels cyan by hand if they read better.
- **Files to attach (image chat fallback):** `assets/_raw/refs/pill_floater_base_x4.png` (row 22, the shape
  to keep), `assets/_raw/refs/pills_neon_x4.png` (rows 14–20, the palette to use).

```text
Recolour the attached Zone 1 floater sprite row into the game's neon palette, keeping the silhouette, size and every pixel position the same. Subject: a small pill robot, a two-tone medicine capsule lying sideways, held up by a thin propeller on a short mast, a dark visor slit with one glowing eye dot at the front (right), bolts on the seam band, facing right, side view. It is the same row as the first attached image (6 frames of 48x48 game pixels), redrawn in the neon colours of the second attached image: body dark violet #695087 with shade #49345d and mid #685082, light half dusty mauve #956b9b, pink shine #efb7df on the upper left, seam stripe and propeller highlights cyan #77d8d6, eye dot pale cyan #a3fff3, visor dark grey-blue #4f637a, outline #241d36 all round. In frames 5 and 6 (the charge flash) the eye dot is orange #ff9057 with a #ffe3a1 centre, as in the base row. No glow halo: the game draws its own cyan glow behind the body.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw the robot on a 48x48 game-pixel grid, each game pixel a solid 10x10 block, the 480x480 art area centred in the cell. Robot about 28 game pixels wide and 28 tall including the propeller, horizontally centred; its lowest pixel is 38 game pixels below the top of the art area in frames 1, 3 and 5 and 37 in frames 2, 4 and 6 (it bobs). Frame by frame: 1 propeller blade long (seen side-on), robot low; 2 blade medium, the whole robot 1 px higher; 3 blade short, robot low; 4 blade medium, robot 1 px higher; 5 as frame 1 with the orange charge eye; 6 as frame 2 with the orange charge eye. Background flat pure green #00FF00.
```

- **Output:** `assets/_raw/gen/2-neon_floater.png` → cutter
  `--grid 3x2 --frames 6 --cell 48x48 --k 10 --key 00ff00 --palette assets/sprites/common/pills/pills_sheet.png`
  (no `--baseline`: the floater bobs 1 px, lowest row 38 in frames 1, 3, 5 and 37 in 2, 4, 6, as in row
  22; fix by hand if needed). Then
  `place_row.py assets/sprites/common/pills/pills_sheet.png <strip> 28 48` (sheet becomes 288×1392, or
  288×1440 with row 29).
- **Acceptance:** 1.8, plus: overlay on row 22 and the alpha matches (recolour path: exactly; image chat
  path: within a pixel or two); colours only from the neon list; frames 5–6 differ from 1–2 only in the
  orange eye.
- **Code change (not made):** add `neonFloater: 28` to `PillSprite` (`src/levels/enemies/pill_sprite.ts`),
  a `NeonFloater extends Floater` in `src/levels/z4/neon_pills.ts` (palette `NEON_PILL`, sprite row 28,
  the same `glow()` as the others), a new `NEON_ENEMY.FLOATER` key registered in `registerNeonPills()`,
  and `floater: NEON_ENEMY.FLOATER` in `NEON_KINDS` (`src/levels/z4/zone.ts:32-39`). Note `docs/LEVELS.md:109` limits neon to T3/T4 pills; the floater is
  T2 (the T2 chaser already has a neon row).
- **See it:** `?scene=level:z4_neon_rush_remix/act1&mute`.

---

### Row 3. Neon pellet pill (enemy, Neon Rush Remix)

- **In game:** a tier-2 pill robot that stands still, turns to Sproto and fires a slow pellet along the
  ground; the cannon glows while it telegraphs (charge columns 5–6). Hurtbox 14×22, 14 px up. Zone 4
  shows the mint pellet pill (row 3) today.
- **Recommended: no generation.** Same as row 2: `neon_recolour.py` writes
  `assets/_raw/neon/neon_pellet_row.png`. The pellet pill is the base sniper (row 24) with a shorter
  cannon, so wherever the two match pixel for pixel the script copies the shipped neon sniper (row 19);
  the rest uses the colour map. The result matches row 19 exactly except the cannon length.
- **Files to attach (image chat fallback):** `assets/_raw/refs/pill_pellet_base_x4.png` (row 3),
  `assets/_raw/refs/pills_neon_x4.png` (rows 14–20; row 19, the neon sniper, is the same body with a
  longer cannon).

```text
Recolour the attached Zone 1 pellet pill sprite row into the game's neon palette, keeping the silhouette, size and every pixel position the same. Subject: a small pill robot standing upright, a two-tone medicine capsule on a short tread base, a dark visor slit with one glowing eye dot, a small antenna with a round tip, and a short boxy arm cannon pointing right at chest height, side view facing right. It is the same row as the first attached image (6 frames of 48x48 game pixels), redrawn exactly like the neon sniper in the second attached image (row 19, same body, longer cannon): body dark violet #695087 with shade #49345d and mid #685082, upper half dusty mauve #956b9b, pink shine #efb7df on the upper left of the dome, seam stripe and cannon muzzle cyan #77d8d6, eye dot and antenna tip pale cyan #a3fff3, visor and treads grey-blue #4f637a and #5a687d, outline #241d36 all round. Frames 5 and 6 are the charge flash: antenna tip, eye dot and cannon muzzle turn orange #ff9057 with #ffe3a1 centres, exactly as in the base row. Keep the pellet pill's short cannon. No glow halo: the game draws its own cyan glow.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw the robot on a 48x48 game-pixel grid, each game pixel a solid 10x10 block, the 480x480 art area centred in the cell. Robot about 24 game pixels wide and 33 tall, horizontally centred, tread bottoms 39 game pixels below the top of the art area in every frame. Frame by frame (the treads never move; the capsule, cannon and antenna bob): 1 idle; 2 capsule, cannon and antenna 1 px higher; 3 as 1; 4 as 2; 5 as 1 with the charge flash, orange antenna tip, eye and muzzle; 6 as 2 with the charge flash. Background flat pure green #00FF00.
```

- **Output:** `assets/_raw/gen/3-neon_pellet.png` → cutter
  `--grid 3x2 --frames 6 --cell 48x48 --k 10 --key 00ff00 --palette assets/sprites/common/pills/pills_sheet.png --baseline 40`,
  then `place_row.py assets/sprites/common/pills/pills_sheet.png <strip> 29 48` (sheet 288×1440).
- **Acceptance:** 1.8, plus: alpha matches row 3; the body is indistinguishable from row 19; charge frames
  read as the cannon glowing.
- **Code change (not made):** `neonPellet: 29` in `PillSprite`, a `NeonPelletPill extends PelletPill` in
  `src/levels/z4/neon_pills.ts`, a new `NEON_ENEMY` key registered in `registerNeonPills()`, and the
  pellet pill's `EnemyKind` mapped to it in `NEON_KINDS` (`src/levels/z4/zone.ts:32-39`).
- **See it:** `?scene=level:z4_neon_rush_remix/act1&mute`.

---

### Row 4. Broccoli Head hair-fix pose (boss "exposed", Capital Mansion)

- **In game:** the weak-point window. He lands at his wall and combs his broccoli hair; the hair is the
  weak point. Pose `exposed` of boss 2, row `2 × 8 + 5 = 21` of `bosses_sheet.png`, which today is a
  byte copy of row 20 (recovery). Loops, 4 ticks a frame (a 24-tick, 0.4 s loop). The game flashes the
  weak point on top (`BossFx.weakPoint`), so the hair needs no painted glow.
- **Files to attach:** `assets/_raw/refs/broccoli_poses_x4.png` (rows 16–23; row 16 idle, row 20 the
  current recovery stand-in), `assets/_raw/refs/broccoli_moves_x4.png`, and the reference sheet below
  once approved.
- **Design (from the sheet):** a fictional cartoon teen, about 44×72 game pixels with his board. Big
  green broccoli-floret hair (`#76c478`, shade `#57a267`, light `#b1dc93`), skin `#edc8a8`, small dark
  eyes and a smug little mouth, lavender-violet zip jacket (`#bb81df`, `#8c56c5`, `#663b93`) over a white
  shirt (`#f9f3e5`), near-black trousers (`#202137`, `#302645`), white sneakers (`#f9f3e5`, shade
  `#b1bfd2`), a mint-teal board (`#88d7c6`, `#5eafa1`, `#477d7c`) with two small dark hover pods
  underneath (`#3e5263`, `#364058`). Outline `#302645`.

**Reference sheet prompt (T-pose, request first, do not cut):**

```text
Character reference sheet for an original boss from the attached sprite sheets, "Broccoli Head": a fictional cartoon teenager, not resembling any real person. Front view, T-pose: standing straight, arms held straight out to the sides at shoulder height, palms down, legs straight, feet slightly apart, facing the viewer, neutral smug expression with the mouth closed. Proportions and colours exactly as in the attached sprites: a huge round mop of green broccoli-floret hair made of bumpy floret clusters, wider than his shoulders (green #76c478, shade #57a267, light #b1dc93), skin #edc8a8, small dark eyes, lavender-violet zip jacket #bb81df with shade #8c56c5 and deep fold #663b93, open over a white shirt #f9f3e5, near-black slim trousers #202137 with #302645 folds, chunky white sneakers #f9f3e5 with #b1bfd2 shade. To his right, separate from him, his board in flat side view: a mint-teal deck #88d7c6 with #5eafa1 side and #477d7c underside, slightly upturned nose and tail, two small dark hover pods underneath #3e5263 with tiny pale #c5f0d5 lights. Outline #302645 on everything, light from the top-left.
Pixel art: draw him about 72 game pixels tall, each game pixel a solid 10x10 block, on a 1536x1024 canvas, centred left of middle; the board about 44x8 game pixels at the same block size. Background flat pure magenta #FF00FF.
```

**Strip prompt (exposed loop, 6 frames):**

```text
Boss pose strip for "Broccoli Head" from the attached sprite sheets and reference: the fictional cartoon teen with huge green broccoli-floret hair, lavender-violet jacket, white shirt, near-black trousers, white sneakers, riding a mint-teal hoverboard. Same design, size, palette and right-facing three-quarter side view as his idle row in the attached poses image. This is his vain hair-fix pause: his board has landed flat and level on the ground, he stands upright on it, and he combs his hair with a small plain grey comb (#b1bfd2 with #889cb0 teeth) held in his front hand, eyes half closed, pleased with himself. The hair is the weak point: keep the whole hair mass visible in every frame, never more than a quarter of it hidden by his arm or the comb. No glow on the hair. Board stays flat and still on the ground line; feet stay planted.
Frame by frame (a seamless loop, frame 6 flows into frame 1): 1 comb raised to the front top of the hair, free hand on his hip; 2 comb pulled back through the middle of the hair, the florets under it pressed down by 1 px; 3 comb at the back of the hair, two or three florets springing up behind it; 4 comb lifted clear above the hair, he glances up at it, free hand patting the side of the hair; 5 comb coming forward over the top, the florets settling back; 6 comb back at the front top, just before frame 1. Only the arms, comb, hair florets and a 1 px head tilt change between frames; legs, board and body stay identical.
Colours only: outline #302645, deepest dark #202137, hair #76c478 #57a267 #b1dc93, skin #edc8a8, jacket #bb81df #8c56c5 #663b93, shirt #f9f3e5, trousers #202137 #302645, sneakers #f9f3e5 #b1bfd2, board #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058, comb #b1bfd2 #889cb0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. He is about 44 game pixels wide and 72 tall including the board, horizontally centred, the lowest pixels of the board 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/4-broccoli-exposed.png` → cutter
  `--grid 3x2 --frames 6 --cell 96x96 --k 5 --palette "${BOSS_PAL[@]}" --baseline 89`,
  then `place_row.py assets/sprites/common/bosses/bosses_sheet.png <strip> 21 96` (replaces row 21 in place).
- **Acceptance:** 1.8, plus: body and board identical across frames (only arms, comb and hair move); he
  reads as the same character as rows 16–23 when the rows are played in sequence; the hair stays the
  biggest, clearest shape.
- **Code change:** none. The row is already indexed (`id * 8 + pose`).
- **See it:** `?scene=boss:broccoli_head&mute`, wait out his first three attacks.

---

### Boss specials: what applies to rows 5a–5l

- **In game:** each boss rotates three specials into its attacks. A special plays a **wind-up** row
  once, spread across the telegraph (base 0.8 s Rug Pull, 0.7 s Library Demon, 0.5 s Broccoli Head,
  0.45 s The Executive), then a **strike** row once in 26 ticks (none of the specials is in the
  "sustained" set), then the boss's recovery row. So wind-up frame 1 must follow on from the idle pose,
  and strike frame 6 must settle towards the recovery pose. The projectile (rows 6a–6h) is a separate
  sprite spawned by the game: show at most the moment of release, within about 10 game pixels of the
  body. Four specials are area effects drawn by code (Loom Columns, Ink Seals, Rail Burst, Closing Bell);
  they need poses but no projectile.
- **Cells:** 96×96, 6 frames per row, K = 5, lowest opaque row y = 88 in every frame (true of every
  shipped boss row, the floating carpet included; hops and lifts are added by code), body centred on
  x = 48. All four bosses face right; the game mirrors the Rug Pull, Broccoli Head and The Executive when they face left,
  but never the Library Demon.
- **Code change for all twelve (not made):** add each move to
  `assets/sprites/common/bosses/boss_moves.json` (entries listed per row), and make `drawBossFrame()` in
  `src/bosses/boss_sprites.ts` use the move's own entry when it has one instead of `special.source`
  (today `const source = special?.source ?? move`). Then drop or soften the tilt and stretch values of the
  keyframes in `src/bosses/boss_specials.ts:23-60`, because the new frames already carry that motion
  (the prompts bake in what those keyframes do, for example "taller and narrower, tilted back"); keep
  the `lift` value, which raises the whole sprite.
- **Place:** `place_row.py assets/sprites/common/bosses/boss_moves_sheet.png <strip> <row> 96`.
  Cutter for every strip: `--grid 3x2 --frames 6 --cell 96x96 --k 5 --palette "${BOSS_PAL[@]}" --baseline 89`.
- **Acceptance (each strip):** 1.8, plus: frame 1 of the wind-up matches the idle row's silhouette
  (apart from a prop the move swaps in); nothing thrown leaves more than about 10 px from the body; the
  boss is the same size as in the shipped rows; played wind-up then strike, it reads as one motion.

**Prompt pairs.** Each wind-up prompt carries the boss's full design and can be pasted alone. Each strike
prompt is for the same chat, sent with the accepted wind-up image attached.

---

### Row 5a. Tassel Fan (The Rug Pull)

- **In game:** drops three separated golden tassels across the arena. Borrows the `dust` rows today.
  Rug Pull is boss 0. `boss_moves.json`: `"tassel_fan": {"boss": 0, "windup": 36, "strike": 37}`.
- **Files to attach:** `assets/_raw/refs/rug_poses_x4.png`, `assets/_raw/refs/rug_moves_x4.png`; for
  the strike also the accepted wind-up image and `assets/_raw/refs/attacks_x4.png`.

**Wind-up (row 36):**

```text
Boss pose strip for "The Rug Pull" from the attached sprite sheets: an angry floating magic carpet, an original cartoon boss. A rectangular coral carpet (top #f3816b, shade #dc5860, underside and folds #a8404e) seen from the side and a little above, floating level, with two angry stitched aqua eyes on its top surface (#88d7c6, dark stitching #477d7c), a dotted cream stitch border (#ffe6ac), and a thick gold fringe of tassels along both short ends (#ffe6ac, #f5cc84, shade #c6a095, deepest #987382). Same design, size, palette and right-facing view as the idle row in the attached poses image (about 84 game pixels wide and 37 tall at rest).
Move: Tassel Fan, wind-up. The carpet rears up and fans its front fringe like a hand of cards before flinging three tassels. Frame by frame, played once: 1 exactly the idle pose, fringe hanging; 2 back edge dips, front edge starts to lift, eyes narrowing; 3 rears up taller and narrower, tilted back about 10 degrees, front fringe spreading upward; 4 fully reared, about 85 percent of its rest width and 125 percent of its rest height, front fringe fanned out wide, three thick gold tassels at the front corner swelling; 5 coils 1 px tighter, the three tassels glinting with #fff0d0 highlights; 6 hold at the peak, shivering by 1 px, ready to whip forward.
Colours only: outline #302645, deepest dark #202137, #f3816b #dc5860 #a8404e #713243, eyes #88d7c6 #477d7c, golds #ffe6ac #f5cc84 #c6a095 #987382, highlight #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. The carpet is horizontally centred; its lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 37):**

```text
Continue the attached wind-up of "The Rug Pull" (the angry coral magic carpet with stitched aqua eyes and gold fringe, same design, size, palette and right-facing view). Move: Tassel Fan, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 whips forward and down: the carpet snaps flat and wide, about 110 percent of its rest width and 70 percent of its rest height, front fringe flung forward; 2 flattest moment, three gold tassels snapping off the front fringe, each still within 8 game pixels of the hem; 3 rebounds up slightly, the three tassels are gone (they are separate sprites now), short bare cord stubs where they were; 4 settling, fringe swinging back; 5 nearly at rest, eyes still angry; 6 back to the idle shape, fringe tidy, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, #f3816b #dc5860 #a8404e #713243, eyes #88d7c6 #477d7c, golds #ffe6ac #f5cc84 #c6a095 #987382, highlight #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. The carpet is horizontally centred; its lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5b. Loom Columns (The Rug Pull)

- **In game:** raises two staggered dust plumes (area effect, drawn by code). Borrows `drop` today.
  `"loom_columns": {"boss": 0, "windup": 38, "strike": 39}`.
- **Files to attach:** `rug_poses_x4.png`, `rug_moves_x4.png` (+ the accepted wind-up for the strike).

**Wind-up (row 38):**

```text
Boss pose strip for "The Rug Pull" from the attached sprite sheets: an angry floating magic carpet, an original cartoon boss. A rectangular coral carpet (top #f3816b, shade #dc5860, underside and folds #a8404e) seen from the side and a little above, floating level, with two angry stitched aqua eyes on its top surface (#88d7c6, dark stitching #477d7c), a dotted cream stitch border (#ffe6ac), and a thick gold fringe of tassels along both short ends (#ffe6ac, #f5cc84, shade #c6a095, deepest #987382). Same design, size, palette and right-facing view as the idle row in the attached poses image (about 84 game pixels wide and 37 tall at rest).
Move: Loom Columns, wind-up. The carpet hops up, gathers itself, then spreads wide and low, about to slap the floor. Frame by frame, played once: 1 exactly the idle pose; 2 edges curling up, the middle bunching; 3 gathers in: narrower and taller (about 94 percent width, 125 percent height), centre bunched; 4 starts to spread, corners reaching outward; 5 spread wide and flat, about 117 percent width and 66 percent height, corners curled down; 6 hold, corners pressed down, two small tan dust puffs (#c6a095, #f5cc84) starting under the two corners, each within 6 game pixels of the hem.
Colours only: outline #302645, deepest dark #202137, #f3816b #dc5860 #a8404e #713243, eyes #88d7c6 #477d7c, golds #ffe6ac #f5cc84 #c6a095 #987382, highlight #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. The carpet is horizontally centred; its lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 39):**

```text
Continue the attached wind-up of "The Rug Pull" (the angry coral magic carpet with stitched aqua eyes and gold fringe, same design, size, palette and right-facing view). Move: Loom Columns, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 slap: pressed flat onto its rest line, widest and thinnest, both ends puffing tan dust (#c6a095, #f5cc84, #ffe6ac) within 8 game pixels of the corners; 2 dust puffs at their biggest, a ripple running along the carpet; 3 springs up: narrow and tall, about 87 percent width and 127 percent height, the middle bulging upward like a rising column; 4 tallest point, fringe hanging straight down, dust gone; 5 coming back down towards its rest shape; 6 back to the idle shape, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, #f3816b #dc5860 #a8404e #713243, eyes #88d7c6 #477d7c, golds #ffe6ac #f5cc84 #c6a095 #987382, highlight #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. The carpet is horizontally centred; its lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5c. Fray Boomerang (The Rug Pull)

- **In game:** sends a frayed roll along the floor that comes back overhead (projectile 6b). Borrows
  `sweep` today. `"fray_boomerang": {"boss": 0, "windup": 40, "strike": 41}`.
- **Files to attach:** `rug_poses_x4.png`, `rug_moves_x4.png` (the `sweep` wind-up, row 0, already
  shows a rolled back edge) (+ the accepted wind-up and `attacks_x4.png` for the strike).

**Wind-up (row 40):**

```text
Boss pose strip for "The Rug Pull" from the attached sprite sheets: an angry floating magic carpet, an original cartoon boss. A rectangular coral carpet (top #f3816b, shade #dc5860, underside and folds #a8404e) seen from the side and a little above, floating level, with two angry stitched aqua eyes on its top surface (#88d7c6, dark stitching #477d7c), a dotted cream stitch border (#ffe6ac), and a thick gold fringe of tassels along both short ends (#ffe6ac, #f5cc84, shade #c6a095, deepest #987382). Same design, size, palette and right-facing view as the idle row in the attached poses image (about 84 game pixels wide and 37 tall at rest).
Move: Fray Boomerang, wind-up. The carpet rolls its front part up into a tight frayed roll, cocked like a throwing arm. Frame by frame, played once: 1 exactly the idle pose; 2 the front edge (right) starts to curl back over itself, showing the spiral end of the roll; 3 the roll grows to about a third of the carpet, the carpet tilts its front up; 4 the roll is tight and lifted high, the carpet rearing, about 75 percent width and 140 percent height, loose gold threads fraying out of the roll's ends; 5 roll cocked back over the eyes like a fist, more threads fraying; 6 hold, quivering by 1 px.
Colours only: outline #302645, deepest dark #202137, #f3816b #dc5860 #a8404e #713243, eyes #88d7c6 #477d7c, golds #ffe6ac #f5cc84 #c6a095 #987382, highlight #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. The carpet is horizontally centred; its lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 41):**

```text
Continue the attached wind-up of "The Rug Pull" (the angry coral magic carpet with stitched aqua eyes and gold fringe, same design, size, palette and right-facing view). Move: Fray Boomerang, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 snaps forward, the roll unfurling towards the front edge; 2 a short frayed roll section tears free at the front edge and is just leaving, no more than 8 game pixels past the hem (the thrown roll is a separate sprite, matching the attached projectile style); 3 the carpet stretched flat and wide, about 113 percent width and 82 percent height, its front edge ragged with loose gold threads; 4 the ragged front fringe swinging; 5 settling; 6 back to the idle shape with a tidy fringe, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, #f3816b #dc5860 #a8404e #713243, eyes #88d7c6 #477d7c, golds #ffe6ac #f5cc84 #c6a095 #987382, highlight #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. The carpet is horizontally centred; its lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5d. Ink Seals (Library Demon)

- **In game:** opens two ink pools either side of the target (area effect, drawn by code). Borrows
  `ink_wave` today. Library Demon is boss 1 and is **never mirrored**.
  `"ink_seals": {"boss": 1, "windup": 42, "strike": 43}`.
- **Files to attach:** `assets/_raw/refs/demon_poses_x4.png`, `assets/_raw/refs/demon_moves_x4.png`
  (+ the accepted wind-up for the strike).

**Wind-up (row 42):**

```text
Boss pose strip for "Library Demon" from the attached sprite sheets: an original horned creature of lavender smoke and ink, crouched on top of an open book, not a religious figure and with no symbols anywhere. A wiry, hunched creature with long clawed arms, small back-swept horns and a pointed snout, lavender body #bb81df with shade #8c56c5, deep folds #663b93 and highlights #e1b8f4, small pale eyes; it rises from a large open book lying flat, red cover #dc5860 with #a8404e edges, cream pages #f9f3e5 with #edc8a8 shading, blank pages with no writing. Same design, size, palette and right-facing view as the idle row in the attached poses image (about 70 game pixels wide and 78 tall).
Move: Ink Seals, wind-up. It rears up and lifts both claws, dripping ink, before slamming them down. Frame by frame, played once: 1 exactly the idle crouch; 2 straightens, both claws starting to rise, small dark ink beads (#663b93, #302645) forming at the fingertips; 3 claws level with its horns, body a little wider and lower; 4 rears up taller (about 110 percent height), both claws high over its head, ink drips falling from them; 5 peak, mouth open, a small ink puddle forming on the book's pages; 6 hold, quivering by 1 px. The book stays exactly the same in every frame.
Colours only: outline #302645, deepest dark #202137, body #e1b8f4 #bb81df #8c56c5 #663b93 #483455, book #dc5860 #a8404e #f9f3e5 #edc8a8.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the bottom of the book is 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 43):**

```text
Continue the attached wind-up of "Library Demon" (the lavender horned smoke-and-ink creature crouched on an open red book, same design, size, palette and right-facing view; no symbols, no writing). Move: Ink Seals, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 both claws slam down onto the outer edges of the book's pages; 2 low flat ink splashes burst out on both sides of the book, dark violet #663b93 with #302645 edges and #8c56c5 shine, each within 10 game pixels of the book; 3 hunched low and wide, about 117 percent width and 83 percent height, claws pressing down; 4 splashes sinking back; 5 rising out of the hunch, claws lifting; 6 back to the idle crouch, ready for the recovery pose. The book stays the same in every frame.
Colours only: outline #302645, deepest dark #202137, body #e1b8f4 #bb81df #8c56c5 #663b93 #483455, book #dc5860 #a8404e #f9f3e5 #edc8a8.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the bottom of the book is 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5e. Bookends (Library Demon)

- **In game:** two books slide inward from both sides, leaving the middle open (projectile 6c). Borrows
  `pages` today. `"bookends": {"boss": 1, "windup": 44, "strike": 45}`.
- **Files to attach:** `demon_poses_x4.png`, `demon_moves_x4.png` (+ the accepted wind-up for the strike).

**Wind-up (row 44):**

```text
Boss pose strip for "Library Demon" from the attached sprite sheets: an original horned creature of lavender smoke and ink, crouched on top of an open book, not a religious figure and with no symbols anywhere. A wiry, hunched creature with long clawed arms, small back-swept horns and a pointed snout, lavender body #bb81df with shade #8c56c5, deep folds #663b93 and highlights #e1b8f4, small pale eyes; it rises from a large open book lying flat, red cover #dc5860 with #a8404e edges, cream pages #f9f3e5 with #edc8a8 shading, blank pages with no writing. Same design, size, palette and right-facing view as the idle row in the attached poses image (about 70 game pixels wide and 78 tall).
Move: Bookends, wind-up. It throws both arms wide open, palms facing inward, as if about to clap two walls together. Frame by frame, played once: 1 exactly the idle crouch; 2 arms start to open; 3 arms wide to both sides, claws open and facing inward, the book's pages lifting a little; 4 stretches taller (about 113 percent height), chest out; 5 widest stretch, claws spread; 6 hold, quivering by 1 px. Keep the claws inside the cell.
Colours only: outline #302645, deepest dark #202137, body #e1b8f4 #bb81df #8c56c5 #663b93 #483455, book #dc5860 #a8404e #f9f3e5 #edc8a8.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the bottom of the book is 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 45):**

```text
Continue the attached wind-up of "Library Demon" (the lavender horned smoke-and-ink creature crouched on an open red book, same design, size, palette and right-facing view; no symbols, no writing). Move: Bookends, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 both arms swing inward; 2 clap: the claws meet in front of its chest, the book's blank pages puffing up; 3 holds the clap, squashed lower and wider (about 118 percent width, 79 percent height); 4 pages settling; 5 arms lowering; 6 back to the idle crouch, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, body #e1b8f4 #bb81df #8c56c5 #663b93 #483455, book #dc5860 #a8404e #f9f3e5 #edc8a8.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the bottom of the book is 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5f. Quill Fall (Library Demon)

- **In game:** three quills dive down diagonal paths (projectile 6d). Borrows `ink_rain` today.
  `"quill_fall": {"boss": 1, "windup": 46, "strike": 47}`.
- **Files to attach:** `demon_poses_x4.png`, `demon_moves_x4.png` (the `ink_rain` wind-up, row 6,
  already raises one claw) (+ the accepted wind-up and `attacks_x4.png` for the strike).

**Wind-up (row 46):**

```text
Boss pose strip for "Library Demon" from the attached sprite sheets: an original horned creature of lavender smoke and ink, crouched on top of an open book, not a religious figure and with no symbols anywhere. A wiry, hunched creature with long clawed arms, small back-swept horns and a pointed snout, lavender body #bb81df with shade #8c56c5, deep folds #663b93 and highlights #e1b8f4, small pale eyes; it rises from a large open book lying flat, red cover #dc5860 with #a8404e edges, cream pages #f9f3e5 with #edc8a8 shading, blank pages with no writing. Same design, size, palette and right-facing view as the idle row in the attached poses image (about 70 game pixels wide and 78 tall).
Move: Quill Fall, wind-up. It raises one claw high and three quill pens form above it. Frame by frame, played once: 1 exactly the idle crouch; 2 the front claw rises; 3 claw high above the horns, three small cream quill pens (#fff0d0, #edc8a8, dark ink nibs #302645) fading in as outlines in a fan just above the claw; 4 the three quills fully formed, tips pointing down, leaning back a little and taller (about 114 percent height); 5 stretching a little taller, quills glinting; 6 hold, quivering by 1 px. Quills stay inside the cell, above the claw.
Colours only: outline #302645, deepest dark #202137, body #e1b8f4 #bb81df #8c56c5 #663b93 #483455, book #dc5860 #a8404e #f9f3e5 #edc8a8, quills #fff0d0 #edc8a8 #c6a095.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the bottom of the book is 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 47):**

```text
Continue the attached wind-up of "Library Demon" (the lavender horned smoke-and-ink creature crouched on an open red book, same design, size, palette and right-facing view; no symbols, no writing). Move: Quill Fall, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 the raised claw flings forward and down, the three quills gone from above it (they are separate sprites now); 2 follow-through, claw low in front of the book; 3 body squashed lower and wider (about 106 percent width, 84 percent height); 4 holding low; 5 rising; 6 back to the idle crouch, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, body #e1b8f4 #bb81df #8c56c5 #663b93 #483455, book #dc5860 #a8404e #f9f3e5 #edc8a8.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the bottom of the book is 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5g. Rail Burst (Broccoli Head)

- **In game:** sends two low cyan pulses inward along the floor (area effect, drawn by code). Borrows
  `zip_low` today. Broccoli Head is boss 2. `"rail_burst": {"boss": 2, "windup": 48, "strike": 49}`.
- **Files to attach:** `broccoli_poses_x4.png`, `broccoli_moves_x4.png`, the approved Broccoli Head
  reference sheet (row 4) (+ the accepted wind-up for the strike).

**Wind-up (row 48):**

```text
Boss pose strip for "Broccoli Head" from the attached sprite sheets and reference: a fictional cartoon teenager, not resembling any real person, with a huge mop of green broccoli-floret hair (#76c478, #57a267, #b1dc93), skin #edc8a8, small dark eyes, lavender-violet zip jacket (#bb81df, #8c56c5, #663b93) over a white shirt #f9f3e5, near-black trousers (#202137, #302645), white sneakers (#f9f3e5, #b1bfd2), riding a mint-teal hoverboard (#88d7c6, #5eafa1, #477d7c) with two small dark hover pods underneath (#3e5263, #364058). Same design, size, palette and right-facing three-quarter side view as his idle row in the attached poses image (about 44 game pixels wide and 72 tall with the board).
Move: Rail Burst, wind-up. He crouches low on the board and charges its nose with cyan sparks. Frame by frame, played once: 1 exactly the idle pose; 2 knees bend, arms swing back; 3 crouches lower, about 88 percent height, the board's tail lifting so the nose dips; 4 deepest crouch, nose almost touching the ground line, tail high; 5 small cyan sparks (#88d7c6, #c5f0d5) crackling at the board's nose, within 6 game pixels; 6 hold, sparks brighter, quivering by 1 px.
Colours only: outline #302645, deepest dark #202137, hair #76c478 #57a267 #b1dc93, skin #edc8a8, jacket #bb81df #8c56c5 #663b93, shirt #f9f3e5, trousers #202137 #302645, sneakers #f9f3e5 #b1bfd2, board #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058, sparks #c5f0d5 #88d7c6.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 49):**

```text
Continue the attached wind-up of "Broccoli Head" (the fictional cartoon teen with broccoli-floret hair, lavender-violet jacket and mint-teal hoverboard, same design, size, palette and right-facing view). Move: Rail Burst, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 he stomps, the board slams flat on the ground line; 2 two short cyan pulse sparks (#c5f0d5, #88d7c6) shoot out along the ground from both ends of the board, each within 10 game pixels of it; 3 rebounds upright and tall, about 113 percent height, arms flung up; 4 board level, sparks fading to a few pixels; 5 settling; 6 back to his idle stance, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, hair #76c478 #57a267 #b1dc93, skin #edc8a8, jacket #bb81df #8c56c5 #663b93, shirt #f9f3e5, trousers #202137 #302645, sneakers #f9f3e5 #b1bfd2, board #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058, sparks #c5f0d5 #88d7c6.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5h. Wheelie (Broccoli Head)

- **In game:** two spinning lime wheels arc across the air (projectile 6e). Borrows `zip_high` today.
  `"wheelie": {"boss": 2, "windup": 50, "strike": 51}`.
- **Files to attach:** `broccoli_poses_x4.png`, `broccoli_moves_x4.png`, the Broccoli Head reference
  sheet (+ the accepted wind-up and `attacks_x4.png` for the strike).

**Wind-up (row 50):**

```text
Boss pose strip for "Broccoli Head" from the attached sprite sheets and reference: a fictional cartoon teenager, not resembling any real person, with a huge mop of green broccoli-floret hair (#76c478, #57a267, #b1dc93), skin #edc8a8, small dark eyes, lavender-violet zip jacket (#bb81df, #8c56c5, #663b93) over a white shirt #f9f3e5, near-black trousers (#202137, #302645), white sneakers (#f9f3e5, #b1bfd2), riding a mint-teal hoverboard (#88d7c6, #5eafa1, #477d7c) with two small dark hover pods underneath (#3e5263, #364058). Same design, size, palette and right-facing three-quarter side view as his idle row in the attached poses image (about 44 game pixels wide and 72 tall with the board).
Move: Wheelie, wind-up. He pops the board into a wheelie and two spare lime wheels spin up under its nose. Frame by frame, played once: 1 exactly the idle pose; 2 shifts his weight back; 3 the board's nose pitches up, he leans back; 4 full wheelie, nose up about 30 degrees, the board's tail on the ground line, one arm out for balance, about 91 percent width and 113 percent height; 5 two small lime wheels (#b1dc93, shade #76c478, hub #f9f3e5) spinning under the raised nose, short curved spin marks around them; 6 hold, quivering by 1 px.
Colours only: outline #302645, deepest dark #202137, hair #76c478 #57a267 #b1dc93, skin #edc8a8, jacket #bb81df #8c56c5 #663b93, shirt #f9f3e5, trousers #202137 #302645, sneakers #f9f3e5 #b1bfd2, board #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058, wheels #c5f0d5 #b1dc93 #76c478 #57a267.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 51):**

```text
Continue the attached wind-up of "Broccoli Head" (the fictional cartoon teen with broccoli-floret hair, lavender-violet jacket and mint-teal hoverboard, same design, size, palette and right-facing view). Move: Wheelie, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 he kicks the nose down; 2 the two lime wheels fling off forward and up, just leaving, within 10 game pixels of the board (they are separate sprites now); 3 the board lands level, he crouches on it; 4 knees springing straight again; 5 settling; 6 back to his idle stance, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, hair #76c478 #57a267 #b1dc93, skin #edc8a8, jacket #bb81df #8c56c5 #663b93, shirt #f9f3e5, trousers #202137 #302645, sneakers #f9f3e5 #b1bfd2, board #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058, wheels #c5f0d5 #b1dc93 #76c478 #57a267.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the lowest pixels are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5i. Board Drop (Broccoli Head)

- **In game:** aims a hoverboard at the floor, then sends it back up (projectile 6f). Borrows `cans`
  today. `"board_drop": {"boss": 2, "windup": 52, "strike": 53}`.
- **Files to attach:** `broccoli_poses_x4.png`, `broccoli_moves_x4.png` (the `cans` wind-up, row 18,
  shows an arm raised overhead), the Broccoli Head reference sheet (+ the accepted wind-up and
  `attacks_x4.png` for the strike).

**Wind-up (row 52):**

```text
Boss pose strip for "Broccoli Head" from the attached sprite sheets and reference: a fictional cartoon teenager, not resembling any real person, with a huge mop of green broccoli-floret hair (#76c478, #57a267, #b1dc93), skin #edc8a8, small dark eyes, lavender-violet zip jacket (#bb81df, #8c56c5, #663b93) over a white shirt #f9f3e5, near-black trousers (#202137, #302645), white sneakers (#f9f3e5, #b1bfd2), riding a mint-teal hoverboard (#88d7c6, #5eafa1, #477d7c) with two small dark hover pods underneath (#3e5263, #364058). Same design, size, palette and right-facing three-quarter side view as his idle row in the attached poses image (about 44 game pixels wide and 72 tall with the board).
Move: Board Drop, wind-up. He hops off his board and hoists it overhead to throw it. Frame by frame, played once: 1 exactly the idle pose on the board; 2 steps off backward onto the ground line, kicking the board's tail so it flips up towards his hands; 3 standing on the ground line in his sneakers, catching the board in both hands at chest height; 4 hoists it overhead, deck facing forward, pods up; 5 leans back, about 114 percent height, the board highest; 6 hold, quivering by 1 px. The board must stay inside the cell.
Colours only: outline #302645, deepest dark #202137, hair #76c478 #57a267 #b1dc93, skin #edc8a8, jacket #bb81df #8c56c5 #663b93, shirt #f9f3e5, trousers #202137 #302645, sneakers #f9f3e5 #b1bfd2, board #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058 #c5f0d5.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the lowest pixels (board or sneakers) are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 53):**

```text
Continue the attached wind-up of "Broccoli Head" (the fictional cartoon teen with broccoli-floret hair, lavender-violet jacket and mint-teal hoverboard, same design, size, palette and right-facing view). Move: Board Drop, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 he hurls the board forward and down; 2 the board is leaving his hands, only its tail still within 10 game pixels of his fingers (the thrown board is a separate sprite now); 3 empty-handed follow-through, bent forward, about 110 percent width and 84 percent height; 4 straightening up, standing on the ground line in his sneakers; 5 standing, smirking, hands free; 6 standing with his arms half raised, ready to catch the board as he returns to the recovery pose.
Colours only: outline #302645, deepest dark #202137, hair #76c478 #57a267 #b1dc93, skin #edc8a8, jacket #bb81df #8c56c5 #663b93, shirt #f9f3e5, trousers #202137 #302645, sneakers #f9f3e5 #b1bfd2, board #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058 #c5f0d5.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the lowest pixels (board or sneakers) are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5j. Closing Bell (The Executive)

- **In game:** hits two marked columns one after the other (area effect, drawn by code). Borrows `crash`
  today. The Executive is boss 3. `"closing_bell": {"boss": 3, "windup": 54, "strike": 55}`. The bell
  is a prop chosen for this move (no doc names one); the code only shows two amber columns.
- **Files to attach:** `assets/_raw/refs/executive_poses_x4.png`, `assets/_raw/refs/executive_moves_x4.png`,
  and the reference sheet below once approved (+ the accepted wind-up for the strike).
- **Design (from the sheet):** a tall, generic cartoon businessman, about 48×84 game pixels. Black hair
  slicked up into a tall quiff (`#202137`), dark sunglasses (`#202137`, glint `#b1bfd2`), pale skin
  (`#fff0d0`, `#edc8a8`), grey-blue suit (`#657991`, light `#7986a0`, shade `#485b73`), white shirt
  (`#f9f3e5`), dark red tie (`#a8404e`, highlight `#dc5860`), black shoes, a black briefcase (`#202137`,
  `#302645`, highlight `#565674`). Outline `#302645`. He must not resemble any real person.

**Reference sheet prompt (T-pose, request first, do not cut):**

```text
Character reference sheet for an original boss from the attached sprite sheets, "The Executive": a generic tall cartoon businessman, not resembling any real person. Front view, T-pose: standing straight, arms held straight out to the sides at shoulder height, palms down, legs straight, feet slightly apart, facing the viewer, mouth closed, a smug flat expression. Proportions and colours exactly as in the attached sprites: black hair slicked up into a tall quiff #202137, dark rectangular sunglasses #202137 with a small #b1bfd2 glint, pale skin #fff0d0 with #edc8a8 shade, a sharp grey-blue suit #657991 with light #7986a0 and shade #485b73, white shirt #f9f3e5, a narrow dark red tie #a8404e with #dc5860 highlight, black shoes #202137. Beside his right foot, separate from him, his plain black briefcase #202137 with #302645 edges, a #565674 highlight and a small handle, no logo. Outline #302645 on everything, light from the top-left.
Pixel art: draw him about 84 game pixels tall, each game pixel a solid 10x10 block, on a 1536x1024 canvas, centred. Background flat pure magenta #FF00FF.
```

**Wind-up (row 54):**

```text
Boss pose strip for "The Executive" from the attached sprite sheets and reference: a generic tall cartoon businessman, not resembling any real person: black hair slicked up into a tall quiff #202137, dark sunglasses #202137 with a #b1bfd2 glint, pale skin #fff0d0 #edc8a8, grey-blue suit #657991 #7986a0 #485b73, white shirt #f9f3e5, dark red tie #a8404e #dc5860, black shoes. Same design, size, palette and right-facing three-quarter side view as his idle row in the attached poses image (about 48 game pixels wide and 84 tall). In this move he has no briefcase; instead he holds a small plain brass hand bell (bell #f5cc84 with #c6a095 shade and #987382 rim, short dark handle #302645), no engraving.
Move: Closing Bell, wind-up. He raises the bell high before ringing it down twice. Frame by frame, played once: 1 his idle stance, empty front hand, the bell held low in his back hand; 2 the bell moves to his front hand at his side; 3 raises it to shoulder height; 4 bell high overhead, arm straight up, body tall; 5 leans back slightly, the bell glinting #fff0d0; 6 hold, quivering by 1 px.
Colours only: outline #302645, deepest dark #202137, hair and glasses #202137, glint #b1bfd2, skin #fff0d0 #edc8a8, suit #657991 #7986a0 #485b73, shirt #f9f3e5, tie #a8404e #dc5860, bell #f5cc84 #c6a095 #987382 #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the soles of his shoes are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 55):**

```text
Continue the attached wind-up of "The Executive" (the generic tall cartoon businessman with a quiff, sunglasses, grey-blue suit and dark red tie, holding a small plain brass hand bell; same design, size, palette and right-facing view). Move: Closing Bell, strike, played once in under half a second; frame 1 follows wind-up frame 6. Two rings: the first column hits now, the second about two thirds of the way through.
Frame by frame: 1 swings the bell down hard in front of him; 2 follow-through low, two tiny curved ring lines (#ffe6ac, 3 game pixels long) beside the bell; 3 lifts the bell back to head height; 4 swings it down a second time; 5 ring lines again; 6 lowers the bell to his side, smug, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, hair and glasses #202137, glint #b1bfd2, skin #fff0d0 #edc8a8, suit #657991 #7986a0 #485b73, shirt #f9f3e5, tie #a8404e #dc5860, bell #f5cc84 #c6a095 #987382 #fff0d0, ring lines #ffe6ac.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the soles of his shoes are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5k. Red Tape (The Executive)

- **In game:** two ribbons fly across the air at different heights (projectile 6g). Borrows `storm`
  today. `"red_tape": {"boss": 3, "windup": 56, "strike": 57}`.
- **Files to attach:** `executive_poses_x4.png`, `executive_moves_x4.png`, the Executive reference sheet
  (+ the accepted wind-up and `attacks_x4.png` for the strike).

**Wind-up (row 56):**

```text
Boss pose strip for "The Executive" from the attached sprite sheets and reference: a generic tall cartoon businessman, not resembling any real person: black hair slicked up into a tall quiff #202137, dark sunglasses #202137 with a #b1bfd2 glint, pale skin #fff0d0 #edc8a8, grey-blue suit #657991 #7986a0 #485b73, white shirt #f9f3e5, dark red tie #a8404e #dc5860, black shoes. Same design, size, palette and right-facing three-quarter side view as his idle row in the attached poses image (about 48 game pixels wide and 84 tall). In this move he has no briefcase; he handles a roll of plain red tape (#dc5860 face, #f3816b shine, #a8404e underside), with no writing or pattern on it.
Move: Red Tape, wind-up. He pulls tape off a roll and stretches it taut between his hands. Frame by frame, played once: 1 his idle stance, the tape roll in his front hand; 2 pulls a strip off the roll with the other hand; 3 stretches a length of tape between both hands at chest height; 4 tape held high and taut, arms apart, leaning back (about 107 percent height); 5 a second loop of tape snapping taut beside the first; 6 hold, quivering by 1 px. Tape stays inside the cell.
Colours only: outline #302645, deepest dark #202137, hair and glasses #202137, glint #b1bfd2, skin #fff0d0 #edc8a8, suit #657991 #7986a0 #485b73, shirt #f9f3e5, tie #a8404e #dc5860, tape #f3816b #dc5860 #a8404e.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the soles of his shoes are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 57):**

```text
Continue the attached wind-up of "The Executive" (the generic tall cartoon businessman with a quiff, sunglasses, grey-blue suit and dark red tie, handling plain red tape; same design, size, palette and right-facing view). Move: Red Tape, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 flings both arms forward and outward; 2 two wavy ribbons of tape whipping away from his hands, just leaving, within 12 game pixels of them (they are separate sprites now); 3 arms extended wide in follow-through, about 111 percent width; 4 arms dropping; 5 straightens his tie with one hand; 6 back near his idle stance, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, hair and glasses #202137, glint #b1bfd2, skin #fff0d0 #edc8a8, suit #657991 #7986a0 #485b73, shirt #f9f3e5, tie #a8404e #dc5860, tape #f3816b #dc5860 #a8404e.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the soles of his shoes are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Row 5l. Stamp (The Executive)

- **In game:** drops a narrow rubber stamp that briefly stays on the floor (projectile 6h). Borrows
  `briefcase` today. `"stamp": {"boss": 3, "windup": 58, "strike": 59}`.
- **Files to attach:** `executive_poses_x4.png`, `executive_moves_x4.png` (the `briefcase` wind-up,
  row 24, raises the case overhead), the Executive reference sheet (+ the accepted wind-up and
  `attacks_x4.png` for the strike).

**Wind-up (row 58):**

```text
Boss pose strip for "The Executive" from the attached sprite sheets and reference: a generic tall cartoon businessman, not resembling any real person: black hair slicked up into a tall quiff #202137, dark sunglasses #202137 with a #b1bfd2 glint, pale skin #fff0d0 #edc8a8, grey-blue suit #657991 #7986a0 #485b73, white shirt #f9f3e5, dark red tie #a8404e #dc5860, black shoes. Same design, size, palette and right-facing three-quarter side view as his idle row in the attached poses image (about 48 game pixels wide and 84 tall). In this move he has no briefcase; he wields an oversized office rubber stamp: a round coral knob handle (#f3816b, shine #fff0d0), a narrow neck, and a wide rectangular coral base (#dc5860, shade #a8404e) with a dark rubber pad (#713243) underneath, blank, with no letters or marks.
Move: Stamp, wind-up. He hoists the giant stamp overhead with both hands. Frame by frame, played once: 1 his idle stance, the stamp held low at his side; 2 swings it up in front; 3 both hands on the handle at head height; 4 overhead, pad facing down, body tall (about 118 percent height); 5 up on his toes, leaning back; 6 hold, quivering by 1 px. The stamp stays inside the cell.
Colours only: outline #302645, deepest dark #202137, hair and glasses #202137, glint #b1bfd2, skin #fff0d0 #edc8a8, suit #657991 #7986a0 #485b73, shirt #f9f3e5, tie #a8404e #dc5860, stamp #f3816b #dc5860 #a8404e #713243 #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the soles of his shoes are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

**Strike (row 59):**

```text
Continue the attached wind-up of "The Executive" (the generic tall cartoon businessman with a quiff, sunglasses, grey-blue suit and dark red tie, wielding an oversized blank coral rubber stamp; same design, size, palette and right-facing view). Move: Stamp, strike, played once in under half a second; frame 1 follows wind-up frame 6.
Frame by frame: 1 slams the stamp down in front of him onto the ground line; 2 impact, small tan dust puffs (#c6a095, #f5cc84) at both edges of the pad, within 6 game pixels; 3 leaning on the stamp, squashed lower and wider (about 112 percent width, 82 percent height); 4 still pressing, smug; 5 lifts the stamp; 6 stamp tucked under his arm, near his idle stance, ready for the recovery pose.
Colours only: outline #302645, deepest dark #202137, hair and glasses #202137, glint #b1bfd2, skin #fff0d0 #edc8a8, suit #657991 #7986a0 #485b73, shirt #f9f3e5, tie #a8404e #dc5860, stamp #f3816b #dc5860 #a8404e #713243 #fff0d0, dust #c6a095 #f5cc84.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 96x96 game-pixel grid, each game pixel a solid 5x5 block, the 480x480 art area centred in the cell. Horizontally centred; the soles of his shoes are 88 game pixels below the top of the art area in every frame. Background flat pure magenta #FF00FF.
```

---

### Boss projectiles: what applies to rows 6a–6h

- **In game:** each special's hazard is named by its special id. When `attackArt` in
  `src/bosses/boss_sprites.ts` has that name, `drawBossAttack()` draws a crop `[row, x, y, w, h]` from
  `assets/sprites/common/bosses/attacks_sheet.png` (32×32 cells, 6 columns), advancing one column every
  3 ticks (an 18-tick loop), stretched to the hitbox + 2 px, centred on the hazard, mirrored when it
  moves left. Today none of the ids is listed, so `drawSpecialHazard()` draws polygons.
- **So:** draw each object at the size listed (hitbox + 2), centred in its cell, facing right (moving
  right), with the same footprint in all 6 frames: the crop is one rectangle for all frames, so the
  object must not grow or shift between frames.
- **Code change (not made):** one `attackArt` line per projectile, with the union bounding box of the
  six cut frames, for example `tassel_fan: [10, 8, 7, 15, 17]`. Optional: make the wind-up cue
  (`drawSpecialCue`, `boss_specials.ts:344-353`) draw the same crop at 14×10.
- **Cutter for every projectile:** `--grid 3x2 --frames 6 --cell 32x32 --k 15 --palette "${BOSS_PAL[@]}"`
  (no `--baseline`; the object is centred). Then
  `place_row.py assets/sprites/common/bosses/attacks_sheet.png <strip> <row> 32`.
- **Acceptance (each):** 1.8, plus: the 6 frames loop seamlessly; the object reads at its in-game size
  (view the strip at 100 %); it matches the boss that throws it (same colours as in the boss's strike row).

---

### Row 6a. Tassel (Tassel Fan projectile)

- **In game:** three gold tassels fall from above; hitbox 13×15, drawn 15×17. Row 10.
- **Files to attach:** `assets/_raw/refs/attacks_x4.png`, `assets/_raw/refs/rug_poses_x4.png`.

```text
Projectile sprite strip for a boss attack in the attached game: a single golden carpet tassel falling, the same gold as the fringe of the attached carpet boss. A rounded gold knot cap at the top (#f5cc84, highlight #ffe6ac, shade #c6a095), a short wrapped band below it (#987382), and a fan of thick gold cord strands hanging down (#f5cc84 and #c6a095, deepest #987382). Outline #302645. The tassel is 15 game pixels wide and 17 tall, upright, centred in its cell, the same size and footprint in every frame.
Frame by frame (a seamless falling-flutter loop): 1 strands hanging straight; 2 strand tips swing 1 px right; 3 strand tips 2 px right, cap tilted slightly; 4 back to centre; 5 strand tips 2 px left; 6 1 px left. A #fff0d0 glint on the cap moves 1 px each frame.
Colours only: outline #302645, #ffe6ac #f5cc84 #c6a095 #987382 #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32x32 game-pixel grid, each game pixel a solid 15x15 block, the 480x480 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6a-tassel.png` → strip → `attacks_sheet.png` row 10. Code:
  `tassel_fan: [10, x, y, w, h]`.

---

### Row 6b. Frayed roll (Fray Boomerang projectile)

- **In game:** a frayed roll rolls along the floor and comes back overhead; hitbox 22×20, drawn 24×22.
  Row 11.
- **Files to attach:** `attacks_x4.png`, `rug_moves_x4.png` (the rolled back edge in the `sweep` rows).

```text
Projectile sprite strip for a boss attack in the attached game: a rolled-up section of the coral carpet boss, seen end-on so the round spiral of the roll faces the viewer. Spiral layers of coral carpet (#f3816b top layer, #dc5860 inner layers, #a8404e gaps, #713243 deepest), loose frayed gold threads (#ffe6ac, #f5cc84) poking out around the rim. Outline #302645. The roll is 24 game pixels wide and 22 tall, nearly round, centred in its cell, the same size and footprint in every frame.
Frame by frame (a seamless spin loop, rolling to the right, so it turns clockwise): each frame the spiral and the frayed threads turn 60 degrees clockwise around the centre; frame 6 leads back into frame 1.
Colours only: outline #302645, #f3816b #dc5860 #a8404e #713243, threads #ffe6ac #f5cc84 #c6a095.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32x32 game-pixel grid, each game pixel a solid 15x15 block, the 480x480 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6b-frayed_roll.png` → `attacks_sheet.png` row 11. Code:
  `fray_boomerang: [11, x, y, w, h]`.

---

### Row 6c. Sliding book (Bookends projectile)

- **In game:** two books slide in from both walls; hitbox 19×50, drawn 21×52. That is taller than a
  32×32 cell, so this one uses a **double-height cell, 32×64**: rows 12 and 13 together. The crop
  `[12, x, y, 21, 52]` reaches down into row 13; `drawBossAttack()` accepts that because the crop is a
  plain rectangle and each frame steps 32 px to the right. No other code change than the `attackArt`
  line. (Alternative if you prefer 32×32: draw it about 12×31 and let the game stretch it.)
- **Files to attach:** `attacks_x4.png`, `demon_poses_x4.png`.

```text
Projectile sprite strip for a boss attack in the attached game: one tall closed book standing upright on its bottom edge, from the library boss's world. Front cover facing the viewer: tan-brown leather (#c6a095, shade #987382, deepest #713243), a plain darker border around the cover and two plain raised bands across the spine edge, the cream page block (#f9f3e5, shade #edc8a8) visible along the right edge and the top, with faint horizontal page lines. Absolutely blank: no title, no letters, no symbols, no emblem. Outline #302645. The book is 21 game pixels wide and 52 tall, centred in its cell, the same size and footprint in every frame.
Frame by frame (a seamless sliding loop): 1 upright; 2 a pale glint (#fff0d0) at the top of the cover; 3 the glint one third down; 4 the glint two thirds down; 5 the glint at the bottom, the book leaning 1 px forward (right); 6 upright again, no glint.
Colours only: outline #302645, #c6a095 #987382 #713243, pages #f9f3e5 #edc8a8, glint #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32 wide by 64 tall game-pixel grid, each game pixel a solid 7x7 block, the 224x448 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6c-book.png` → cutter with `--cell 32x64 --k 7` (rest as above) →
  `place_row.py assets/sprites/common/bosses/attacks_sheet.png <strip> 6 64` (row 6 in 64 px units is
  y = 384, which is 32 px rows 12–13). Code: `bookends: [12, x, y, 21, 52]`.

---

### Row 6d. Diving quill (Quill Fall projectile)

- **In game:** three quills dive down diagonal paths, tip first; hitbox 12×18, drawn 14×20. Row 14.
- **Files to attach:** `attacks_x4.png`, `demon_moves_x4.png` (the `ink_rain` rows).

```text
Projectile sprite strip for a boss attack in the attached game: a cream feather quill pen diving tip first. The quill is angled about 25 degrees from vertical, the dark ink nib at the bottom pointing down and slightly to the right (the direction of travel), the feather vane at the top. Feather #fff0d0 with #edc8a8 shade and #c6a095 barb lines, a thin #c6a095 shaft, nib #302645 with a tiny violet ink drop #663b93. Outline #302645. The quill is 14 game pixels wide and 20 tall, centred in its cell, the same size and footprint in every frame.
Frame by frame (a seamless loop): the feather's barbs flutter in the rushing air: 1 barbs flat; 2 the upper barbs flick 1 px left; 3 barbs flat, the ink drop glints #e1b8f4; 4 the lower barbs flick 1 px left; 5 barbs flat; 6 the upper barbs flick 1 px right.
Colours only: outline #302645, #fff0d0 #edc8a8 #c6a095, ink #663b93 #e1b8f4.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32x32 game-pixel grid, each game pixel a solid 15x15 block, the 480x480 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6d-quill.png` → `attacks_sheet.png` row 14. Code:
  `quill_fall: [14, x, y, w, h]`.

---

### Row 6e. Spinning wheel (Wheelie projectile)

- **In game:** two wheels arc across the air; hitboxes 27×13 and 24×12 (flat ovals), drawn 29×15 and
  26×14 from the same crop. Row 15.
- **Files to attach:** `attacks_x4.png`, `broccoli_moves_x4.png`.

```text
Projectile sprite strip for a boss attack in the attached game: a spinning lime-green board wheel, tilted so it reads as a flat oval. Lime tyre #b1dc93 with #76c478 shade and #57a267 deepest, a pale highlight #c5f0d5 on the upper-left rim, a white hub #f9f3e5, four thin cream spokes #fff0d0, a dark axle dot #302645. Outline #302645. The wheel is 29 game pixels wide and 15 tall, centred in its cell, the same size and footprint in every frame.
Frame by frame (a seamless spin loop): the four spokes turn 15 degrees clockwise each frame, so frame 6 plus one step equals frame 1; the rim highlight stays fixed at the upper left.
Colours only: outline #302645, #c5f0d5 #b1dc93 #76c478 #57a267, hub #f9f3e5, spokes #fff0d0.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32x32 game-pixel grid, each game pixel a solid 15x15 block, the 480x480 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6e-wheel.png` → `attacks_sheet.png` row 15. Code:
  `wheelie: [15, x, y, w, h]`.

---

### Row 6f. Hoverboard (Board Drop projectile)

- **In game:** the board falls, then returns upward; hitbox 32×16, drawn 34×18. A 32-wide cell holds at
  most 32 px, so draw it 32×17 and let the game stretch it slightly. Row 16.
- **Files to attach:** `attacks_x4.png`, `broccoli_poses_x4.png`, the Broccoli Head reference sheet.

```text
Projectile sprite strip for a boss attack in the attached game: Broccoli Head's hoverboard on its own, flat side view, nose to the right. A mint-teal deck #88d7c6 with a #5eafa1 side band and #477d7c underside, slightly upturned nose and tail, a #c5f0d5 highlight along the top edge, two small dark hover pods underneath (#3e5263, #364058) each with a tiny pale light #c5f0d5. Outline #302645. The board is 32 game pixels wide and 17 tall including the pods, centred in its cell, the same size and footprint in every frame.
Frame by frame (a seamless loop): the pod lights pulse: 1 both lights bright; 2 front light dim (#88d7c6); 3 both dim; 4 rear light bright; 5 both bright with a 1 px pale puff under each pod; 6 both bright, no puff.
Colours only: outline #302645, deck #c5f0d5 #88d7c6 #5eafa1 #477d7c, pods #3e5263 #364058.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32x32 game-pixel grid, each game pixel a solid 15x15 block, the 480x480 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6f-board.png` → `attacks_sheet.png` row 16. Code:
  `board_drop: [16, x, y, w, h]`.

---

### Row 6g. Red tape ribbon (Red Tape projectile)

- **In game:** two ribbons fly horizontally; hitboxes 38×10 and 32×10, drawn 40×12 and 34×12. Wider
  than a 32 px cell, so draw it 32×10 and let the game stretch it (1.25× for the long one). Row 17.
- **Files to attach:** `attacks_x4.png`, `executive_moves_x4.png`.

```text
Projectile sprite strip for a boss attack in the attached game: a flying strip of plain red tape, side view, flying to the right. A long wavy ribbon, face #dc5860, highlight #f3816b along the upper edge, underside #a8404e where it twists, blank with no writing, pattern or stripes. Outline #302645. The ribbon is 32 game pixels long and 10 tall, centred in its cell, the same size and footprint in every frame.
Frame by frame (a seamless ripple loop): one gentle wave runs along the ribbon from the front (right) to the back (left), moving one sixth of a wavelength each frame; the two ends stay at the same height.
Colours only: outline #302645, #f3816b #dc5860 #a8404e.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32x32 game-pixel grid, each game pixel a solid 15x15 block, the 480x480 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6g-ribbon.png` → `attacks_sheet.png` row 17. Code:
  `red_tape: [17, x, y, w, h]`.

---

### Row 6h. Rubber stamp (Stamp projectile)

- **In game:** a narrow stamp drops and briefly stays on the floor; hitbox 25×27, drawn 27×29. Row 18.
- **Files to attach:** `attacks_x4.png`, `executive_moves_x4.png`, and the accepted row 5l strips.

```text
Projectile sprite strip for a boss attack in the attached game: a big office rubber stamp, side view, upright, pad down. A round coral knob handle on top (#f3816b, shine #fff0d0), a narrow neck (#dc5860), a wide rectangular coral base block (#dc5860, shade #a8404e), and a dark rubber pad strip along the bottom (#713243). Blank: no letters, no marks, no logo. Outline #302645. The stamp is 27 game pixels wide and 29 tall, centred in its cell, the same size and footprint in every frame. It matches the stamp the attached boss wields.
Frame by frame (a seamless loop): 1 at rest; 2 a glint on the knob; 3 the glint slides down the neck; 4 the glint on the base, the pad squashed 1 px wider; 5 pad back to normal; 6 at rest.
Colours only: outline #302645, #fff0d0 #f3816b #dc5860 #a8404e #713243.
Canvas 1536x1024, layout 3 columns x 2 rows of 512x512 cells, frames 1-3 on the top row left to right, frames 4-6 on the bottom row. In each cell draw on a 32x32 game-pixel grid, each game pixel a solid 15x15 block, the 480x480 art area centred in the cell. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/6h-stamp.png` → `attacks_sheet.png` row 18. Code:
  `stamp: [18, x, y, w, h]`.

---

### Row 7. Ballroom chandelier (Broccoli Head's arena)

- **In game:** hangs at the top centre of the mansion ballroom for the whole fight; in phase 2 its
  candles light and it showers sparks on one half of the arena (the sparks already have art). Today
  `drawChandelier()` draws a chain, two ellipses, seven candle rects and circle flames
  (`src/bosses/broccoli_head/broccoli_head.ts:438-449`). Geometry from that code, relative to the hang
  point: chain 22 px long; ring 68 px wide and 10 px tall centred 22 px below the hang point; seven
  candles 10 px apart, 2×6 px, flames 2 px above them. Phase 1 draws small dim flames; phase 2 lit
  flames, bright 6 frames out of every 10.
- **Files to attach:** `assets/_raw/refs/attacks_x4.png` (the amber spark, row 5, for the flame
  colours), `assets/_raw/refs/broccoli_poses_x4.png` (palette and outline), and
  `assets/backgrounds/z3_capital_mansion/boss_arena.png` (the room it hangs in).

```text
Prop sprite strip for the boss arena of the attached game, a grand mansion ballroom: an ornate gold chandelier, front view, hanging from a short chain. A short dark chain hangs straight down from the top centre; below it a wide flat gold ring seen slightly from below (#f5cc84, highlight #ffe6ac, shade #c6a095, deepest #987382), with small gold scrolls and a short gold finial drop under the centre; seven cream candles (#f9f3e5, shade #edc8a8) stand evenly spaced along the ring, each with a small flame on top. Outline #302645. About 70 game pixels wide and 34 tall, the chain's top at the very top centre of the art area.
Three frames: 1 phase one, calm: each candle has a tiny dim amber flame (#f5cc84 with a #c6a095 base); 2 phase two, lit: each flame bigger and bright, orange #f3816b outer, #ffe6ac middle, #fff0d0 core, a few tiny warm glints on the ring; 3 phase two flicker: the same as frame 2 but every flame 1 px shorter and leaning a different way. The ring, chain and candles are identical in all three frames.
Colours only: outline #302645, deepest dark #202137, gold #ffe6ac #f5cc84 #c6a095 #987382, candles #f9f3e5 #edc8a8, flames #f3816b #ffe6ac #fff0d0.
Canvas 1536x1024, layout 3 columns of 512x1024, one frame per column, left to right. In each column draw on a 96 wide by 48 tall game-pixel grid, each game pixel a solid 5x5 block, the 480x240 art area centred in the column; the chain starts at the top centre of the art area. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/7-chandelier.png` → cutter
  `--grid 3x1 --frames 3 --cell 96x48 --k 5 --palette "${BOSS_PAL[@]}"`
  (no baseline: the hang point is the top centre; check the chain touches y = 0 at x = 48 in each frame).
  Then `place_row.py assets/sprites/z3_capital_mansion/chandelier/chandelier_sheet.png <strip> 0 48`
  (creates a 288×48 sheet).
- **Acceptance:** 1.8, plus: ring and chain identical in all three frames; reads as gold and lit at game
  size; flames line up with the seven candle positions (10 px apart).
- **Code change (not made):** replace `drawChandelier()` with a sprite draw: cell 0 in phase 1; in
  phase 2 cell 1 when `frame % 10 < 6`, else cell 2; the cell's (48, 0) at
  `(centerX(), arena.view.y)`. A `chandelier_sheet.json` with `"cell": [96, 48]` is optional: only the
  Sproto sheets' JSON is read today, so the code hard-codes the cell.
- **See it:** `?scene=boss:broccoli_head&mute`.

---

### Row 8. The Executive's chart-arrow mount

- **In game:** in phase 2 he rides a giant red chart arrow above his wall (pose `ride`). Today
  `drawArrow()` draws an 11-point polygon under his sprite (`src/bosses/the_executive/the_executive.ts:638-649`):
  a band about 10 px thick that zigzags like a rising stock chart (tail low at the back, a kink up, a
  dip, a rise) and ends in a big arrowhead pointing the way he faces; it spans x −30…+32 and y −10…+11
  around his origin, with a darker underside line. His sprite is drawn 2 px higher while riding.
- **Files to attach:** `assets/_raw/refs/executive_moves_x4.png` (row 35, `arrow_slide`, already shows a
  red arrow: match its style), `assets/_raw/refs/attacks_x4.png` (row 7, the red arrow projectile).

```text
Prop sprite for a boss in the attached game: a giant glossy red chart arrow, side view, used as a flying mount that the businessman boss crouches on. A thick red band, about 10 game pixels thick, that zigzags like a rising line chart: it starts low at the tail (left), kinks up, dips, rises again and ends in a big wide arrowhead pointing right. Red #dc5860 face, #f3816b highlight along the top edge, #a8404e shade along the underside with a darker #713243 line just above the bottom edge, flat square tail end. Outline #302645. Same red and outline as the arrow in the attached boss sprites. About 62 game pixels long and 22 tall.
Two frames: 1 as described; 2 identical except a short pale glint (#fff0d0, 4 game pixels long) on the top edge one third along from the tail.
Colours only: outline #302645, #fff0d0 #f3816b #dc5860 #a8404e #713243.
Canvas 1536x1024, layout 2 columns of 768x1024, one frame per column, left to right. In each column draw on an 80 wide by 32 tall game-pixel grid, each game pixel a solid 9x9 block, the 720x288 art area centred in the column. Place the arrow so its tail tip is 10 game pixels from the left edge of the art area, its arrowhead tip 8 game pixels from the right edge, its top 2 game pixels from the top and its bottom 8 game pixels from the bottom. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/8-chart_arrow.png` → cutter
  `--grid 2x1 --frames 2 --cell 80x32 --k 9 --palette "${BOSS_PAL[@]}"`
  → `place_row.py assets/sprites/common/bosses/executive_props_sheet.png <strip> 0 32` (cells 0–1 of a
  new 240×32 sheet; the tie is cell 2).
- **Anchor:** his origin is at cell pixel (40, 12); the arrow spans about x 10–72, y 2–23, his feet rest
  on its top edge near y 10.
- **Acceptance:** 1.8, plus: same red, outline and highlight as the arrow in `boss_moves_sheet.png` row
  35; with his ride-pose sprite drawn on top, he sits on the arrow, not inside or above it.
- **Code change (not made):** replace `drawArrow()` with a sprite draw of cell 0 (or alternate 0 and 1),
  cell (40, 12) at his origin, mirrored when he faces left; draw it only while `pose === 'ride'` and not
  during the `arrow_slide` strike, whose row 35 already contains an arrow.
- **See it:** `?scene=boss:the_executive&mute`, land the fourth hit.

---

### Row 9. The Executive's flying tie

- **In game:** on the final hit his tie flies off and tumbles for 150 frames; the code spins it
  (0.25 rad a frame) and moves it. Today `FlyingTie.draw()` draws two polygons
  (`src/bosses/the_executive/the_executive.ts:90-107`): about 8×18 px, knot on top, widest near the
  bottom, pointed tip.
- **Files to attach:** `executive_poses_x4.png` (the tie he wears), `executive_moves_x4.png`.

```text
Prop sprite for a boss in the attached game: the businessman boss's necktie on its own, flying loose, flat front view, hanging straight down. A small knot at the top, a narrow neck under it, then the blade widening towards the bottom and ending in a pointed tip. Dark red #a8404e with a #dc5860 highlight down its left side and a #713243 shade on the right, a short #f3816b glint on the knot. Plain: no pattern, no logo. Outline #302645. The same tie the attached boss wears, enlarged to about 9 game pixels wide and 19 tall.
One frame. Canvas 1024x1024, one cell. Draw on an 80 wide by 32 tall game-pixel grid, each game pixel a solid 12x12 block, the 960x384 art area centred on the canvas; the tie is centred in the art area. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/9-tie.png` → cutter
  `--grid 1x1 --frames 1 --cell 80x32 --k 12 --palette "${BOSS_PAL[@]}"`
  → `place_row.py assets/sprites/common/bosses/executive_props_sheet.png <strip> 0 32 2 80`.
- **Anchor:** the tie's centre at cell pixel (40, 16) is its rotation point.
- **Acceptance:** 1.8, plus: same red as the tie on his body; still reads as a tie while rotating (try
  it rotated 90° and 180°).
- **Code change (not made):** replace `FlyingTie.draw()` with a sprite draw of cell 2 centred on the
  node. Side effect from the audit: his sprite rows keep the tie on his body, so two ties show during the
  final hit; a tieless defeat row would fix that, and no doc asks for one.
- **See it:** beat `?scene=boss:the_executive&mute`.

---

### Row 10. Wizard Academy candle body (hazard)

- **In game:** a floor candle whose flame flares up on a timer. The flame already has art (props cells
  24–29); the dish, wax, drip and wick are rects today (`src/levels/objects/z2/candle.ts:148-160`).
  Geometry from that code, relative to the candle's origin (middle of the dish's base, on the floor):
  dish 20×5 (x −10…+9, y −5…−1); wax column 10 px wide with outline, from y −23 to −4, with a drip down
  its left side; wick from y −22 to −25 at x 0; the flame sprite is drawn on the wick tip.
- **Placement:** `props_sheet.png` cell 51 (row 12, column 3), empty and unused. Props are drawn centred
  on their cell, so place the candle with the dish's bottom row at y = 37 and the wick tip at (24, 13);
  the code then draws cell 51 at (0, −14) from the origin.
- **Files to attach:** `assets/_raw/refs/props_x4.png` (flame cells 24–29 and the purple book, cell 30,
  are the nearest Wizard Academy props).

```text
Prop sprite for the magic-school levels of the attached game: a single wax candle standing in a small dish holder, side view, with no flame (the game draws the flame). A shallow purple dish #9961db with a darker underside #52297f and a thin gold rim #facc4d along its top edge; standing in it, a straight cream wax candle #faedcc with a #d6c299 shade down its right side and one rounded wax drip running down its left side; a short dark wick #241a33 sticking up from the top. Outline: a 1 game-pixel very dark indigo outline like the flame sprites in the attached props sheet. Light from the top-left.
Exact size in game pixels: dish 20 wide and 5 tall; wax column 10 wide (with outline) and 20 tall; wick 1 wide and 3 tall. On the 48x48 grid: the wick tip at column 24, row 13; the bottom of the dish on row 37; the dish spans columns 14 to 33.
Colours only: outline very dark indigo #0a0638, dish #9961db #52297f, rim #facc4d, wax #faedcc #d6c299, wick #241a33.
Canvas 1024x1024, one cell. Draw on a 48x48 game-pixel grid, each game pixel a solid 20x20 block, the 960x960 art area centred on the canvas. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/10-candle.png` → cutter
  `--grid 1x1 --frames 1 --cell 48x48 --k 20 --colours 0a0638,9961db,52297f,facc4d,faedcc,d6c299,241a33`
  → check the wick tip is at (24, 13) and the dish bottom on row 37, then
  `place_row.py assets/sprites/common/props/props_sheet.png <strip> 12 48 3 48`.
- **Acceptance:** 1.8, plus: with flame cell 24 drawn on the wick tip, flame and candle read as one
  object; the purple and gold match the code colours the rest of the level uses.
- **Code change (not made):** add `candle: 51` to `PropSprite` (`src/levels/objects/prop_sprite.ts`) and
  replace the holder and wax rects in `Candle.draw()` with `drawPropSprite(g, PropSprite.candle, new Vec2(0, -14))`,
  keeping the rect drawing as the not-loaded fallback.
- **See it:** `?scene=level:z2_wizard_academy/act1&mute`, first candle at x 2464.

---

### Row 11. Enchanted broom (Wizard Academy Act 2 broom chase)

- **In game:** an upright broom sweeps along the left edge of the screen during the autoscroll (visual
  only). Code rotates it around the band where the bristles meet the handle (sway ±0.35 rad) and draws
  three sparks beside it. Today `Broom.draw()` draws a line handle, a bristle polygon, a band rect and
  spark rects (`src/levels/objects/z2/autoscroll_section.ts:32-58`). Geometry relative to the band: handle
  from y −70 to 0 (2 px wide plus outline), bristles from y −2 to +22, 8 px wide at the top and 20 px at
  the bottom, band 10×4 at y −3…+1.
- **Files to attach:** `assets/_raw/refs/props_x4.png` (Wizard Academy props: bookshelf, book, flame),
  `assets/sprites/z2_wizard_academy/wizard_hat/wizard_hat_sheet.png` (zone accessory, purple and gold).

```text
Prop sprite strip for the magic-school levels of the attached game: an enchanted broom standing upright on its own, side view, bristles down. A long straight brown wooden handle #8c572e with a #b07a46 highlight on its left edge and #5e3a20 shade on the right; a violet binding band #9961db with a #52297f shade where the bristles meet the handle; a bundle of straw-yellow bristles #f2cc6b with #c9a24e strands and a few #fff0b0 highlights, narrow at the band and fanning out wide at the bottom, the bottom edge ragged. Plain, no face, no symbols. Outline #241a33. Exact size: handle 70 game pixels long above the band, bristles 24 game pixels long, 8 wide at the band and 20 wide at the bottom.
Four frames, a seamless loop of the bristles fluttering as it sweeps (handle and band identical in every frame): 1 bristles straight; 2 bristle tips flick 1-2 px to the left; 3 bristles straight, the outer strands spread 1 px wider; 4 bristle tips flick 1-2 px to the right.
Colours only: outline #241a33, handle #b07a46 #8c572e #5e3a20, band #9961db #52297f, bristles #fff0b0 #f2cc6b #c9a24e.
Canvas 1536x1024, layout 4 columns of 384x1024, one frame per column, left to right. In each column draw on a 48 wide by 112 tall game-pixel grid, each game pixel a solid 7x7 block, the 336x784 art area centred in the column. The middle of the band is at column 24, row 82 of the grid in every frame; the handle's top end is near row 12. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/11-broom.png` → cutter
  `--grid 4x1 --frames 4 --cell 48x112 --k 7 --colours 241a33,b07a46,8c572e,5e3a20,9961db,52297f,fff0b0,f2cc6b,c9a24e`
  → check the band centre is at (24, 82) in each frame →
  `place_row.py assets/sprites/z2_wizard_academy/broom/broom_sheet.png <strip> 0 112` (creates 192×112).
- **Acceptance:** 1.8, plus: the pivot (band centre) is the same pixel in all four frames, so the code's
  sway rotates it cleanly; the broom reads against the purple academy backdrop.
- **Note:** `#b07a46`, `#5e3a20`, `#c9a24e`, `#fff0b0` and `#52297f` are new ramp steps around the code
  colours (handle `#8c572e`, bristles `#f2cc6b`, band `#9961db`); the repo has no broom palette.
- **Code change (not made):** in `Broom.draw()`, inside the existing `setTransform(Vec2.ZERO, sway)`,
  draw the frame (cycling every few ticks) with the cell's (24, 82) at the origin; keep the spark rects.
- **See it:** `?scene=level:z2_wizard_academy/act2&mute`, run to the trigger at x 8304.

---

### Row 12. Duelist cape (Sproto's back-slot Relic)

- **In game:** a small purple cape drawn behind Sproto whenever the Relic `hpos_cape_duelist` is
  equipped, also in Ranked. The code hangs it from `headPoint() + (-1, 8)` (about the neck; for the idle
  frame that is cell point (30, 42) of the Sproto sheet), lets it fall 14 px (8 px while he is a ball) and
  swing back with his speed (`src/player/cape.ts:45-61`). Sproto faces right, so the cape hangs to his
  left (behind). Sizes at game scale: about 8–12 px wide and 14–20 px long.
- **Files to attach:** `assets/_raw/refs/sproto_idle_run_x4.png` (for scale and outline only: the cape
  is drawn alone), `assets/sprites/z2_wizard_academy/wizard_hat/wizard_hat_sheet.png` (an existing
  Sproto overlay: same outline, similar purple and gold).

**Optional reference prompt (cape design on a mannequin, do not cut):**

```text
Design reference for a small wearable item in the attached game: a short purple duelist's cape with gold trim, shown on a plain grey faceless mannequin in a T-pose, arms straight out to the sides, back view, so the whole cape is visible. The cape hangs from a small round gold clasp at the back of the neck, reaches to the mannequin's knees, purple #6b2e9e with a darker lining #3d1466 showing at the edges, a thin gold trim #edbd47 along the hem and the sides, a gentle point at the bottom centre. Plain: no emblem, no letters. Outline #202239, light from the top-left. Pixel art, each game pixel a solid 10x10 block, mannequin about 70 game pixels tall, on a 1536x1024 canvas. Background flat pure magenta #FF00FF.
```

**Strip prompt (3 states):**

```text
Sprite strip of a small cape for the attached game's hero, drawn on its own (no character). A short purple duelist's cape: purple #6b2e9e with a #8a4cc0 highlight on the upper left, a darker lining #3d1466 showing where it folds, a thin gold trim #edbd47 along the hem and the trailing edge, a small round gold clasp #edbd47 with a #fff0b0 glint at the top. Plain: no emblem, no letters. Outline #202239, the same outline as the attached hero sprites. It hangs from the clasp; the hero would face right, so the cape always falls or streams to the left of the clasp.
Three frames, one per state, the clasp on exactly the same pixel in each: 1 hanging, idle: falls almost straight down and slightly left from the clasp, about 11 game pixels wide at the hem and 16 long, a gentle fold; 2 running: streams back to the left almost horizontally, about 20 game pixels long and 9 tall, the hem rippling in two waves, lining showing underneath; 3 ball: a short tucked version for when the hero curls into a spinning ball, about 9 game pixels long, curled tight to the left and down.
Colours only: outline #202239, purple #8a4cc0 #6b2e9e #3d1466, gold #fff0b0 #edbd47.
Canvas 1536x1024, layout 3 columns of 512x1024, one frame per column, left to right. In each column draw on a 64x64 game-pixel grid, each game pixel a solid 7x7 block, the 448x448 art area centred in the column. The clasp is at column 32, row 24 of the grid in every frame. Background flat pure magenta #FF00FF.
```

- **Output:** `assets/_raw/gen/12-cape.png` → cutter
  `--grid 3x1 --frames 3 --cell 64x64 --k 7 --colours 202239,8a4cc0,6b2e9e,3d1466,fff0b0,edbd47` → check
  the clasp is at (32, 24) in all three cells → `place_row.py assets/sprites/common/cape/duelist_cape_sheet.png <strip> 0 64`
  (creates 192×64: cells hang, run, ball).
- **Acceptance:** 1.8, plus: tiny but readable behind Sproto at 100 % (paste it under an idle and a run
  frame of `sproto_sheet.png` with the clasp on the neck point); purple and gold match the code colours
  `#6b2e9e`, `#3d1466`, `#edbd47` (`#8a4cc0` and `#fff0b0` are new ramp steps); nothing of it shows in
  front of his body.
- **Code change (not made):** rewrite `Cape.drawCape()` (`src/player/cape.ts:45-61`) to draw cell 0
  (standing), 1 (moving fast) or 2 (ball) with the cell's (32, 24) at `headPoint() + (-1, 8)`, keeping
  the speed sway as a small rotation around that point; keep the polygons as the not-loaded fallback.
  A fully frame-animated cape would also need per-frame points in `anchors.json`.
- **See it:** a hub session with the Duelist cape equipped, any act.

---

## 3. What the repo does not specify (decided here)

- **The art itself for the specials.** No doc describes the twelve special poses; the audit calls the
  current reuse deliberate. The poses above are built from the move names, `docs/LEVELS.md:270-281`, and
  the tilt and stretch keyframes in `src/bosses/boss_specials.ts`. Props invented for poses: the
  Executive's hand bell (5j), tape roll (5k) and hand-held stamp (5l), Broccoli Head's comb (4), the
  Library Demon's quills above its claw (5f).
- **Row numbers and new file paths.** `boss_moves_sheet.png` rows 36–59, `attacks_sheet.png` rows
  10–18, `pills_sheet.png` rows 28–29, and the four new sheets
  (`chandelier_sheet.png`, `executive_props_sheet.png`, `broom_sheet.png`, `duelist_cape_sheet.png`)
  follow the audit's suggestion and the `assets/sprites/<zone_id>/<name>/<name>_sheet.png` convention;
  nothing in the repo fixes them. The double-height book cell (6c) is this doc's choice.
- **Cell sizes for the new props** (96×48 chandelier, 80×32 executive props, 48×112 broom, 64×64 cape)
  and their anchors are chosen to match the current code geometry; the code will hard-code them, as it
  does for every atlas except Sproto's.
- **Colours with no source.** The broom, candle and cape have code colours only; extra ramp steps are
  marked in their rows. The props sheet outline varies (many near-identical very dark indigos); the
  candle uses one of them, `#0a0638`. The chart arrow and tie follow the boss sheet's reds, not the code
  (`#e22430`, `#d62832`).
- **Image chat behaviour.** These prompts were not run. Whether the image chat keeps a 3×2 grid, a block size and
  a ground line reliably is not tested; the cutter and the frame-fix message (1.5) are there for when it
  does not. Rows 2 and 3 avoid the question by recolouring.
- **The look in game.** Nothing here was checked in a browser.
