/* ============================================================
   Soft Canvas — Magic Paint v0.0
   particles.js  —  Rainbow Stars effect
   ============================================================

   COLOR CYCLE (advances each time ALL fingers lift):
     red → orange → yellow → green → blue → purple → repeat

   SIMULTANEOUS TOUCHES all share the same current color.

   PAUSE / PLAY freezes all live particles in place; they
   resume fading and drifting when play is pressed again.

   CLEAR wipes all particles instantly.
   ============================================================ */

'use strict';

// ── Canvas setup ──────────────────────────────────────────────
const canvas = document.getElementById('canvas');
const ctx    = canvas.getContext('2d');

function resize() {
  // Keep logical pixel size matched to display size
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
}
resize();
window.addEventListener('resize', resize);


// ── Color palette ─────────────────────────────────────────────
//    Each entry has a human name and an HSL hue value (0–360).
const COLORS = [
  { name: 'red',    hue: 0   },
  { name: 'orange', hue: 28  },
  { name: 'yellow', hue: 54  },
  { name: 'green',  hue: 130 },
  { name: 'blue',   hue: 220 },
  { name: 'purple', hue: 280 },
];

let colorIndex = 0;   // which color slot is currently active


// ── App state ─────────────────────────────────────────────────
let paused    = false;
let particles = [];

// Map of pointerId → { x, y, hue, pressure, lastEmitX, lastEmitY }
const activePointers = {};


// ── Particle factory ──────────────────────────────────────────
/**
 * Spawn one star particle at (x, y) using the given hue.
 */
function createParticle(x, y, hue, pressure = 0) {
  const speed = (1.2 + Math.random() * 2.2) * 0.7;
  const angle = Math.random() * Math.PI * 2;

  const basePressure = Math.max(0, Math.min(1, pressure));
  const size = 8 + basePressure * 192;   // 0 → 8 px, 1 → 200 px

  return {
    x, y,
    vx:       Math.cos(angle) * speed,
    vy:       Math.sin(angle) * speed - 0.5,  // slight upward bias
    hue,
    size,
    life:     1.0,                             // 1.0 = fully alive
    decay:    (0.3 + Math.random() * 0.06) / size,  // larger stars fade slower (size=100 → ~5 s at 60 fps)
    rotation: Math.random() * Math.PI * 2,
    spin:     (Math.random() - 0.5) * 0.045,
    frozen:   false,                           // true while paused
  };
}


// ── Emit helper ───────────────────────────────────────────────
/**
 * Emit a small burst of stars for the pointer identified by id.
 * Called both on pointerdown and on the continuous emit interval.
 */
const MOVE_THRESHOLD = 16;  // px — must move this far before emitting again

function emitForPointer(id) {
  const ptr = activePointers[id];
  if (!ptr) return;

  const dx = ptr.x - ptr.lastEmitX;
  const dy = ptr.y - ptr.lastEmitY;
  if (dx * dx + dy * dy < MOVE_THRESHOLD * MOVE_THRESHOLD) return;

  ptr.lastEmitX = ptr.x;
  ptr.lastEmitY = ptr.y;

  const count = 2 + Math.floor(Math.random() * 2);   // 2–3 stars per tick
  for (let i = 0; i < count; i++) {
    const jx = ptr.x + (Math.random() - 0.5) * 8;
    const jy = ptr.y + (Math.random() - 0.5) * 8;
    particles.push(createParticle(jx, jy, ptr.hue, ptr.pressure));
  }
}

// Continuous emission while finger is held down (every 40 ms)
const emitInterval = setInterval(() => {
  for (const id in activePointers) {
    emitForPointer(id);
  }
}, 40);


// ── Star shape drawing ────────────────────────────────────────
/**
 * Trace a 5-pointed star path centred at (cx, cy).
 * @param {number} r        outer radius
 * @param {number} points   number of points (5 for classic star)
 * @param {number} rotation angle offset in radians
 */
