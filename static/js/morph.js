/* ============================================================================
 * SCENARIO — "Physical Lens"
 * A scan line continuously morphs the ground-truth video into the physical
 * scene SCENARIO is conditioned on (3D environment points, persistent object
 * surface points, trajectory-anchored local relations) and back again.
 * Point clouds are projected with the dataset intrinsics K, so the skeleton is
 * pixel-aligned with the video.
 * ============================================================================ */
(() => {
  'use strict';

  const root = document.getElementById('lens');
  if (!root) return;

  const BASE = 'static/pointcloud/';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  // Palette (matches site CSS tokens)
  const C = {
    bg0: '#070b14', bg1: '#0e1626',
    env: [255, 122, 69],      // environment relations
    obj: [255, 196, 75],      // object relations
    scan: [94, 234, 212],     // scan line / trajectories
    objTint: [[120, 200, 255], [255, 140, 190], [170, 255, 150]],
  };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

  // Attention parameters used in the paper figure
  const R = 0.15, R2 = R * R, KNN = 8;

  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const video = document.createElement('video');
  video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto';
  video.setAttribute('playsinline', ''); video.crossOrigin = 'anonymous';

  const ui = {
    modes: root.querySelectorAll('[data-mode]'),
    cases: document.querySelectorAll('[data-case]'),
    phase: root.querySelector('[data-phase]'),
    etaEnv: root.querySelector('[data-eta-env]'),
    etaObj: root.querySelector('[data-eta-obj]'),
    etaEnvV: root.querySelector('[data-eta-env-v]'),
    etaObjV: root.querySelector('[data-eta-obj-v]'),
    frame: root.querySelector('[data-frame]'),
    play: root.querySelector('[data-play]'),
    loading: root.querySelector('[data-loading]'),
  };

  let ds = null;            // loaded dataset
  let att = null;           // attention cache for current frame
  let attFrame = -1;
  let dpr = 1, W = 0, H = 0, Z = 1;
  let mode = 'auto';        // auto | video | scene
  let wipe = 1.15;          // normalized x of the scan front (x < wipe => skeleton)
  let wipeTarget = 1.15;
  let dragging = false;
  let manualUntil = 0;
  let cycleT0 = performance.now();
  let visible = true;
  let paused = false;

  // ---------------------------------------------------------------- loading
  async function loadCase(id) {
    ui.loading && ui.loading.classList.add('on');
    const [meta, buf] = await Promise.all([
      fetch(`${BASE}${id}.json`).then(r => r.json()),
      fetch(`${BASE}${id}.bin`).then(r => r.arrayBuffer()),
    ]);
    const { T, O, M, Ne } = meta;
    const eN = Ne * 3, oN = T * O * M * 3;
    const envXyz = new Float32Array(buf, 0, eN);
    const objXyz = new Float32Array(buf, eN * 4, oN);
    const envRgb = new Uint8Array(buf, (eN + oN) * 4, Ne * 3);
    const objRgb = new Uint8Array(buf, (eN + oN) * 4 + Ne * 3, O * M * 3);

    const centers = new Float32Array(T * O * 3);
    for (let t = 0; t < T; t++) for (let o = 0; o < O; o++) {
      let sx = 0, sy = 0, sz = 0; const b = (t * O + o) * M * 3;
      for (let p = 0; p < M; p++) { sx += objXyz[b + p * 3]; sy += objXyz[b + p * 3 + 1]; sz += objXyz[b + p * 3 + 2]; }
      const c = (t * O + o) * 3; centers[c] = sx / M; centers[c + 1] = sy / M; centers[c + 2] = sz / M;
    }
    const radii = new Float32Array(O);
    for (let o = 0; o < O; o++) {
      const b = o * M * 3, c = o * 3; let mr = 0.03;
      for (let p = 0; p < M; p++) mr = Math.max(mr, Math.hypot(objXyz[b + p * 3] - centers[c], objXyz[b + p * 3 + 1] - centers[c + 1], objXyz[b + p * 3 + 2] - centers[c + 2]));
      radii[o] = mr;
    }
    // deterministic per-point jitter for a dissolving scan edge
    const rnd = (s) => { const x = Math.sin(s * 12.9898) * 43758.5453; return x - Math.floor(x); };
    const envJit = new Float32Array(Ne).map((_, i) => rnd(i + 1) * 2 - 1);
    const objJit = new Float32Array(O * M).map((_, i) => rnd(i + 7777) * 2 - 1);
    const anchors = []; for (let k = 0; k < 40; k++) anchors.push(Math.floor(k / 40 * M));
    const tracks = []; for (let k = 0; k < 14; k++) tracks.push(Math.floor((k + 0.5) / 14 * M));

    ds = { meta, envXyz, objXyz, envRgb, objRgb, centers, radii, envJit, objJit, anchors, tracks };
    attFrame = -1;

    await new Promise((res) => {
      const done = () => { video.removeEventListener('loadeddata', done); res(); };
      video.addEventListener('loadeddata', done);
      video.src = `${BASE}${id}.mp4`;
      video.load();
    });
    if (!paused) video.play().catch(() => {});
    ui.loading && ui.loading.classList.remove('on');
    cycleT0 = performance.now();
  }

  // ---------------------------------------------------------------- attention
  function computeAttention(f) {
    const { meta, envXyz, objXyz, centers, radii, anchors } = ds;
    const { O, M, Ne } = meta;
    const envAct = new Float32Array(Ne);
    const objEnv = new Float32Array(O * M);
    const objObj = new Float32Array(O * M);
    const envEdges = [], objEdges = [];
    const etaEnv = new Array(O).fill(0);
    let etaObj = 0;

    // afterglow of recently touched environment points
    for (let g = Math.max(0, f - 10); g < f; g++) {
      const decay = Math.pow((g - f + 11) / 11, 2) * 0.35;
      for (let o = 0; o < O; o++) {
        const c = (g * O + o) * 3, rr = radii[o] + R * 0.6;
        for (let q = 0; q < Ne; q++) {
          const dx = envXyz[q * 3] - centers[c], dy = envXyz[q * 3 + 1] - centers[c + 1], dz = envXyz[q * 3 + 2] - centers[c + 2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < rr) { const s = Math.max(0, d - radii[o]); const w = Math.pow(1 - s * s / (R2 * 0.36), 2) * decay; if (w > envAct[q]) envAct[q] = w; }
        }
      }
    }

    // environment branch
    for (let o = 0; o < O; o++) {
      const b = (f * O + o) * M * 3, c = (f * O + o) * 3, br = radii[o] + R;
      const near = [];
      for (let q = 0; q < Ne; q++) {
        const dx = envXyz[q * 3] - centers[c], dy = envXyz[q * 3 + 1] - centers[c + 1], dz = envXyz[q * 3 + 2] - centers[c + 2];
        if (dx * dx + dy * dy + dz * dz < br * br) near.push(q);
      }
      let eta = 0;
      for (const p of anchors) {
        const ax = objXyz[b + p * 3], ay = objXyz[b + p * 3 + 1], az = objXyz[b + p * 3 + 2];
        const nb = [];
        for (const q of near) {
          const dx = ax - envXyz[q * 3], dy = ay - envXyz[q * 3 + 1], dz = az - envXyz[q * 3 + 2];
          const d2 = dx * dx + dy * dy + dz * dz; if (d2 < R2) nb.push([q, d2]);
        }
        if (!nb.length) continue;
        nb.sort((u, v) => u[1] - v[1]);
        for (let k = 0; k < Math.min(KNN, nb.length); k++) {
          const [q, d2] = nb[k]; const w = Math.pow(1 - d2 / R2, 2);
          if (w > eta) eta = w;
          if (w > envAct[q]) envAct[q] = w;
          if (w > objEnv[o * M + p]) objEnv[o * M + p] = w;
          envEdges.push(o, p, q, w);
        }
      }
      // light up the patch under the object, gated by eta
      if (eta > 0.02) for (const q of near) {
        const dx = envXyz[q * 3] - centers[c], dy = envXyz[q * 3 + 1] - centers[c + 1], dz = envXyz[q * 3 + 2] - centers[c + 2];
        const s = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - radii[o]);
        if (s < R) { const w = Math.pow(1 - s * s / R2, 2) * eta * 0.6; if (w > envAct[q]) envAct[q] = w; }
      }
      etaEnv[o] = eta;
      // spread to the whole object surface (max-pool + gate, as in the paper)
      if (eta > 0.02) for (let p = 0; p < M; p++) objEnv[o * M + p] = Math.max(objEnv[o * M + p], eta * 0.22);
    }

    // object branch
    for (let i = 0; i < O; i++) for (let j = 0; j < O; j++) {
      if (i === j) continue;
      const ci = (f * O + i) * 3, cj = (f * O + j) * 3;
      const dx0 = centers[cj] - centers[ci], dy0 = centers[cj + 1] - centers[ci + 1], dz0 = centers[cj + 2] - centers[ci + 2];
      const cd = Math.hypot(dx0, dy0, dz0);
      if (cd - radii[i] - radii[j] >= R) continue;
      const bi = (f * O + i) * M * 3, bj = (f * O + j) * M * 3;
      let eta = 0;
      for (const p of anchors) {
        const ax = objXyz[bi + p * 3], ay = objXyz[bi + p * 3 + 1], az = objXyz[bi + p * 3 + 2];
        const nb = [];
        for (let q = 0; q < M; q++) {
          const dx = ax - objXyz[bj + q * 3], dy = ay - objXyz[bj + q * 3 + 1], dz = az - objXyz[bj + q * 3 + 2];
          const d2 = dx * dx + dy * dy + dz * dz; if (d2 < R2) nb.push([q, d2]);
        }
        if (!nb.length) continue;
        nb.sort((u, v) => u[1] - v[1]);
        for (let k = 0; k < Math.min(KNN, nb.length); k++) {
          const [q, d2] = nb[k]; const w = Math.pow(1 - d2 / R2, 2);
          if (w > eta) eta = w;
          if (w > objObj[i * M + p]) objObj[i * M + p] = w;
          if (w > objObj[j * M + q]) objObj[j * M + q] = w;
          if (i < j) objEdges.push(i, p, j, q, w);
        }
      }
      etaObj = Math.max(etaObj, eta);
      if (eta > 0.02) for (let p = 0; p < M; p++) objObj[i * M + p] = Math.max(objObj[i * M + p], eta * 0.25);
    }
    return { envAct, objEnv, objObj, envEdges, objEdges, etaEnv, etaObj };
  }

  // ---------------------------------------------------------------- camera
  const cam = { yaw: 0, pitch: 0, zoom: 1 };
  function box() {
    const { W: iw, H: ih } = ds.meta;
    const s = Math.min(W / iw, H / ih);
    return { x: (W - iw * s) / 2, y: (H - ih * s) / 2, w: iw * s, h: ih * s, s };
  }
  function projector(bx) {
    const { K, y_flip, pivot } = ds.meta;
    const fx = K[0][0], fy = K[1][1], cx = K[0][2], cy = K[1][2];
    const [px, py, pz] = pivot;
    const cyw = Math.cos(cam.yaw), syw = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const out = { x: 0, y: 0, z: 0 };
    return (x, y, z) => {
      const rx = x - px, ry = y - py, rz = z - pz;
      const x1 = rx * cyw + rz * syw, z1 = -rx * syw + rz * cyw;
      const y2 = ry * cp - z1 * sp, z2 = ry * sp + z1 * cp;
      const tz = z2 + pz / cam.zoom;
      if (tz < 0.05) return null;
      out.x = bx.x + (fx * ((x1 + px) / tz) + cx) * bx.s;
      out.y = bx.y + (fy * (y_flip * (y2 + py) / tz) + cy) * bx.s;
      out.z = tz;
      return out;
    };
  }

  // ---------------------------------------------------------------- render
  function resize() {
    const r = canvas.getBoundingClientRect();
    // r is in screen pixels; Z is the large-screen page zoom (see style.css), used to keep
    // fixed-size strokes, points and labels in proportion with the zoomed page
    Z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--page-zoom')) || 1;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }

  // auto-cycle: video hold -> scan in -> scene hold (with orbit) -> scan out
  const CY = { hv: 2.6, sIn: 2.0, hs: 5.2, sOut: 2.0 };
  const CYT = CY.hv + CY.sIn + CY.hs + CY.sOut;
  function autoState(t) {
    let u = (t % CYT);
    if (u < CY.hv) return { w: -0.15, orbit: 0 };
    u -= CY.hv;
    if (u < CY.sIn) return { w: lerp(-0.15, 1.15, easeInOut(u / CY.sIn)), orbit: 0 };
    u -= CY.sIn;
    if (u < CY.hs) return { w: 1.15, orbit: u / CY.hs };
    u -= CY.hs;
    return { w: lerp(1.15, -0.15, easeInOut(u / CY.sOut)), orbit: 0 };
  }

  function frameIndex() {
    const { T, fps } = ds.meta;
    return clamp(Math.floor(video.currentTime * fps + 1e-3), 0, T - 1);
  }

  function draw(now) {
    if (!ds || !W) return;
    const f = frameIndex();
    if (f !== attFrame) { att = computeAttention(f); attFrame = f; updateHud(f); }

    // morph state
    let orbit = 0;
    if (mode === 'auto' && !dragging && now > manualUntil) {
      const s = autoState((now - cycleT0) / 1000);
      wipeTarget = s.w; orbit = s.orbit;
    } else if (mode === 'video') wipeTarget = -0.15;
    else if (mode === 'scene') { wipeTarget = 1.15; orbit = ((now - cycleT0) / 1000 % 9) / 9; }
    wipe = dragging ? wipeTarget : lerp(wipe, wipeTarget, 0.2);

    // while the scene is fully shown, swing the camera to reveal that it is 3D
    const o = Math.sin(Math.PI * orbit);
    cam.yaw = -0.5 * Math.sin(2 * Math.PI * orbit) * smooth(0, 0.25, o);
    cam.pitch = 0.2 * o * o;
    cam.zoom = 1 + 0.06 * o * o;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bx = box();
    const P = projector(bx);
    const wx = bx.x + wipe * bx.w;       // scan line in px
    const band = Math.max(26, bx.w * 0.05);

    // 1) video
    ctx.fillStyle = C.bg0; ctx.fillRect(0, 0, W, H);
    if (video.readyState >= 2) ctx.drawImage(video, bx.x, bx.y, bx.w, bx.h);

    // 2) scene backdrop sweeping over the video
    if (wipe > -0.1) {
      const g = ctx.createLinearGradient(wx - band, 0, wx + band, 0);
      g.addColorStop(0, 'rgba(7,11,20,0.94)'); g.addColorStop(1, 'rgba(7,11,20,0)');
      ctx.fillStyle = 'rgba(7,11,20,0.94)';
      ctx.fillRect(bx.x, bx.y, Math.max(0, wx - band - bx.x), bx.h);
      ctx.fillStyle = g; ctx.fillRect(wx - band, bx.y, band * 2, bx.h);
      // blueprint grid on the scene side
      ctx.save(); ctx.beginPath(); ctx.rect(bx.x, bx.y, Math.max(0, wx - bx.x), bx.h); ctx.clip();
      ctx.strokeStyle = 'rgba(94,234,212,0.05)'; ctx.lineWidth = 1;
      const step = bx.w / 24;
      for (let x = bx.x; x < bx.x + bx.w; x += step) { ctx.beginPath(); ctx.moveTo(x, bx.y); ctx.lineTo(x, bx.y + bx.h); ctx.stroke(); }
      for (let y = bx.y; y < bx.y + bx.h; y += step) { ctx.beginPath(); ctx.moveTo(bx.x, y); ctx.lineTo(bx.x + bx.w, y); ctx.stroke(); }
      ctx.restore();
    }

    // mix of a screen position: 1 = skeleton, 0 = video
    const mixAt = (sx, jit) => 1 - smooth(wx - band, wx + band, sx + jit * band * 0.7);
    const scanAt = (sx, jit) => Math.max(0, 1 - Math.abs(sx + jit * band * 0.5 - wx) / (band * 1.1));

    ctx.save(); ctx.beginPath(); ctx.rect(bx.x, bx.y, bx.w, bx.h); ctx.clip();

    const { meta, envXyz, objXyz, envRgb, objRgb, centers, radii, envJit, objJit, tracks } = ds;
    const { O, M, Ne, T } = meta;
    const ps = clamp(bx.w / Z / 900, 0.7, 1.6) * Z;

    // 3) trajectories (persistent surface points)
    const tail = 30;
    for (let oi = 0; oi < O; oi++) {
      const col = C.objTint[oi % 3];
      for (const p of tracks) {
        let prev = null, px = 0, py = 0;
        for (let g = Math.max(0, f - tail); g <= f; g++) {
          const i = ((g * O + oi) * M + p) * 3;
          const q = P(objXyz[i], objXyz[i + 1], objXyz[i + 2]);
          if (!q) { prev = null; continue; }
          if (prev) {
            const m = mixAt(q.x, 0);
            if (m > 0.02) {
              const fr = 1 - (f - g) / tail;
              ctx.strokeStyle = rgba(col, fr * fr * 0.55 * m);
              ctx.lineWidth = (0.6 + fr * 1.1) * ps;
              ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(q.x, q.y); ctx.stroke();
            }
          }
          prev = true; px = q.x; py = q.y;
        }
      }
    }

    // 4) environment points
    const { envAct, objEnv, objObj, envEdges, objEdges, etaEnv, etaObj } = att;
    if (!ds.ex || ds.ex.length !== Ne) { ds.ex = new Float32Array(Ne); ds.ey = new Float32Array(Ne); ds.ez = new Float32Array(Ne); }
    const ex = ds.ex, ey = ds.ey, ez = ds.ez;
    for (let q = 0; q < Ne; q++) {
      const p = P(envXyz[q * 3], envXyz[q * 3 + 1], envXyz[q * 3 + 2]);
      if (p) { ex[q] = p.x; ey[q] = p.y; ez[q] = p.z; } else ez[q] = -1;
    }
    for (let q = 0; q < Ne; q++) {
      if (ez[q] < 0) continue;
      const p = { x: ex[q], y: ey[q], z: ez[q] };
      const m = mixAt(p.x, envJit[q]), sc = scanAt(p.x, envJit[q]);
      const a = Math.max(m * 0.92, sc * 0.55);
      if (a < 0.02) continue;
      const act = envAct[q];
      let r = envRgb[q * 3], g = envRgb[q * 3 + 1], b = envRgb[q * 3 + 2];
      // keep a hint of the real colour, pulled toward a light slate so the geometry reads clearly
      r = lerp(r, 150, 0.55); g = lerp(g, 172, 0.55); b = lerp(b, 200, 0.55);
      if (act > 0.03) { const t = clamp(act * 1.2, 0, 1); r = lerp(r, C.env[0], t); g = lerp(g, C.env[1], t); b = lerp(b, C.env[2], t); }
      if (sc > 0) { r = lerp(r, 220, sc * 0.6); g = lerp(g, 255, sc * 0.6); b = lerp(b, 250, sc * 0.6); }
      const rad = (1.35 + act * 1.6 + sc * 1.2) * ps * clamp(2.6 / p.z, 0.7, 1.7);
      if (act > 0.15 && m > 0.3) { ctx.fillStyle = rgba(C.env, act * 0.22 * m); ctx.beginPath(); ctx.arc(p.x, p.y, rad * 3, 0, 6.283); ctx.fill(); }
      ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)})`;
      ctx.fillRect(p.x - rad, p.y - rad, rad * 2, rad * 2);
    }

    // 5) object surface points (depth sorted, back faces faded)
    const pts = [];
    for (let oi = 0; oi < O; oi++) {
      const b0 = (f * O + oi) * M * 3, c = (f * O + oi) * 3;
      for (let k = 0; k < M; k++) {
        const x = objXyz[b0 + k * 3], y = objXyz[b0 + k * 3 + 1], z = objXyz[b0 + k * 3 + 2];
        const p = P(x, y, z); if (!p) continue;
        const nx = x - centers[c], ny = y - centers[c + 1], nz = z - centers[c + 2];
        const facing = -(nx * x + ny * y + nz * z) / ((Math.hypot(nx, ny, nz) + 1e-6) * (Math.hypot(x, y, z) + 1e-6));
        pts.push({ x: p.x, y: p.y, z: p.z, oi, k, facing });
      }
    }
    pts.sort((u, v) => v.z - u.z);
    for (const d of pts) {
      const j = objJit[d.oi * M + d.k];
      const m = mixAt(d.x, j), sc = scanAt(d.x, j);
      const front = cam.yaw === 0 && cam.pitch === 0 ? smooth(-0.3, 0.3, d.facing) : smooth(-0.6, 0.4, d.facing);
      const eA = objEnv[d.oi * M + d.k], oA = objObj[d.oi * M + d.k];
      let a = Math.max(m, sc * 0.8) * lerp(0.22, 1, Math.max(front, Math.min(1, (eA + oA) * 1.5)));
      if (a < 0.02) continue;
      const ri = (d.oi * M + d.k) * 3;
      let r = objRgb[ri], g = objRgb[ri + 1], b = objRgb[ri + 2];
      const tint = C.objTint[d.oi % 3];
      r = lerp(r, tint[0], 0.25); g = lerp(g, tint[1], 0.25); b = lerp(b, tint[2], 0.25);
      if (oA > 0.04) { const t = clamp(oA, 0, 0.9); r = lerp(r, C.obj[0], t); g = lerp(g, C.obj[1], t); b = lerp(b, C.obj[2], t); }
      else if (eA > 0.04) { const t = clamp(eA * 0.9, 0, 0.8); r = lerp(r, C.env[0], t); g = lerp(g, C.env[1], t); b = lerp(b, C.env[2], t); }
      if (sc > 0) { r = lerp(r, 230, sc * 0.5); g = lerp(g, 255, sc * 0.5); b = lerp(b, 250, sc * 0.5); }
      const rad = (1.6 + Math.max(eA, oA) * 0.9 + sc) * ps * clamp(2.4 / d.z, 0.6, 1.8);
      if ((oA > 0.3 || eA > 0.35) && m > 0.3) {
        ctx.fillStyle = rgba(oA > eA ? C.obj : C.env, 0.25 * Math.max(oA, eA) * a);
        ctx.beginPath(); ctx.arc(d.x, d.y, rad * 2.6, 0, 6.283); ctx.fill();
      }
      ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(d.x, d.y, rad, 0, 6.283); ctx.fill();
    }

    // 6) local relations (edges)
    ctx.lineCap = 'round';
    for (let e = 0; e < envEdges.length; e += 4) {
      const oi = envEdges[e], p = envEdges[e + 1], q = envEdges[e + 2], w = envEdges[e + 3];
      const eff = w * etaEnv[oi]; if (eff < 0.03) continue;
      const i = ((f * O + oi) * M + p) * 3;
      const A = P(objXyz[i], objXyz[i + 1], objXyz[i + 2]); if (!A) continue;
      const ax = A.x, ay = A.y;
      const B = P(envXyz[q * 3], envXyz[q * 3 + 1], envXyz[q * 3 + 2]); if (!B) continue;
      const m = mixAt((ax + B.x) / 2, 0); if (m < 0.02) continue;
      ctx.strokeStyle = rgba(C.env, clamp(eff * 0.85, 0, 0.85) * m);
      ctx.lineWidth = (0.5 + 1.4 * eff) * ps;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(B.x, B.y); ctx.stroke();
    }
    for (let e = 0; e < objEdges.length; e += 5) {
      const i0 = objEdges[e], p = objEdges[e + 1], j0 = objEdges[e + 2], q = objEdges[e + 3], w = objEdges[e + 4];
      const eff = w * etaObj; if (eff < 0.03) continue;
      const a1 = ((f * O + i0) * M + p) * 3, b1 = ((f * O + j0) * M + q) * 3;
      const A = P(objXyz[a1], objXyz[a1 + 1], objXyz[a1 + 2]); if (!A) continue;
      const ax = A.x, ay = A.y;
      const B = P(objXyz[b1], objXyz[b1 + 1], objXyz[b1 + 2]); if (!B) continue;
      const m = mixAt((ax + B.x) / 2, 0); if (m < 0.02) continue;
      ctx.strokeStyle = rgba(C.obj, clamp(eff, 0, 0.95) * m);
      ctx.lineWidth = (0.6 + 1.8 * eff) * ps;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(B.x, B.y); ctx.stroke();
    }

    ctx.restore();

    // 8) scan line
    if (wipe > -0.05 && wipe < 1.05) {
      const g = ctx.createLinearGradient(wx - 22 * Z, 0, wx + 22 * Z, 0);
      g.addColorStop(0, rgba(C.scan, 0)); g.addColorStop(0.5, rgba(C.scan, 0.28)); g.addColorStop(1, rgba(C.scan, 0));
      ctx.fillStyle = g; ctx.fillRect(wx - 22 * Z, bx.y, 44 * Z, bx.h);
      ctx.fillStyle = rgba(C.scan, 0.95); ctx.fillRect(wx - 0.75 * Z, bx.y, 1.5 * Z, bx.h);
      // grip
      const gy = bx.y + bx.h / 2;
      ctx.fillStyle = 'rgba(7,11,20,0.85)'; ctx.strokeStyle = rgba(C.scan, 0.9); ctx.lineWidth = 1.5 * Z;
      ctx.beginPath(); ctx.arc(wx, gy, 14 * Z, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = rgba(C.scan, 1);
      ctx.beginPath(); ctx.moveTo(wx - 4 * Z, gy - 5 * Z); ctx.lineTo(wx - 9 * Z, gy); ctx.lineTo(wx - 4 * Z, gy + 5 * Z); ctx.fill();
      ctx.beginPath(); ctx.moveTo(wx + 4 * Z, gy - 5 * Z); ctx.lineTo(wx + 9 * Z, gy); ctx.lineTo(wx + 4 * Z, gy + 5 * Z); ctx.fill();
    }

    // 9) corner labels
    const sceneShare = clamp(wipe, 0, 1);
    const pad = Math.max(12 * Z, bx.w * 0.018);
    tag(bx.x + pad, bx.y + pad, 'SCENE', clamp(sceneShare * 3, 0, 1), 'left');
    tag(bx.x + bx.w - pad, bx.y + pad, 'VIDEO', clamp((1 - sceneShare) * 3, 0, 1), 'right');
  }

  function tag(x, y, t, a, align) {
    if (a < 0.02) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = `600 ${12 * Z}px "Space Grotesk", Inter, system-ui, sans-serif`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${2 * Z}px`;
    ctx.lineWidth = Z;
    const w = ctx.measureText(t).width + 22 * Z, h = 26 * Z;
    const x0 = align === 'left' ? x : x - w;
    ctx.fillStyle = 'rgba(7,11,20,0.6)';
    ctx.strokeStyle = align === 'left' ? rgba(C.scan, 0.5) : 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, y, w, h, 13 * Z) : ctx.rect(x0, y, w, h); ctx.fill(); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = align === 'left' ? rgba(C.scan, 1) : '#ffffff';
    ctx.fillText(t, x0 + 12 * Z, y + h / 2 + 0.5 * Z);
    ctx.restore();
  }

  function updateHud(f) {
    const e = Math.max(...att.etaEnv), o = att.etaObj;
    if (ui.etaEnv) ui.etaEnv.style.width = `${Math.round(e * 100)}%`;
    if (ui.etaObj) ui.etaObj.style.width = `${Math.round(o * 100)}%`;
    if (ui.etaEnvV) ui.etaEnvV.textContent = e.toFixed(2);
    if (ui.etaObjV) ui.etaObjV.textContent = o.toFixed(2);
    if (ui.frame) ui.frame.textContent = `t = ${(f / ds.meta.fps).toFixed(2)} s`;
    if (ui.phase) {
      let label = 'Free flight', cls = 'free';
      if (o > 0.1) { label = 'Object contact'; cls = 'obj'; }
      else if (e > 0.05) { label = 'Environment contact'; cls = 'env'; }
      ui.phase.textContent = label; ui.phase.dataset.state = cls;
    }
  }

  // ---------------------------------------------------------------- interaction
  function setMode(m) {
    mode = m;
    ui.modes.forEach(b => b.classList.toggle('active', b.dataset.mode === m));
    cycleT0 = performance.now();
    manualUntil = 0;
  }
  ui.modes.forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  ui.cases.forEach(b => b.addEventListener('click', () => {
    ui.cases.forEach(x => x.classList.toggle('active', x === b));
    loadCase(b.dataset.case);
  }));
  if (ui.play) ui.play.addEventListener('click', () => {
    paused = !paused;
    if (paused) video.pause(); else video.play().catch(() => {});
    ui.play.classList.toggle('paused', paused);
    ui.play.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  });

  const toWipe = (ev) => {
    if (!ds) return;
    const r = canvas.getBoundingClientRect(); const bx = box();
    wipeTarget = wipe = clamp((ev.clientX - r.left - bx.x) / bx.w, -0.15, 1.15);
  };
  canvas.addEventListener('pointerdown', (ev) => {
    dragging = true; canvas.setPointerCapture(ev.pointerId);
    if (mode !== 'auto') setMode('auto');
    toWipe(ev);
  });
  canvas.addEventListener('pointermove', (ev) => { if (dragging) toWipe(ev); });
  const release = () => {
    if (!dragging) return;
    dragging = false; manualUntil = performance.now() + 4000;
    // resume the cycle from the state closest to where the user left it
    cycleT0 = performance.now() + 4000 - (wipe > 0.5 ? (CY.hv + CY.sIn) : 0) * 1000;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // hold the manual position while the user is not dragging but in grace period
  const origDraw = draw;
  function frame(now) {
    if (visible) {
      if (!dragging && now < manualUntil) { /* keep wipe where the user put it */ wipeTarget = wipe; }
      origDraw(now);
    }
    requestAnimationFrame(frame);
  }

  new IntersectionObserver((ents) => {
    visible = ents[0].isIntersecting;
    if (!ds) return;
    if (visible && !paused) video.play().catch(() => {}); else video.pause();
  }, { threshold: 0.05 }).observe(canvas);

  window.addEventListener('resize', resize);
  resize();
  const first = document.querySelector('[data-case].active');
  loadCase(first ? first.dataset.case : '035_2obj_base');
  requestAnimationFrame(frame);
})();
