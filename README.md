# SCENARIO project page

Static site, no build step. Deploy by pushing this folder to a GitHub repo and enabling
**Settings → Pages → Deploy from branch (`main`, `/root`)**.

```
index.html
static/css/style.css
static/css/sketch.css    hand-drawn look of the light sections (Abstract and below)
static/js/main.js        data wall, data groups, sweep score demo, results comparisons (CMP), table, BibTeX
static/js/morph.js       "physical lens": video <-> point-cloud scan morph
static/pointcloud/       per-scene GT video (.mp4) + point cloud (.bin) + meta (.json); base videos of
                         SCENARIO-Data, exported from the dataset scene .npz (environment points) and
                         point_trajectory.npz (object surface points), sample ID in each .json
static/videos/wall/      20 SCENARIO-Data sweep videos (640x360) for the hero background; the changed
                         parameter and value of each are in WALL_SWEEPS in main.js (with sample IDs)
static/videos/data/      six training sweep groups, <key>/{base,m0..r4}.mp4 + poster.jpg (512x288), for the
                         Data section; group IDs and parameter values in DATA_GROUPS in main.js
static/videos/cmp/       Results comparisons, one grid clip per example (tiles with 4 px white gutters,
                         12 fps): SCENARIO-Bench and real photos are low/high rows x 5 methods, PhyCo-Sim and
                         Physion++ are 2x3 method tiles. Built from the formal result folders (Bench180,
                         PhyCoSim100, PhysionPP100 comparison grids, RealImages); method names and parameter
                         values are overlaid from CMP in main.js
static/videos/0*_*.mp4   supplementary videos (Fig. 1, 3, 5)
static/images/           framework / teaser / qualitative figures,
                         favicon (svg + png), og-card.jpg (1200x630 share preview)
```

## Large screens
Sizes are authored for a ~1760x860 desktop. On bigger windows an inline script in
`index.html` sets `--page-zoom` and the whole `body` is scaled with CSS `zoom` (media-query
steps in `style.css` are the no-JS fallback). Sizes in `vh`/`svh` divide by `--page-zoom`;
the canvas code reads it to keep fixed-pixel strokes, points and labels in proportion.

## Point-cloud file format (`static/pointcloud/<id>.bin`)
Little-endian, in order: `envXyz float32[Ne*3]`, `objXyz float32[T*O*M*3]`,
`envRgb uint8[Ne*3]`, `objRgb uint8[O*M*3]`. `<id>.json` holds `T, O, M, Ne, K, pivot, y_flip, fps`.
To add a scene, export these four arrays and add a `<button class="case" data-case="<id>">` in `index.html`.

## TODO before going public
- Paper / arXiv buttons in the hero point to `#` (marked `data-todo`) and show a "Soon" badge.
  To enable one: set its `href`, remove `aria-disabled="true"`, and delete the `.soon` span.
- BibTeX entry is a placeholder until the arXiv ID exists.

Local preview: any static server with HTTP Range support (e.g. `python -m http.server`).
