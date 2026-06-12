/* ============================================================
   Soft Canvas — Magic Paint v0.0
   ink.js  —  Ebru (paper marbling) simulation
   ============================================================
   Exports window.InkEffect = { start, stop, isEmpty, clearInk }

   SIMULATION APPROACH — velocity field + semi-Lagrangian advection:
     • velX / velY  — Float32Array grids, 1 cell per CELL px
     • inkCanvas    — permanent baked rings (advected by velocity)
     • advCanvas    — half-res scratch buffer for advection
     • livingDrops  — drops still growing, drawn fresh each frame

   NOTE: Advection runs at HALF resolution so the JS pixel loop
   stays under ~10 ms on mid-range devices. The 2× upscale back
   naturally smooths fluid motion. Advection is skipped when all
   velocities fall below VEL_THRESHOLD (~0.5 s after interaction).

   TAP  (< TAP_THRESHOLD px movement):
     – Bake any living drops NEAR this tap into inkCanvas, then
       inject a strong outward velocity burst that pushes those
       baked rings further out while the new bloom appears.
     – Animate a growing bloom (BLOOM_DURATION ms), then move it
       to livingDrops where it keeps growing asymptotically.
     – Drop radius: 30–60 px with hold duration, 2× for mouse.

   DRAG (≥ TAP_THRESHOLD px movement):
     – Inject gaussian directional velocity only — no colour added.

   LIVING DROPS grow by up to GROWTH_RANGE px over ~GROWTH_TAU ms
   (asymptotic). They are drawn on the main canvas each frame
   (oldest first so newest is always on top). When a new tap lands
   nearby they bake to inkCanvas and the velocity field pushes
   them outward, creating nested coloured rings.

   ZONE-AWARE ADVECTION: within live/baked drop zones, advection
   can create holes so baked rings actually move outward. Outside
   zones the "preserve current" rule prevents drag from erasing ink.

   COLOUR CYCLE: red → orange → yellow → green → blue → purple,
   advances when all fingers lift, resets on mode switch.
   ============================================================ */

'use strict';

