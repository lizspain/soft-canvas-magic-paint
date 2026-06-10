/* ============================================================
   Soft Canvas — Magic Paint v0.0
   particles.js  —  Rainbow Stars effect
   ============================================================
   Exports window.StarsEffect = { start, stop, isEmpty }
   ============================================================ */

'use strict';

(function () {

// ── Shared DOM (safe to grab at parse time — elements exist) ──
const canvas      = document.getElementById('canvas');
const ctx         = canvas.getContext('2d');
const playBtn     = document.getElementById('playBtn');
const clearBtn    = document.getElementById('clearBtn');
const statusLabel = document.getElementById('statusLabel');

// ── Color palette ─────────────────────────────────────────────
const COLORS = [
  { name: 'red',    hue: 0   },
  { name: 'orange', hue: 28  },
  { name: 'yellow', hue: 54  },
  { name: 'green',  hue: 130 },
  { name: 'blue',   hue: 220 },
  { name: 'purple', hue: 280 },
];

// ── Effect state ──────────────────────────────────────────────
let colorIndex    = 0;
let paused        = false;
let particles     = [];
let rafId         = null;
let emitIntervalId = null;

// Map of pointerId → { x, y, hue, pressure, lastEmitX, lastEmitY }
const activePointers = {};

// ── Particle factory ──────────────────────────────────────────
const MOVE_THRESHOLD = 16;

function createParticle(x, y, hue, pressure) {
  const speed        = (1.2 + Math.random() * 2.2) * 0.7;
  const angle        = Math.random() * Math.PI * 2;
  const basePressure = Math.max(0, Math.min(1, pressure));
  const size         = 8 + basePressure * 192;

  return {
    x, y,
    vx:       Math.cos(angle) * speed,
    vy:       Math.sin(angle) * speed - 0.5,
    hue,
    size,
    life:     1.0,
    decay:    (0.3 + Math.random() * 0.06) / size,
    rotation: Math.random() * Math.PI * 2,
    spin:     (Math.random() - 0.5) * 0.045,
    frozen:   false,
  };
}

// ── Emit helper ───────────────────────────────────────────────
function emitForPointer(id) {
  const ptr = activePointers[id];
  if (!ptr) return;

  const dx = ptr.x - ptr.lastEmitX;
  const dy = ptr.y - ptr.lastEmitY;
  if (dx * dx + dy * dy < MOVE_THRESHOLD * MOVE_THRESHOLD) return;

  ptr.lastEmitX = ptr.x;
  ptr.lastEmitY = ptr.y;

  const count = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < count; i++) {
    const jx = ptr.x + (Math.random() - 0.5) * 8;
    const jy = ptr.y + (Math.random() - 0.5) * 8;
    particles.push(createParticle(jx, jy, ptr.hue, ptr.pressure));
  }
}

// ── Star shape ────────────────────────────────────────────────
function traceStar(cx, cy, r, points, rotation) {
  const inner = r * 0.42;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = rotation + (i * Math.PI) / points;
    const rad   = (i % 2 === 0) ? r : inner;
    ctx.lineTo(cx + Math.cos(angle) * rad, cy + Math.sin(angle) * rad);
  }
  ctx.closePath();
}

// ── Render loop ───────────────────────────────────────────────
function tick() {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const alive = [];
  for (const p of particles) {
    if (!paused && !p.frozen) {
      p.x  += p.vx;
      p.y  += p.vy;
      p.vy += 0.04;
      p.vx *= 0.985;
      p.rotation += p.spin;
      p.life -= p.decay;
    }
    if (p.life <= 0) continue;

    const lightness = 65 + (1 - p.life) * 15;
    ctx.globalAlpha = Math.min(p.life * 1.4, 1);
    ctx.fillStyle   = `hsl(${p.hue}, 100%, ${lightness}%)`;
    ctx.shadowColor = `hsl(${p.hue}, 100%, 80%)`;
    ctx.shadowBlur  = 8;
    traceStar(p.x, p.y, p.size * p.life, 5, p.rotation);
    ctx.fill();
    alive.push(p);
  }

  ctx.globalAlpha = 1;
  ctx.shadowBlur  = 0;
  particles = alive;

  rafId = requestAnimationFrame(tick);
}

// ── Pointer handlers (named so they can be removed) ──────────
function onPointerDown(e) {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  const r   = canvas.getBoundingClientRect();
  const x   = e.clientX - r.left;
  const y   = e.clientY - r.top;
  const hue = COLORS[colorIndex].hue;
  const pressure = e.pointerType === 'mouse' ? Math.random() : e.pressure;

  activePointers[e.pointerId] = {
    x, y, hue, pressure,
    lastEmitX: x - MOVE_THRESHOLD, lastEmitY: y,
  };
  emitForPointer(e.pointerId);
}

function onPointerMove(e) {
  e.preventDefault();
  const ptr = activePointers[e.pointerId];
  if (!ptr) return;
  const r = canvas.getBoundingClientRect();
  ptr.x        = e.clientX - r.left;
  ptr.y        = e.clientY - r.top;
  ptr.pressure = e.pressure;
}

function onPointerUp(e) {
  e.preventDefault();
  delete activePointers[e.pointerId];
  if (Object.keys(activePointers).length === 0) {
    colorIndex = (colorIndex + 1) % COLORS.length;

  }
}

function onPointerCancel(e) {
  delete activePointers[e.pointerId];
}

// ── UI handlers ───────────────────────────────────────────────
function onPlayBtn() {
  paused = !paused;
  if (paused) {
    particles.forEach(p => { p.frozen = true; });
    playBtn.textContent = '▶';
    playBtn.setAttribute('aria-label', 'Play');
    statusLabel.textContent = 'paused';
  } else {
    particles.forEach(p => { p.frozen = false; });
    playBtn.innerHTML = '&#9646;&#9646;';
    playBtn.setAttribute('aria-label', 'Pause');
    statusLabel.textContent = 'playing';
  }
}

function onClearBtn() {
  particles = [];
}

// ── Public API ────────────────────────────────────────────────
function start() {
  colorIndex = 0;
  paused     = false;
  particles  = [];
  for (const id in activePointers) delete activePointers[id];

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  playBtn.innerHTML = '&#9646;&#9646;';
  playBtn.setAttribute('aria-label', 'Pause');
  statusLabel.textContent = 'playing';
  canvas.addEventListener('pointerdown',  onPointerDown);
  canvas.addEventListener('pointermove',  onPointerMove);
  canvas.addEventListener('pointerup',    onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  playBtn.addEventListener('click', onPlayBtn);
  clearBtn.addEventListener('click', onClearBtn);

  emitIntervalId = setInterval(() => {
    for (const id in activePointers) emitForPointer(id);
  }, 40);

  rafId = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(rafId);
  clearInterval(emitIntervalId);
  rafId = null;
  emitIntervalId = null;

  canvas.removeEventListener('pointerdown',  onPointerDown);
  canvas.removeEventListener('pointermove',  onPointerMove);
  canvas.removeEventListener('pointerup',    onPointerUp);
  canvas.removeEventListener('pointercancel', onPointerCancel);
  playBtn.removeEventListener('click', onPlayBtn);
  clearBtn.removeEventListener('click', onClearBtn);

  paused    = false;
  particles = [];
  for (const id in activePointers) delete activePointers[id];
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function isEmpty() {
  return particles.length === 0 && Object.keys(activePointers).length === 0;
}

window.StarsEffect = { start, stop, isEmpty };

})();
