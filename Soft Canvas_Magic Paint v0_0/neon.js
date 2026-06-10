/* ============================================================
   Soft Canvas — Magic Paint v0.0
   neon.js  —  Neon Lights effect
   ============================================================
   Exports window.NeonEffect = { start, stop, isEmpty }
   ============================================================ */

'use strict';

(function () {

// ── Shared DOM ────────────────────────────────────────────────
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
let strokes       = [];   // completed, fading strokes
let rafId         = null;

// Map of pointerId → { points, hue, coreWidth }
const activeStrokes = {};

// ── Helpers ───────────────────────────────────────────────────
function coreWidthFromPressure(pressure, pointerType) {
  if (pointerType === 'mouse') return 4 + Math.random() * 20;
  return 4 + Math.max(0, Math.min(1, pressure)) * 20;
}

function drawStroke(points, hue, coreWidth, alpha) {
  if (points.length < 2) return;

  ctx.save();
  ctx.lineCap  = 'round';
  ctx.lineJoin = 'round';

  const color     = `hsl(${hue}, 100%, 60%)`;
  const coreColor = `hsl(${hue}, 60%, 95%)`;

  function tracePath() {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  }

  // Outer glow
  ctx.globalAlpha = alpha * 0.18;
  ctx.strokeStyle = color;
  ctx.lineWidth   = coreWidth + 36;
  ctx.shadowColor = color;
  ctx.shadowBlur  = 40;
  tracePath(); ctx.stroke();

  // Mid glow
  ctx.globalAlpha = alpha * 0.45;
  ctx.strokeStyle = color;
  ctx.lineWidth   = coreWidth + 16;
  ctx.shadowColor = color;
  ctx.shadowBlur  = 20;
  tracePath(); ctx.stroke();

  // Core
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = coreColor;
  ctx.lineWidth   = coreWidth;
  ctx.shadowColor = color;
  ctx.shadowBlur  = 8;
  tracePath(); ctx.stroke();

  ctx.restore();
}

// ── Render loop ───────────────────────────────────────────────
function tick() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const alive = [];
  for (const s of strokes) {
    if (!paused) s.life -= s.decay;
    if (s.life <= 0) continue;
    drawStroke(s.points, s.hue, s.coreWidth, s.life);
    alive.push(s);
  }
  strokes = alive;

  for (const id in activeStrokes) {
    const s = activeStrokes[id];
    drawStroke(s.points, s.hue, s.coreWidth, 1.0);
  }

  rafId = requestAnimationFrame(tick);
}

// ── Pointer handlers ──────────────────────────────────────────
function onPointerDown(e) {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  const r   = canvas.getBoundingClientRect();
  const pos = { x: e.clientX - r.left, y: e.clientY - r.top };
  const hue = COLORS[colorIndex].hue;

  activeStrokes[e.pointerId] = {
    points:    [pos],
    hue,
    coreWidth: coreWidthFromPressure(e.pressure, e.pointerType),
  };

}

function onPointerMove(e) {
  e.preventDefault();
  const s = activeStrokes[e.pointerId];
  if (!s) return;
  const r = canvas.getBoundingClientRect();
  s.points.push({ x: e.clientX - r.left, y: e.clientY - r.top });
}

function onPointerUp(e) {
  e.preventDefault();
  const s = activeStrokes[e.pointerId];
  if (s) {
    strokes.push({ ...s, life: 1.0, decay: 1 / (360 + Math.random() * 240) });
    delete activeStrokes[e.pointerId];
  }
  if (Object.keys(activeStrokes).length === 0) {
    colorIndex = (colorIndex + 1) % COLORS.length;

  }
}

function onPointerCancel(e) {
  delete activeStrokes[e.pointerId];
}

// ── UI handlers ───────────────────────────────────────────────
function onPlayBtn() {
  paused = !paused;
  if (paused) {
    playBtn.textContent = '▶';
    playBtn.setAttribute('aria-label', 'Play');
    statusLabel.textContent = 'paused';
  } else {
    playBtn.innerHTML = '&#9646;&#9646;';
    playBtn.setAttribute('aria-label', 'Pause');
    statusLabel.textContent = 'playing';
  }
}

function onClearBtn() {
  strokes = [];
  for (const id in activeStrokes) delete activeStrokes[id];
}

// ── Public API ────────────────────────────────────────────────
function start() {
  colorIndex = 0;
  paused     = false;
  strokes    = [];
  for (const id in activeStrokes) delete activeStrokes[id];

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  playBtn.innerHTML = '&#9646;&#9646;';
  playBtn.setAttribute('aria-label', 'Pause');
  statusLabel.textContent = 'playing';
  canvas.addEventListener('pointerdown',   onPointerDown);
  canvas.addEventListener('pointermove',   onPointerMove);
  canvas.addEventListener('pointerup',     onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  playBtn.addEventListener('click', onPlayBtn);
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
  playBtn.removeEventListener('click', onPlayBtn);
  clearBtn.removeEventListener('click', onClearBtn);

  paused  = false;
  strokes = [];
  for (const id in activeStrokes) delete activeStrokes[id];
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function isEmpty() {
  return strokes.length === 0 && Object.keys(activeStrokes).length === 0;
}

window.NeonEffect = { start, stop, isEmpty };

})();