function traceStar(cx, cy, r, points, rotation) {
  const inner = r * 0.42;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = rotation + (i * Math.PI) / points;
    const rad   = (i % 2 === 0) ? r : inner;
    const x     = cx + Math.cos(angle) * rad;
    const y     = cy + Math.sin(angle) * rad;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath();
}


// ── Render & physics loop ─────────────────────────────────────
function tick() {
  // Semi-transparent fill creates the motion-trail fade effect
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const alive = [];

  for (const p of particles) {
    // Physics — skip if frozen (paused)
    if (!paused && !p.frozen) {
      p.x  += p.vx;
      p.y  += p.vy;
      p.vy += 0.04;      // gravity
      p.vx *= 0.985;     // air resistance
      p.rotation += p.spin;
      p.life -= p.decay;
    }

    if (p.life <= 0) continue;  // particle is dead, drop it

    // Draw star
    const lightness = 65 + (1 - p.life) * 15;  // brightens slightly as it fades
    ctx.globalAlpha = Math.min(p.life * 1.4, 1);
    ctx.fillStyle   = `hsl(${p.hue}, 100%, ${lightness}%)`;
    ctx.shadowColor = `hsl(${p.hue}, 100%, 80%)`;
    ctx.shadowBlur  = 8;

    traceStar(p.x, p.y, p.size * p.life, 5, p.rotation);
    ctx.fill();

    alive.push(p);
  }

  // Reset draw state
  ctx.globalAlpha = 1;
  ctx.shadowBlur  = 0;

  // Replace particle array with only the living particles
  particles = alive;

  requestAnimationFrame(tick);
}

tick();


// ── Pointer events ────────────────────────────────────────────

function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);

  const pos = pointerPos(e);
  const hue = COLORS[colorIndex].hue;

  // Randomise pressure for mouse input so size varies each click (testing aid)
  const pressure = e.pointerType === 'mouse' ? Math.random() : e.pressure;
  activePointers[e.pointerId] = { x: pos.x, y: pos.y, hue, pressure, pointerType: e.pointerType,
                                   lastEmitX: pos.x - MOVE_THRESHOLD, lastEmitY: pos.y };
  updateColorDot(hue);
  emitForPointer(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  e.preventDefault();
  if (!activePointers[e.pointerId]) return;

  const pos = pointerPos(e);
  activePointers[e.pointerId].x = pos.x;
  activePointers[e.pointerId].y = pos.y;
  activePointers[e.pointerId].pressure = e.pressure;
  // Continuous emission is handled by emitInterval above;
  // no need to emit here too (avoids double-rate on fast moves).
});

canvas.addEventListener('pointerup', (e) => {
  e.preventDefault();
  delete activePointers[e.pointerId];

  // Advance color only when every finger has lifted
  if (Object.keys(activePointers).length === 0) {
    colorIndex = (colorIndex + 1) % COLORS.length;
    updateColorDot(COLORS[colorIndex].hue);
  }
});

canvas.addEventListener('pointercancel', (e) => {
  delete activePointers[e.pointerId];
});


// ── UI controls ───────────────────────────────────────────────
const playBtn     = document.getElementById('playBtn');
const clearBtn    = document.getElementById('clearBtn');
const colorDot    = document.getElementById('colorDot');
const statusLabel = document.getElementById('statusLabel');

function updateColorDot(hue) {
  colorDot.style.background = `hsl(${hue}, 100%, 65%)`;
}

playBtn.addEventListener('click', () => {
  paused = !paused;

  if (paused) {
    // Freeze all currently live particles
    particles.forEach(p => { p.frozen = true; });
    playBtn.textContent  = '▶';
    playBtn.setAttribute('aria-label', 'Play particles');
    statusLabel.textContent = 'paused';
  } else {
    // Unfreeze — particles resume from where they stopped
    particles.forEach(p => { p.frozen = false; });
    playBtn.innerHTML    = '&#9646;&#9646;';
    playBtn.setAttribute('aria-label', 'Pause particles');
    statusLabel.textContent = 'playing';
  }
});

clearBtn.addEventListener('click', () => {
  particles = [];
});

// Initialise the color dot to the first color
updateColorDot(COLORS[colorIndex].hue);
