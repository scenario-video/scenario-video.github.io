/* SCENARIO project page: data wall, sweep explorer, results, misc. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ------------------------------------------------------------ nav
  const nav = $('#nav');
  const onScroll = () => nav.classList.toggle('solid', window.scrollY > window.innerHeight * 0.6);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // mobile menu
  const navToggle = $('.nav-toggle', nav);
  const setMenu = (open) => {
    nav.classList.toggle('open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };
  navToggle.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
  $$('.nav-links a', nav).forEach(a => a.addEventListener('click', () => setMenu(false)));
  document.addEventListener('click', e => { if (!nav.contains(e.target)) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); navToggle.focus(); } });
  window.matchMedia('(max-width: 760px)').addEventListener('change', () => setMenu(false));

  // placeholder links (paper / arXiv not public yet)
  $$('[data-todo]').forEach(a => {
    a.title = 'Coming soon';
    a.addEventListener('click', e => { if (a.getAttribute('href') === '#') e.preventDefault(); });
  });

  // ------------------------------------------------------------ data wall
  // 20 training-set clips (w01..w20), ranked by hue diversity + colourfulness
  // over ~1,500 sampled SCENARIO-Data videos, then hand-picked for distinct,
  // fully rendered scenes.
  const NCLIP = 20;
  const WALL_GROUPS = 4, PER = NCLIP / WALL_GROUPS;   // each column cycles through its own 5 clips

  // The wall is drawn on a canvas: a limited set of decoded clips is tiled over
  // a rotated, endlessly scrolling grid, so it always covers the whole hero
  // without gaps and without one <video> per tile.
  const wall = $('#wall');
  const hero = $('.hero');
  const wcv = document.createElement('canvas');
  const wctx = wcv.getContext('2d');
  wall.append(wcv);
  const pool = document.createElement('div');
  pool.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;';
  document.body.append(pool);

  // Each clip is a one-factor sweep video from SCENARIO-Data: the parameter it changes on object_a
  // and the value, read from the dataset manifest (sample IDs kept for traceability).
  // m = mass (kg), f = sliding friction, e = restitution.
  const WALL_SWEEPS = [
    ['e', 0.3], // scenario2scene_two_ball_direct_collision_023_92f228a223bf__sweep_object_a_contact_restitution_00
    ['e', 0.38], // scenario2scene_two_ball_offset_collision_004_3e4f8c72d0b4__sweep_object_a_contact_restitution_01
    ['f', 0.14], // scenario2scene_002194_cylinder_to_sphere_small_to_large_ground_open_hardscape_outdoor_courtyard__surface_hit_rest_2obj__sweep_object_a_contact_friction_04
    ['m', 0.948598], // scenario2scene_000070_sphere_to_cuboid_large_to_medium_raised_wide_flat_home_office__air_projectile_hit_supported_2obj__sweep_object_a_mass_kg_03
    ['m', 0.077515], // scenario3scene_mixed_8be4e78f35df8a63__sweep_object_a_mass_kg_00
    ['f', 0.02], // scenario2scene_002477_cuboid_to_cylinder_small_to_small_raised_wide_flat_garage_workshop__surface_crossing_2obj__sweep_object_a_contact_friction_00
    ['m', 1.149908], // scenario2scene_002794_cylinder_to_sphere_large_to_small_ground_patch_flat_minimal__surface_head_on_2obj__sweep_object_a_mass_kg_04
    ['f', 0.14], // scenario2scene_000931_cuboid_to_cylinder_medium_to_medium_ground_patch_flat_garage_workshop__surface_glancing_hit_rest_2obj__sweep_object_a_contact_friction_04
    ['m', 1.421744], // scenario3scene_sphere_4f8cef81626ccf70__sweep_object_a_mass_kg_04
    ['f', 0.152606], // scenario3scene_inclined_672e12f8bbff802a__sweep_object_a_contact_friction_00
    ['f', 0.14], // scenario2scene_002233_cylinder_to_cylinder_large_to_large_raised_wide_flat_lab_studio__surface_hit_rest_2obj__sweep_object_a_contact_friction_04
    ['m', 0.227768], // scenario2scene_002774_cylinder_to_sphere_small_to_medium_ground_patch_flat_minimal__surface_head_on_2obj__sweep_object_a_mass_kg_04
    ['e', 0.0], // scenario1scene_001729_wall_impact_fast_wall_impact_physassets_10311_beach_ball_wood_tabletop__sweep_object_a_contact_restitution_00
    ['m', 0.958112], // scenario3scene_sphere_7fb6b6fc6515595c__sweep_object_a_mass_kg_04
    ['e', 0.0], // scenario2scene_002250_cylinder_to_cylinder_large_to_large_ground_patch_flat_outdoor_courtyard__surface_catch_up_2obj__sweep_object_a_contact_restitution_00
    ['e', 0.0], // scenario2scene_002368_sphere_to_cuboid_large_to_large_raised_wide_flat_home_office__surface_glancing_opposed_2obj__sweep_object_a_contact_restitution_00
    ['m', 0.838624], // scenario2scene_002242_cuboid_to_cuboid_large_to_large_raised_wide_flat_lab_studio__surface_glancing_opposed_2obj__sweep_object_a_mass_kg_04
    ['m', 0.877536], // scenario2scene_001912_sphere_to_sphere_large_to_medium_ground_patch_flat_home_office__surface_head_on_2obj__sweep_object_a_mass_kg_04
    ['e', 0.3], // scenario3scene_billiards_chain_021_P__sweep_object_a_contact_restitution_00
    ['f', 0.56], // scenario3scene_marble_04_R_case16__sweep_object_a_contact_friction_04
  ];
  const PARAM = { m: ['mass', 'm', ' kg'], f: ['friction', 'μ', ''], e: ['restitution', 'e', ''] };
  const fmtWall = (v) => (v >= 1 ? v.toFixed(2) : v.toPrecision(2));
  const wallLabel = (n) => {
    const [k, v] = WALL_SWEEPS[n - 1];
    const [name, sym, unit] = PARAM[k];
    return { name, eq: `${sym} = ${fmtWall(v)}${unit}` };
  };

  // permute so similar scenes land in different column groups
  const order = Array.from({ length: NCLIP }, (_, i) => (i * 7) % NCLIP + 1);
  const clips = order.map((n) => {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    v.src = `static/videos/wall/w${String(n).padStart(2, '0')}.mp4?v=4`;
    v.addEventListener('loadedmetadata', () => { v.currentTime = ((n * 0.37) % 1) * (v.duration || 4); }, { once: true });
    pool.append(v);
    return { v, label: wallLabel(n) };
  });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let wW = 0, wH = 0, wDpr = 1, wZ = 1, heroVisible = true, lastDraw = 0;
  function wallResize() {
    const r = hero.getBoundingClientRect();
    wZ = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--page-zoom')) || 1;
    wDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    wW = r.width; wH = r.height;
    wcv.width = Math.round(wW * wDpr); wcv.height = Math.round(wH * wDpr);
  }

  // top-left tag on each tile: "<parameter>  <symbol> = <value>"
  const tagW = new Map();
  if (document.fonts) document.fonts.ready.then(() => tagW.clear()); // re-measure with the web fonts
  function drawTag(ctx, x, y, { name, eq }, z) {
    const fs = 11 * z, h = 22 * z, pad = 8 * z, gap = 7 * z;
    const fName = `600 ${fs}px "Space Grotesk", Inter, system-ui, sans-serif`;
    const fEq = `600 ${fs}px "JetBrains Mono", ui-monospace, monospace`;
    const key = `${name}|${eq}|${z}`;
    let m = tagW.get(key);
    if (!m) {
      ctx.font = fName; const a = ctx.measureText(name).width;
      ctx.font = fEq; const b = ctx.measureText(eq).width;
      m = [a, b]; tagW.set(key, m);
    }
    const w = pad * 2 + m[0] + gap + m[1];
    ctx.fillStyle = 'rgba(7, 11, 20, 0.66)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, h / 2); else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.font = fName; ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.fillText(name, x + pad, y + h / 2 + 0.5 * z);
    ctx.font = fEq; ctx.fillStyle = '#5eead4';
    ctx.fillText(eq, x + pad + m[0] + gap, y + h / 2 + 0.5 * z);
  }

  function drawWall(now) {
    requestAnimationFrame(drawWall);
    if (!heroVisible || now - lastDraw < 33) return;
    lastDraw = now;
    const ctx = wctx;
    ctx.setTransform(wDpr, 0, 0, wDpr, 0, 0);
    ctx.fillStyle = '#070b14'; ctx.fillRect(0, 0, wW, wH);

    // wW/wH are screen pixels; scale tile limits with the large-screen page zoom so the wall
    // keeps the same proportions as the (zoomed) hero card on 2K/4K screens
    const z = wZ;
    const tw = Math.max(220 * z, Math.min(470 * z, wW / 3.4)), th = tw * 9 / 16, gap = 12 * z;
    const px = tw + gap, py = th + gap;
    const D = Math.hypot(wW, wH);                 // cover the rotated viewport
    const cols = Math.ceil(D / px) + 2, rows = Math.ceil(D / py) + 2;
    const t = reduceMotion ? 0 : now / 1000;

    ctx.save();
    ctx.translate(wW / 2, wH / 2);
    ctx.rotate(-7 * Math.PI / 180);
    ctx.translate(-cols * px / 2, -rows * py / 2);
    ctx.textBaseline = 'middle';
    for (let c = 0; c < cols; c++) {
      const speed = (c % 2 ? -1 : 1) * (9 + (c * 5) % 8) * z; // px/s, alternating direction
      const s = t * speed + c * 61 * z;
      const base = Math.floor(s / py), frac = s - base * py;
      for (let r = -1; r <= rows; r++) {
        const x = c * px, y = r * py - frac;
        // column c only uses group (c mod 4), stepping through its 5 clips, so a clip never
        // repeats within a column's view and neighbouring columns never share clips
        const R = r + base;
        const clip = clips[(c % WALL_GROUPS) * PER + (((R % PER) + PER) % PER)];
        ctx.save();
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, tw, th, 9 * z); else ctx.rect(x, y, tw, th);
        ctx.clip();
        ctx.fillStyle = '#121a2b'; ctx.fillRect(x, y, tw, th);
        if (clip.v.readyState >= 2) ctx.drawImage(clip.v, x, y, tw, th);
        drawTag(ctx, x + 8 * z, y + 8 * z, clip.label, z);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  wallResize();
  window.addEventListener('resize', wallResize);
  requestAnimationFrame(drawWall);
  // pause the clips when the hero is off-screen
  new IntersectionObserver(([e]) => {
    heroVisible = e.isIntersecting;
    clips.forEach(c => heroVisible ? c.v.play().catch(() => {}) : c.v.pause());
  }, { threshold: 0 }).observe(hero);

  // ------------------------------------------------------------ data: sweep groups
  // Six training groups of SCENARIO-Data. Values are those of object_a, read from the dataset
  // manifest (levels 0..4; level 2 is the base video). Files: static/videos/data/<key>/{base,m0..r4}.mp4
  const DATA_GROUPS = [
    { key: 'cup', label: 'Drop', // scenario2scene_000019_sphere_to_cylinder_medium_to_small_raised_wide_flat_lab_studio__air_drop_hit_supported_2obj
      m: [0.164835, 0.329671, 0.659342, 1.318684, 2.637368], f: [0.02, 0.03, 0.04, 0.09, 0.14], r: [0, 0.325, 0.65, 0.725, 0.8] },
    { key: 'pinball', label: 'Pinball', // scenario2scene_two_ball_offset_collision_019_f1691e7d8917
      m: [0.0425, 0.085, 0.17, 0.34, 0.68], f: [0.045, 0.1125, 0.18, 0.405, 0.63], r: [0.18, 0.38, 0.58, 0.78, 0.98] },
    { key: 'counter', label: 'Counter', // scenario2scene_002307_cuboid_to_sphere_large_to_large_raised_wide_flat_home_office__surface_catch_up_2obj
      m: [0.413243, 0.826485, 1.652971, 3.305942, 6.611884], f: [0.02, 0.03, 0.04, 0.09, 0.14], r: [0, 0.325, 0.65, 0.725, 0.8] },
    { key: 'billiards', label: 'Billiards', // scenario2scene_two_ball_glancing_collision_001_4824240a71c5
      m: [0.0425, 0.085, 0.17, 0.34, 0.68], f: [0.04, 0.1, 0.16, 0.36, 0.56], r: [0.3, 0.61, 0.92, 0.96, 1.0] },
    { key: 'crate', label: 'Edge fall', // scenario1scene_000231_edge_fall_1obj_curated_support_asset
      m: [0.193778, 0.274044, 0.387557, 0.548088, 0.775114], f: [0.155, 0.3875, 0.62, 0.81, 1.0], r: [0, 0.05, 0.1, 0.45, 0.8] },
    { key: 'can', label: 'Launch', // scenario2scene_000162_sphere_to_cuboid_small_to_medium_raised_wide_flat_garage_workshop__air_projectile_hit_supported_2obj
      m: [0.130913, 0.261827, 0.523653, 1.047306, 2.094612], f: [0.02, 0.03, 0.04, 0.09, 0.14], r: [0, 0.325, 0.65, 0.725, 0.8] },
  ];
  const DATA_ROWS = [
    { k: 'm', name: 'mass', sym: 'm', unit: ' kg' },
    { k: 'f', name: 'friction', sym: 'μ', unit: '' },
    { k: 'r', name: 'restitution', sym: 'e', unit: '' },
  ];
  const fmtVal = (v) => (v >= 1 ? v.toFixed(2) : String(Number(v.toPrecision(3))));
  const gGrid = $('#groupGrid'), gTabs = $('#groupTabs');
  const groupCells = [];   // { v, tag, row, lv }
  let groupVideos = [];
  if (gGrid) {
    const head = ['', 'lower', '', 'base', '', 'higher'];
    head.forEach((t, i) => {
      const h = document.createElement('div');
      h.className = 'gg-head' + (i === 3 ? ' base' : '') + (i === 1 ? ' lo' : '') + (i === 5 ? ' hi' : '');
      h.textContent = t;
      gGrid.append(h);
    });
    DATA_ROWS.forEach(row => {
      const lab = document.createElement('div');
      lab.className = 'gg-row';
      lab.innerHTML = `<span>${row.name}</span><i>${row.sym}</i>` + (row.unit ? `<small class="gg-unit">(${row.unit.trim()})</small>` : '');
      gGrid.append(lab);
      for (let lv = 0; lv < 5; lv++) {
        const cell = document.createElement('div');
        cell.className = 'gg-cell' + (lv === 2 ? ' base' : '');
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto'; v.loop = false;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
        const tag = document.createElement('span');
        tag.className = 'gg-tag';
        cell.append(v, tag);
        gGrid.append(cell);
        groupCells.push({ v, tag, row, lv });
      }
    });
    groupVideos = groupCells.map(c => c.v);

    // play all 15 cells in lock-step and restart them together
    let groupVisible = false, groupReady = false, groupRestarting = false, groupToken = 0;
    function showDataGroup(i) {
      const g = DATA_GROUPS[i], token = ++groupToken;
      groupReady = false;
      groupCells.forEach(({ v, tag, row, lv }) => {
        v.pause();
        v.poster = `static/videos/data/${g.key}/poster.jpg`;
        v.src = `static/videos/data/${g.key}/${lv === 2 ? 'base' : row.k + lv}.mp4`;
        // on phones only the number is shown; the row label carries the symbol and unit
        tag.innerHTML = `<span class="gg-eq"><i>${row.sym}</i> = </span>${fmtVal(g[row.k][lv])}<span class="gg-eq">${row.unit}</span>`;
      });
      Promise.all(groupVideos.map(v => v.readyState >= 3 ? 1 : new Promise(r => v.addEventListener('canplaythrough', r, { once: true })))).then(() => {
        if (token !== groupToken) return;
        groupVideos.forEach(v => { v.currentTime = 0; });
        groupReady = true;
        if (groupVisible) groupVideos.forEach(v => v.play().catch(() => {}));
      });
    }
    DATA_GROUPS.forEach((g, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = g.label;
      if (i === 0) b.classList.add('active');
      b.addEventListener('click', () => {
        $$('button', gTabs).forEach(x => x.classList.toggle('active', x === b));
        showDataGroup(i);
      });
      gTabs.append(b);
    });
    (function groupTick() {
      if (groupReady && groupVisible && !groupRestarting) {
        const m = groupVideos[2];
        if (groupVideos.every(v => v.ended || v.currentTime >= (v.duration || 99) - 0.02)) {
          // schedule exactly one restart; later ticks must not queue more while the videos sit at the end
          groupRestarting = true;
          groupVideos.forEach(v => v.pause());
          const token = groupToken;
          setTimeout(() => {
            if (token === groupToken) groupVideos.forEach(v => { v.currentTime = 0; v.play().catch(() => {}); });
            groupRestarting = false;
          }, 900);
        } else {
          groupVideos.forEach(v => { if (v !== m && !v.ended && Math.abs(v.currentTime - m.currentTime) > 0.08) v.currentTime = m.currentTime; });
        }
      }
      setTimeout(groupTick, 250);
    })();
    new IntersectionObserver(([e]) => {
      groupVisible = e.isIntersecting;
      groupVideos.forEach(v => (groupVisible && groupReady) ? (v.ended || v.play().catch(() => {})) : v.pause());
    }, { threshold: 0.15 }).observe(gGrid);
    showDataGroup(0);
  }

  // ------------------------------------------------------------ sweep score demo
  // An illustrative bouncing ball, not a dataset sample. The base and the ground-truth variant differ
  // in restitution; the slider sets how much of that change the "generated" video follows
  // (0 = ignores it, 1 = matches, >1 = overreacts). S is computed with the paper's formula
  // from the sampled centres, so the readout is the real metric on these toy trajectories.
  const demo = $('#sweepDemo');
  if (demo) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = $('#sweepViz'), slider = $('#sweepResp'), mark = $('#sweepMark'), readout = $('#sweepS');
    const el = (tag, attrs = {}, parent = svg) => {
      const n = document.createElementNS(NS, tag);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      parent.append(n); return n;
    };
    const FLOOR = 204, X0 = 34, Y0 = 96, N = 140, DUR = 2.25;
    const E_BASE = 0.45, E_VAR = 0.82;
    function simulate(e) {             // ball centre at N+1 instants, in SVG pixels
      const out = []; const sub = 8, dt = DUR / (N * sub);
      let x = X0, y = Y0, vx = 220, vy = -150;
      for (let i = 0; i <= N; i++) {
        out.push([x, y]);
        for (let s = 0; s < sub; s++) {
          vy += 900 * dt; x += vx * dt; y += vy * dt;
          if (y > FLOOR && vy > 0) { y = FLOOR - (y - FLOOR) * e; vy = -vy * e; vx *= 0.6 + 0.4 * e; if (Math.abs(vy) < 26) { vy = 0; } }
          if (y > FLOOR) y = FLOOR;
        }
      }
      return out;
    }
    const pathD = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${(p[1] - 9).toFixed(1)}`).join('');
    const base = simulate(E_BASE), gt = simulate(E_VAR);
    let gen = base;

    const defs = el('defs');
    [['gt', 'm-gt'], ['gen', 'm-gen']].forEach(([id, cls]) => {
      const m = el('marker', { id: `sd-${id}`, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, defs);
      el('path', { d: 'M0 1 L9 5 L0 9 z', class: cls }, m);
    });
    el('path', { class: 'bf-ground', d: 'M14 205 C 120 202, 300 208, 508 204' });
    el('path', { class: 'bf-base', d: pathD(base) });
    el('path', { class: 'bf-gt', d: pathD(gt) });
    const genPath = el('path', { class: 'bf-gen' });
    const err = el('line', { class: 'bf-err' });
    const aGt = el('line', { class: 'bf-arrow gt', 'marker-end': 'url(#sd-gt)' });
    const aGen = el('line', { class: 'bf-arrow gen', 'marker-end': 'url(#sd-gen)' });
    const bBase = el('circle', { class: 'bf-ball base', r: 9 });
    const bGt = el('circle', { class: 'bf-ball gt', r: 9 });
    const bGen = el('circle', { class: 'bf-ball gen', r: 9 });

    function score() {                 // S = max(0, 1 - rms(dp_hat - dp) / max(rms(dp), 1 px))
      let num = 0, den = 0;
      for (let i = 1; i <= N; i++) {
        const dx = gt[i][0] - base[i][0], dy = gt[i][1] - base[i][1];
        const hx = gen[i][0] - base[i][0], hy = gen[i][1] - base[i][1];
        num += (hx - dx) ** 2 + (hy - dy) ** 2; den += dx * dx + dy * dy;
      }
      return Math.max(0, 1 - Math.sqrt(num / N) / Math.max(Math.sqrt(den / N), 1));
    }
    function setResponse() {
      const r = slider.value / 100;
      gen = simulate(E_BASE + r * (E_VAR - E_BASE));
      genPath.setAttribute('d', pathD(gen));
      const s = score();
      mark.style.setProperty('--x', s.toFixed(3));
      readout.textContent = `S = ${s.toFixed(2)}`;
      slider.style.setProperty('--fill', `${(slider.value / slider.max) * 100}%`);
      draw(lastI);
    }
    const put = (c, p) => { c.setAttribute('cx', p[0]); c.setAttribute('cy', p[1] - 9); };
    function arrow(line, a, b) {
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
      if (d < 24) { line.style.opacity = 0; return; }
      line.style.opacity = 1;
      const ux = dx / d, uy = dy / d;
      line.setAttribute('x1', a[0] + ux * 10); line.setAttribute('y1', a[1] - 9 + uy * 10);
      line.setAttribute('x2', b[0] - ux * 12); line.setAttribute('y2', b[1] - 9 - uy * 12);
    }
    let lastI = Math.round(N * 0.62);
    function draw(i) {
      lastI = i;
      put(bBase, base[i]); put(bGt, gt[i]); put(bGen, gen[i]);
      arrow(aGt, base[i], gt[i]); arrow(aGen, base[i], gen[i]);
      err.setAttribute('x1', gt[i][0]); err.setAttribute('y1', gt[i][1] - 9);
      err.setAttribute('x2', gen[i][0]); err.setAttribute('y2', gen[i][1] - 9);
    }
    slider.addEventListener('input', setResponse);
    setResponse();

    // loop the three balls along their trajectories while the demo is on screen
    let demoVisible = false, t0 = 0;
    const LOOP = 3400, HOLD = 900;
    function tick(now) {
      if (!demoVisible) return;
      const u = ((now - t0) % (LOOP + HOLD)) / LOOP;
      draw(Math.min(N, Math.round(Math.min(1, u) * N)));
      requestAnimationFrame(tick);
    }
    if (!reduceMotion) {
      new IntersectionObserver(([e]) => {
        const was = demoVisible; demoVisible = e.isIntersecting;
        if (demoVisible && !was) { t0 = performance.now(); requestAnimationFrame(tick); }
      }, { threshold: 0.2 }).observe(demo);
    }
  }

  // ------------------------------------------------------------ results: comparisons
  // Each clip is a grid of equal tiles with 4 px white gutters (static/videos/cmp, made from the
  // formal result folders). Method names and parameter values are laid over the tiles here.
  let resVisible = false;
  const SWEEP5 = { cols: 5, rows: 2, tw: 288, th: 166 };
  const B180_M = ['GT', 'SCENARIO', 'DaS', 'VACE (depth)', 'Wan-Move'];
  const REAL_M = ['SCENARIO', 'DaS', 'VACE (traj.)', 'Wan-Move', 'PhyCo'];
  const CMP = {
    b180: [
      { label: 'Bowl', src: 'b180_bowl', ...SWEEP5, m: B180_M, vals: ['μ = 0.11', 'μ = 1.0'],
        cap: 'Low friction sends the bowl off the desk, high friction stops it short. DaS leaves it still; Wan-Move adds a second bowl.' },
      { label: 'Can', src: 'b180_can', ...SWEEP5, m: B180_M, vals: ['μ = 0.06', 'μ = 0.58'],
        cap: 'Low friction slides the can into the wall, high friction tips it over early. DaS hardly moves it; Wan-Move loses its shape.' },
      { label: 'Box and can', src: 'b180_two', ...SWEEP5, m: B180_M, vals: ['μ = 0.02', 'μ = 0.14'],
        cap: 'Low friction sends the box across the floor, high friction keeps it by the can. DaS moves the wrong object; VACE duplicates it.' },
      { label: 'Book', src: 'b180_book', ...SWEEP5, m: B180_M, vals: ['e = 0', 'e = 0.8'],
        cap: 'Without bounce the book lands flat; at e = 0.8 it bounces up onto its edge. DaS doubles the book and Wan-Move recolors it.' },
      { label: 'Paper figure', plain: 'static/videos/02_fig3_bench.mp4',
        cap: 'Only SCENARIO reproduces the outcome of each value and keeps the objects intact.' },
    ],
    pcs: [
      { label: 'Ball into wall', src: 'pcs_wall', cols: 3, rows: 2, tw: 384, th: 221, m: ['GT', 'SCENARIO', 'DaS', 'VACE (depth)', 'PhyCo', 'Wan2.2'],
        cap: 'One intact ball rolls into the wall. The baselines leave a ghost ball, add a wall or lose the scene.' },
      { label: 'Sliding box', src: 'pcs_slide', cols: 3, rows: 2, tw: 384, th: 221, m: ['GT', 'SCENARIO', 'DaS', 'VACE (depth)', 'PhyCo', 'Wan2.2'],
        cap: 'The box slides and stops where the simulation says; DaS carries it off the board.' },
      { label: 'Dropped ball', src: 'pcs_drop', cols: 3, rows: 2, tw: 384, th: 221, m: ['GT', 'SCENARIO', 'DaS', 'VACE (depth)', 'PhyCo', 'Wan2.2'],
        cap: 'The ball drops and settles in place; DaS loses it and Wan2.2 invents new objects.' },
    ],
    pp: [
      { label: 'Collision', src: 'pp_collide', cols: 3, rows: 2, tw: 288, th: 288, m: ['GT', 'SCENARIO', 'DaS', 'VACE (depth)', 'Wan-Move', 'Wan2.2'],
        cap: 'The cube strikes the ball and knocks it back, as in the ground truth. DaS never moves the cube; Wan-Move replaces the objects.' },
      { label: 'Ramp', src: 'pp_ramp', cols: 3, rows: 2, tw: 288, th: 288, m: ['GT', 'SCENARIO', 'DaS', 'VACE (depth)', 'Wan-Move', 'Wan2.2'],
        cap: 'The cylinder slides down the ramp and reaches the block on time; DaS is still on the slope.' },
    ],
    real: [
      { label: 'Slope', src: 'real_slope', ...SWEEP5, m: REAL_M, vals: ['μ = 0.2', 'μ = 0.88'],
        cap: 'At μ = 0.2 the block slides off the ramp, at μ = 0.88 it stops on it. DaS and PhyCo keep it on the ramp both times.' },
      { label: 'Ball train', src: 'real_balls', ...SWEEP5, m: REAL_M, vals: ['m = 0.014 kg', 'm = 0.23 kg'],
        cap: 'A light ball barely nudges the others; a heavy one knocks them off the table. Wan-Move spawns extra balls.' },
      { label: 'Kettlebell', src: 'real_kettle', ...SWEEP5, m: REAL_M, vals: ['μ = 0.05', 'μ = 1.2'],
        cap: 'Low friction lets the ball roll out of view, high friction stops it by the kettlebell. PhyCo and Wan-Move add balls that are not there.' },
      { label: 'Doll', src: 'real_doll', ...SWEEP5, m: REAL_M, vals: ['m = 0.035 kg', 'm = 0.14 kg'],
        cap: 'A heavier doll knocks the block aside. The baselines double, recolor or merge the objects.' },
      { label: 'Paper figure', plain: 'static/videos/03_fig5_real.mp4',
        cap: 'Real photos, no further training: the motion changes with the parameter in every sweep.' },
    ],
  };
  const G = 4;
  $$('.res-pane.cmp').forEach(pane => {
    const cases = CMP[pane.dataset.pane];
    pane.innerHTML = `<div class="cmp-cases" role="group" aria-label="Examples"></div>
      <div class="cmp-scroll"><div class="cmp-frame"><video muted loop playsinline preload="none"></video><div class="cmp-over"></div></div></div>
      <figcaption></figcaption>`;
    const row = $('.cmp-cases', pane), frame = $('.cmp-frame', pane), video = $('video', pane), over = $('.cmp-over', pane), cap = $('figcaption', pane);
    function show(i) {
      const c = cases[i];
      $$('button', row).forEach((b, j) => b.classList.toggle('active', j === i));
      video.src = c.plain || `static/videos/cmp/${c.src}.mp4`;
      video.controls = !!c.plain; // grids: native controls would cover the bottom row, so a click toggles play
      cap.textContent = c.cap;
      over.innerHTML = '';
      frame.classList.toggle('wide', !c.plain && c.cols >= 5);
      frame.classList.toggle('plain', !!c.plain);
      frame.classList.toggle('square', !c.plain && c.tw === c.th);
      if (!c.plain) {
        const W = c.cols * c.tw + (c.cols - 1) * G, H = c.rows * c.th + (c.rows - 1) * G;
        frame.style.aspectRatio = `${W} / ${H}`;
        const sweep = !!c.vals;
        for (let r = 0; r < c.rows; r++) for (let k = 0; k < c.cols; k++) {
          const name = sweep ? c.m[k] : c.m[r * c.cols + k];
          const t = document.createElement('div');
          t.className = 'cmp-tile' + (name === 'SCENARIO' ? ' ours' : '');
          Object.assign(t.style, {
            left: `${(k * (c.tw + G)) / W * 100}%`, top: `${(r * (c.th + G)) / H * 100}%`,
            width: `${c.tw / W * 100}%`, height: `${c.th / H * 100}%`,
          });
          if (!sweep || r === 0) t.insertAdjacentHTML('beforeend', `<span class="cmp-lab">${name}</span>`);
          if (sweep && k === 0) t.insertAdjacentHTML('beforeend', `<span class="cmp-val">${c.vals[r]}</span>`);
          over.append(t);
        }
      } else frame.style.aspectRatio = '';
      if (resVisible && pane.classList.contains('active')) video.play().catch(() => {});
    }
    video.addEventListener('click', () => { if (!video.controls) video.paused ? video.play().catch(() => {}) : video.pause(); });
    cases.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = c.label;
      b.addEventListener('click', () => show(i));
      row.append(b);
    });
    show(0);
  });

  // ------------------------------------------------------------ results tabs
  const activeResVideo = () => $('.res-pane.active video');
  $$('[data-res]').forEach(b => b.addEventListener('click', () => {
    $$('[data-res]').forEach(x => x.classList.toggle('active', x === b));
    $$('.res-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === b.dataset.res));
    $$('.res-pane video').forEach(v => v.pause());
    const v = activeResVideo();
    if (resVisible) { v.currentTime = 0; v.play().catch(() => {}); }
  }));
  new IntersectionObserver(([e]) => {
    resVisible = e.isIntersecting;
    if (resVisible) activeResVideo().play().catch(() => {}); else $$('.res-pane video').forEach(x => x.pause());
  }, { threshold: 0.25 }).observe($('.res-card'));

  // ------------------------------------------------------------ table
  const ROWS = [
    ['Wan2.2 TI2V-5B', 'None', 20.39, 0.793, 0.236, 1064.0, 14.38, 0.546, 0.019],
    ['PhyCo', 'Property maps', 26.88, 0.904, 0.143, 853.9, 15.61, 0.525, 0.035],
    ['PhysGen', 'Parameters', 27.68, 0.913, 0.091, 443.6, 15.76, 0.489, 0.099],
    ['FlashMotion', 'Boxes', 26.39, 0.817, 0.113, 540.5, 16.89, 0.400, 0.324],
    ['Wan-Move', 'Trajectories', 24.49, 0.895, 0.129, 724.2, 15.42, 0.372, 0.484],
    ['DaS', 'Trajectories', 28.39, 0.945, 0.068, 288.8, 15.88, 0.461, 0.046],
    ['VACE', 'Trajectories', 25.52, 0.925, 0.130, 403.2, 17.48, 0.340, 0.567],
    ['VACE', 'Depth maps', 24.16, 0.919, 0.092, 297.5, 17.55, 0.288, 0.678],
    ['SCENARIO (ours)', 'Physical scene', 34.58, 0.950, 0.035, 76.1, 21.32, 0.189, 0.851],
  ];
  const dec = [2, 3, 3, 1, 2, 3, 3];
  // best baseline per column (underlined, as in the paper's table); lower is better for LPIPS and FVD
  const lowerBetter = [false, false, true, true, false, true, false];
  const baselines = ROWS.slice(0, -1);
  const bestBase = dec.map((_, k) => {
    const vals = baselines.map(r => r[k + 2]);
    return lowerBetter[k] ? Math.min(...vals) : Math.max(...vals);
  });
  // the sweep score (how well the method follows the control) comes first
  $('#tblBody').innerHTML = ROWS.map((r, i) => {
    const ours = i === ROWS.length - 1;
    const cls = (k) => (!ours && r[k + 2] === bestBase[k] ? ' class="second"' : '');
    const cells = r.slice(2, 8).map((v, k) => `<td${cls(k)}>${v.toFixed(dec[k])}</td>`).join('');
    const s = r[8];
    return `<tr class="${ours ? 'ours' : ''}"><td>${r[0]}</td><td>${r[1]}</td>` +
      `<td class="s-cell${!ours && s === bestBase[6] ? ' second' : ''}"><span class="sbar"><i style="width:${Math.max(2, s * 110)}px"></i><b>${s.toFixed(3)}</b></span></td>${cells}</tr>`;
  }).join('');

  // ------------------------------------------------------------ bibtex
  $('#copyBib').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText($('#bibText').textContent); e.target.textContent = 'Copied'; e.target.classList.add('ok'); }
    catch { e.target.textContent = 'Select & copy'; }
    setTimeout(() => { e.target.textContent = 'Copy'; e.target.classList.remove('ok'); }, 1600);
  });

  // ------------------------------------------------------------ nav: highlight the section in view
  const navLinks = $$('.nav-links a');
  const spySecs = ['lens-sec', 'abstract', 'method', 'data', 'results', 'bibtex'].map(id => document.getElementById(id));
  function spy() {
    const y = window.innerHeight * 0.4;
    let cur = null;
    spySecs.forEach(s => { if (s && s.getBoundingClientRect().top <= y) cur = s.id; });
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) cur = 'bibtex';
    navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === `#${cur}`));
  }
  window.addEventListener('scroll', spy, { passive: true });
  window.addEventListener('resize', spy);
  spy();

  // ------------------------------------------------------------ reveal on scroll
  const io = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { threshold: 0.08 });
  $$('.sec-head, .card, .steps, .triad, .lens, .cases, .legend, .stats, .group-card, .pipeline').forEach(el => { el.classList.add('reveal'); io.observe(el); });
})();