(function () {

// ── DOM ───────────────────────────────────────────────────────
const canvas      = document.getElementById('canvas');
const ctx         = canvas.getContext('2d');
const clearBtn    = document.getElementById('clearBtn');
const statusLabel = document.getElementById('statusLabel');

// ── Colour palette ────────────────────────────────────────────
const COLORS = [
  { hue: 0   },   // red
  { hue: 28  },   // orange
  { hue: 54  },   // yellow
  { hue: 130 },   // green
  { hue: 220 },   // blue
  { hue: 280 },   // purple
];

// ── Constants ─────────────────────────────────────────────────
const CELL           = 8;      // px per velocity-grid cell
const TAP_THRESHOLD  = 8;      // px — beyond this, treat as drag
const DROP_MIN_R     = 30;     // px minimum bloom radius
const DROP_MAX_R     = 60;     // px maximum bloom radius (full hold)
const DROP_HOLD_MS   = 1200;   // ms to reach DROP_MAX_R
const BLOOM_DURATION = 800;    // ms for bloom grow animation
const GROWTH_RATE    = 8;      // px/s — unbounded linear growth after bloom
const BAKE_RANGE     = 120;    // px — bake living drops within this extra radius of new tap
const BAKE_ZONE_TTL  = 1400;   // ms — how long a baked zone stays permeable to advection
const DROP_VEL_STR   = 20;     // outward velocity magnitude on drop/tap
const DRAG_SIGMA_PX  = 4;      // gaussian sigma for drag influence (thin stylus)
const DRAG_VEL_MAX   = 14;     // max injected drag velocity per frame
const VEL_DECAY      = 0.92;   // velocity multiplier per frame
const VEL_THRESHOLD  = 0.05;   // skip advection below this max velocity
const MILK_BG        = '#edf2fb';

// ── Offscreen buffers ──────────────────────────────────────────
const inkCanvas = document.createElement('canvas');
const inkCtx    = inkCanvas.getContext('2d', { willReadFrequently: true });

// Half-res advection scratch canvas (see file header)
const advCanvas = document.createElement('canvas');
const advCtx    = advCanvas.getContext('2d', { willReadFrequently: true });

// ── Velocity field ────────────────────────────────────────────
let velW = 1, velH = 1;
let velX = new Float32Array(1);
let velY = new Float32Array(1);

function initVelField() {
  velW = Math.ceil(canvas.width  / CELL);
  velH = Math.ceil(canvas.height / CELL);
  velX = new Float32Array(velW * velH);
  velY = new Float32Array(velW * velH);
}

// ── Effect state ──────────────────────────────────────────────
let colorIndex = 0;
let rafId      = null;
let hasInk     = false;
let anyVel     = false;

// Animated blooms: { x, y, hue, maxRadius, startMs }
const blooms = [];

// Living drops — grow after bloom completes: oldest first (drawn in order → z-order)
// { x, y, hue, initialRadius, currentRadius, growthStartMs }
const livingDrops = [];

// Baked zones — recently-baked drop areas, kept permeable so velocity pushes rings out
// { cx, cy, radius, expiresAt }
const bakedZones = [];

// Active pointers: { x, y, startX, startY, downMs, distFromStart, isDrag, hue, pointerType }
const ptrs = {};

// ── Growth function ───────────────────────────────────────────
function growthRadius(drop, now) {
  const age = now - drop.growthStartMs;
  return drop.initialRadius + GROWTH_RATE * age / 1000;
}

// ── Buffer resize (preserves ink across canvas resize) ─────────
function resizeBuffers() {
  const tmp = document.createElement('canvas');
  tmp.width  = inkCanvas.width  || 1;
  tmp.height = inkCanvas.height || 1;
  tmp.getContext('2d').drawImage(inkCanvas, 0, 0);

  inkCanvas.width  = canvas.width;
  inkCanvas.height = canvas.height;
  advCanvas.width  = Math.max(1, Math.ceil(canvas.width  / 2));
  advCanvas.height = Math.max(1, Math.ceil(canvas.height / 2));

  if (hasInk) inkCtx.drawImage(tmp, 0, 0);
  initVelField();
}

// ── Velocity grid: bilinear sample ────────────────────────────
function sampleVel(field, gx, gy) {
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const x1 = x0 + 1,         y1 = y0 + 1;
  const tx  = gx - x0,       ty = gy - y0;

  function get(x, y) {
    if (x < 0 || x >= velW || y < 0 || y >= velH) return 0;
    return field[y * velW + x];
  }

  return get(x0,y0)*(1-tx)*(1-ty) + get(x1,y0)*tx*(1-ty)
       + get(x0,y1)*(1-tx)*ty     + get(x1,y1)*tx*ty;
}

// ── Velocity injection: tap drop ─────────────────────────────
// Extended range (2× bloomRadius) so the burst reaches existing rings.
function injectDropVelocity(cx, cy, bloomRadius) {
  const r = bloomRadius * 2 + 20;
  for (let gy = 0; gy < velH; gy++) {
    for (let gx = 0; gx < velW; gx++) {
      const wx = gx * CELL + CELL * 0.5;
      const wy = gy * CELL + CELL * 0.5;
      const dx = wx - cx, dy = wy - cy;
      const d  = Math.sqrt(dx * dx + dy * dy);
      if (d < 1 || d > r) continue;
      const t   = 1 - d / r;
      const mag = DROP_VEL_STR * t * t;
      velX[gy * velW + gx] += (dx / d) * mag;
      velY[gy * velW + gx] += (dy / d) * mag;
    }
  }
  anyVel = true;
}

// ── Velocity injection: drag stylus (gaussian corridor) ───────
function injectDragVelocity(fromX, fromY, toX, toY, speed) {
  const dx  = toX - fromX, dy = toY - fromY;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.5) return;

  const dirX  = dx / len, dirY = dy / len;
  const str   = Math.min(speed * 0.6, DRAG_VEL_MAX);
  const sigSq = DRAG_SIGMA_PX * DRAG_SIGMA_PX * 2;
  const pad   = Math.ceil(DRAG_SIGMA_PX * 3 / CELL);

  const gxMin = Math.max(0,        Math.floor(Math.min(fromX, toX) / CELL) - pad);
  const gyMin = Math.max(0,        Math.floor(Math.min(fromY, toY) / CELL) - pad);
  const gxMax = Math.min(velW - 1, Math.ceil(Math.max(fromX, toX)  / CELL) + pad);
  const gyMax = Math.min(velH - 1, Math.ceil(Math.max(fromY, toY)  / CELL) + pad);

  for (let gy = gyMin; gy <= gyMax; gy++) {
    for (let gx = gxMin; gx <= gxMax; gx++) {
      const wx   = gx * CELL + CELL * 0.5;
      const wy   = gy * CELL + CELL * 0.5;
      const relX = wx - fromX, relY = wy - fromY;
      const along = relX * dirX + relY * dirY;
      const perpX = relX - along * dirX;
      const perpY = relY - along * dirY;
      const perpD = Math.sqrt(perpX * perpX + perpY * perpY);

      if (along < -DRAG_SIGMA_PX || along > len + DRAG_SIGMA_PX) continue;

      const w = Math.exp(-(perpD * perpD) / sigSq);
      if (w < 0.01) continue;

      velX[gy * velW + gx] += dirX * str * w;
      velY[gy * velW + gx] += dirY * str * w;
    }
  }
  anyVel = true;
}

// ── Zone mask: build a grid-resolution bitmap of permeable areas ─
// Inside a zone, advection may create holes (ink can move outward).
// Outside, "preserve current" prevents drag from erasing ink.
function buildZoneMask(now) {
  // Expire stale baked zones
  for (let i = bakedZones.length - 1; i >= 0; i--) {
    if (now > bakedZones[i].expiresAt) bakedZones.splice(i, 1);
  }

  const allZones = livingDrops.map(d => ({ cx: d.x, cy: d.y, r: d.currentRadius }))
    .concat(bakedZones.map(z => ({ cx: z.cx, cy: z.cy, r: z.radius })));

  if (allZones.length === 0) return null;

  const mask = new Uint8Array(velW * velH);
  for (const z of allZones) {
    const gxC = z.cx / CELL, gyC = z.cy / CELL;
    const gR  = (z.r + CELL * 2) / CELL;
    const gxMin = Math.max(0,        Math.floor(gxC - gR));
    const gyMin = Math.max(0,        Math.floor(gyC - gR));
    const gxMax = Math.min(velW - 1, Math.ceil(gxC  + gR));
    const gyMax = Math.min(velH - 1, Math.ceil(gyC  + gR));
    for (let gy = gyMin; gy <= gyMax; gy++) {
      for (let gx = gxMin; gx <= gxMax; gx++) {
        const ddx = gx - gxC, ddy = gy - gyC;
        if (ddx * ddx + ddy * ddy < gR * gR) mask[gy * velW + gx] = 1;
      }
    }
  }
  return mask;
}

// ── Semi-Lagrangian advection at half resolution ───────────────
// (See file header for performance and zone-rule rationale.)
function advectInk(zoneMask) {
  const hw = advCanvas.width;
  const hh = advCanvas.height;

  advCtx.clearRect(0, 0, hw, hh);
  advCtx.drawImage(inkCanvas, 0, 0, hw, hh);

  const img = advCtx.getImageData(0, 0, hw, hh);
  const src = img.data;
  const dst = new Uint8ClampedArray(src.length);

  for (let hy = 0; hy < hh; hy++) {
    for (let hx = 0; hx < hw; hx++) {
      const fx = hx * 2 + 1;
      const fy = hy * 2 + 1;
      const vx = sampleVel(velX, fx / CELL, fy / CELL);
      const vy = sampleVel(velY, fx / CELL, fy / CELL);

      const sx = Math.round(hx - vx * 0.5);
      const sy = Math.round(hy - vy * 0.5);

      const dstI = (hy * hw + hx) * 4;
      const curI = dstI;

      // Is this pixel inside a permeable zone?
      const gxI   = Math.max(0, Math.min(velW - 1, Math.floor(fx / CELL)));
      const gyI   = Math.max(0, Math.min(velH - 1, Math.floor(fy / CELL)));
      const inZone = zoneMask ? zoneMask[gyI * velW + gxI] === 1 : false;

      if (sx >= 0 && sx < hw && sy >= 0 && sy < hh) {
        const srcI = (sy * hw + sx) * 4;
        const srcA = src[srcI + 3];
        if (srcA > 4 || inZone) {
          // Source has ink, OR we're in a drop zone (holes allowed for ring motion)
          dst[dstI]   = src[srcI];
          dst[dstI+1] = src[srcI+1];
          dst[dstI+2] = src[srcI+2];
          dst[dstI+3] = srcA;
        } else {
          // Outside zone, transparent source — preserve existing ink (no drag erasure)
          dst[dstI]   = src[curI];
          dst[dstI+1] = src[curI+1];
          dst[dstI+2] = src[curI+2];
          dst[dstI+3] = src[curI+3];
        }
      } else {
        dst[dstI]   = src[curI];
        dst[dstI+1] = src[curI+1];
        dst[dstI+2] = src[curI+2];
        dst[dstI+3] = src[curI+3];
      }
    }
  }

  advCtx.putImageData(new ImageData(dst, hw, hh), 0, 0);
  inkCtx.clearRect(0, 0, canvas.width, canvas.height);
  inkCtx.drawImage(advCanvas, 0, 0, canvas.width, canvas.height);
}

// ── Three-zone bloom gradient ─────────────────────────────────
// Zone 1 — Dense core:      0 – 30% radius, opacity 0.88-0.95
// Zone 2 — Diffuse ring:   30 – 75% radius, opacity 0.18-0.28
// Zone 3 — Feathered edge: 75 – 100% radius, fades to 0
function paintBloom(targetCtx, x, y, hue, radius) {
  if (radius < 1) return;
  const g = targetCtx.createRadialGradient(x, y, 0, x, y, radius);

  g.addColorStop(0.00, `hsla(${hue}, 100%, 33%, 0.95)`); // Zone 1 centre
  g.addColorStop(0.28, `hsla(${hue}, 100%, 37%, 0.88)`); // Zone 1 edge
  g.addColorStop(0.30, `hsla(${hue}, 100%, 42%, 0.28)`); // ← sharp break
  g.addColorStop(0.52, `hsla(${hue}, 100%, 45%, 0.20)`); // Zone 2 mid
  g.addColorStop(0.75, `hsla(${hue}, 100%, 48%, 0.14)`); // Zone 2 outer
  g.addColorStop(0.88, `hsla(${hue}, 100%, 50%, 0.06)`); // Zone 3 start
  g.addColorStop(1.00, `hsla(${hue}, 100%, 50%, 0.00)`); // Zone 3 edge

  targetCtx.save();
  targetCtx.fillStyle = g;
  targetCtx.beginPath();
  targetCtx.arc(x, y, radius, 0, Math.PI * 2);
  targetCtx.fill();
  targetCtx.restore();
}

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

// ── Render loop ───────────────────────────────────────────────
function tick() {
  const now = performance.now();

  // 1 — Update living drop radii (before zone mask so sizes are current)
  for (const d of livingDrops) {
    d.currentRadius = growthRadius(d, now);
  }

  // 1b — Detect overlapping living drops: bake the older one so the newer displaces it.
  // Same mechanic as a tap: bake → erase newer's footprint → velocity burst.
  {
    let changed = true;
    while (changed) {
      changed = false;
      outer: for (let j = 1; j < livingDrops.length; j++) {
        const newer = livingDrops[j];
        for (let i = 0; i < j; i++) {
          const older = livingDrops[i];
          const ddx = newer.x - older.x, ddy = newer.y - older.y;
          if (Math.sqrt(ddx*ddx + ddy*ddy) < newer.currentRadius + older.currentRadius) {
            paintBloom(inkCtx, older.x, older.y, older.hue, older.currentRadius);
            inkCtx.save();
            inkCtx.globalCompositeOperation = 'destination-out';
            inkCtx.beginPath();
            inkCtx.arc(newer.x, newer.y, newer.currentRadius, 0, Math.PI * 2);
            inkCtx.fillStyle = '#000';
            inkCtx.fill();
            inkCtx.restore();
            bakedZones.push({
              cx: older.x, cy: older.y,
              radius: older.currentRadius + newer.currentRadius + 20,
              expiresAt: now + BAKE_ZONE_TTL,
            });
            injectDropVelocity(newer.x, newer.y, newer.currentRadius);
            hasInk = true;
            livingDrops.splice(i, 1);
            changed = true;
            break outer;
          }
        }
      }
    }
  }

  // 2 — Decay velocity; build zone mask; advect inkCanvas; move living drops
  if (anyVel) {
    let maxV = 0;
    for (let i = 0; i < velX.length; i++) {
      velX[i] *= VEL_DECAY;
      velY[i] *= VEL_DECAY;
      const ax = Math.abs(velX[i]), ay = Math.abs(velY[i]);
      if (ax > maxV) maxV = ax;
      if (ay > maxV) maxV = ay;
    }
    if (maxV > VEL_THRESHOLD) {
      advectInk(buildZoneMask(now));
      // Drag and velocity bursts move living drops — sample field at each drop centre
      for (const d of livingDrops) {
        d.x += sampleVel(velX, d.x / CELL, d.y / CELL);
        d.y += sampleVel(velY, d.x / CELL, d.y / CELL);
      }
    } else {
      anyVel = false;
    }
  }

  // 3 — Composite: milk → baked rings → living drops (oldest first) → blooms
  ctx.fillStyle = MILK_BG;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (hasInk) ctx.drawImage(inkCanvas, 0, 0);

  // Living drops: oldest drawn first so newest is on top
  for (const d of livingDrops) {
    paintBloom(ctx, d.x, d.y, d.hue, d.currentRadius);
  }

  // Active bloom animations (on top of everything)
  let bi = 0;
  while (bi < blooms.length) {
    const b = blooms[bi];
    const t = Math.min(1, (now - b.startMs) / BLOOM_DURATION);
    const r = DROP_MIN_R + (b.maxRadius - DROP_MIN_R) * easeOutCubic(t);

    if (t >= 1) {
      // Bloom complete → add to livingDrops as a growing drop (not baked yet)
      livingDrops.push({
        x: b.x, y: b.y, hue: b.hue,
        initialRadius: b.maxRadius,
        currentRadius: b.maxRadius,
        growthStartMs: now,
      });
      blooms.splice(bi, 1);
    } else {
      paintBloom(ctx, b.x, b.y, b.hue, r);
      bi++;
    }
  }

  rafId = requestAnimationFrame(tick);
}

// ── Pointer events ─────────────────────────────────────────────
function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function onPointerDown(e) {
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  const p   = pointerPos(e);
  const hue = COLORS[colorIndex].hue;
  ptrs[e.pointerId] = {
    x: p.x, y: p.y,
    startX: p.x, startY: p.y,
    prevX: p.x, prevY: p.y,
    downMs: performance.now(),
    distFromStart: 0,
    isDrag: false,
    hue,
    pointerType: e.pointerType,
  };
}

function onPointerMove(e) {
  e.preventDefault();
  const ptr = ptrs[e.pointerId];
  if (!ptr) return;

  const p   = pointerPos(e);
  const dx  = p.x - ptr.startX;
  const dy  = p.y - ptr.startY;
  ptr.distFromStart = Math.sqrt(dx * dx + dy * dy);
  if (ptr.distFromStart >= TAP_THRESHOLD) ptr.isDrag = true;

  if (ptr.isDrag) {
    const segDX = p.x - ptr.x, segDY = p.y - ptr.y;
    const speed = Math.sqrt(segDX * segDX + segDY * segDY);
    injectDragVelocity(ptr.x, ptr.y, p.x, p.y, speed);
  }

  ptr.prevX = ptr.x;
  ptr.prevY = ptr.y;
  ptr.x     = p.x;
  ptr.y     = p.y;
}

function onPointerUp(e) {
  e.preventDefault();
  const ptr = ptrs[e.pointerId];
  if (ptr && !ptr.isDrag) {
    const holdMs    = performance.now() - ptr.downMs;
    const t         = Math.min(1, holdMs / DROP_HOLD_MS);
    const sizeScale = ptr.pointerType === 'mouse' ? 2 : 1;
    const maxRadius = (DROP_MIN_R + (DROP_MAX_R - DROP_MIN_R) * t) * sizeScale;

    // Bake any living drops overlapping the new tap into inkCanvas (oldest first so
    // newest paints on top), then push them outward with a velocity burst so the new
    // colour appears in the centre and old colours form rings around it.
    const influenceR = maxRadius + BAKE_RANGE;
    const toBake = [], toKeep = [];
    for (const d of livingDrops) {
      const ddx = ptr.x - d.x, ddy = ptr.y - d.y;
      if (Math.sqrt(ddx*ddx + ddy*ddy) < influenceR + d.currentRadius) {
        toBake.push(d);
      } else {
        toKeep.push(d);
      }
    }
    for (const d of toBake) {
      paintBloom(inkCtx, d.x, d.y, d.hue, d.currentRadius);
      bakedZones.push({
        cx: d.x, cy: d.y,
        radius: d.currentRadius + maxRadius + 20,
        expiresAt: performance.now() + BAKE_ZONE_TTL,
      });
    }
    if (toBake.length > 0) hasInk = true;
    livingDrops.length = 0;
    toKeep.forEach(d => livingDrops.push(d));

    // Erase the new bloom's footprint so it appears on clean milk — no overlap.
    // Existing ink outside this circle gets pushed outward by the velocity burst below.
    inkCtx.save();
    inkCtx.globalCompositeOperation = 'destination-out';
    inkCtx.beginPath();
    inkCtx.arc(ptr.x, ptr.y, maxRadius, 0, Math.PI * 2);
    inkCtx.fillStyle = '#000';
    inkCtx.fill();
    inkCtx.restore();

    // Always open a permeable zone here so pre-existing baked ink can be displaced
    bakedZones.push({
      cx: ptr.x, cy: ptr.y,
      radius: maxRadius * 2 + BAKE_RANGE,
      expiresAt: performance.now() + BAKE_ZONE_TTL,
    });

    // Velocity burst — pushes baked rings outward before new bloom fills centre
    injectDropVelocity(ptr.x, ptr.y, maxRadius);
    blooms.push({ x: ptr.x, y: ptr.y, hue: ptr.hue, maxRadius, startMs: performance.now() });
  }
  delete ptrs[e.pointerId];

  if (Object.keys(ptrs).length === 0) {
    colorIndex = (colorIndex + 1) % COLORS.length;
  }
}

function onPointerCancel(e) { delete ptrs[e.pointerId]; }

// ── Clear ─────────────────────────────────────────────────────
function clearInk() {
  inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  velX.fill(0);
  velY.fill(0);
  blooms.length      = 0;
  livingDrops.length = 0;
  bakedZones.length  = 0;
  hasInk = false;
  anyVel = false;
}

function onClearBtn() {
  clearInk();
  for (const id in ptrs) delete ptrs[id];
}

// ── Public API ────────────────────────────────────────────────
function start() {
  colorIndex = 0;
  for (const id in ptrs) delete ptrs[id];
  blooms.length      = 0;
  livingDrops.length = 0;
  bakedZones.length  = 0;

  resizeBuffers();
  clearInk();

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (statusLabel) statusLabel.textContent = 'drawing';

  canvas.addEventListener('pointerdown',   onPointerDown);
  canvas.addEventListener('pointermove',   onPointerMove);
  canvas.addEventListener('pointerup',     onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  clearBtn.addEventListener('click', onClearBtn);

  rafId = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(rafId);
  rafId = null;

  canvas.removeEventListener('pointerdown',   onPointerDown);
  canvas.removeEventListener('pointermove',   onPointerMove);
  canvas.removeEventListener('pointerup',     onPointerUp);
  canvas.removeEventListener('pointercancel', onPointerCancel);
  clearBtn.removeEventListener('click', onClearBtn);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function isEmpty() {
  return !hasInk &&
         blooms.length      === 0 &&
         livingDrops.length === 0 &&
         Object.keys(ptrs).length === 0;
}

window.InkEffect = { start, stop, isEmpty, clearInk };

})();
