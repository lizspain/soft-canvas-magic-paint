/* ============================================================
   Soft Canvas — Magic Paint v0.0
   ink.js  —  Ink in Milk effect
   ============================================================
   Exports window.InkEffect = { start, stop, isEmpty }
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
let colorIndex     = 0;
let paused         = false;
let inkDrops       = [];
let rafId          = null;
let emitIntervalId = null;

// Map of pointerId → { x, y, lastX, lastY, lastEmitX, lastEmitY, hue }
const activePointers = {};

// ── InkDrop factory ───────────────────────────────────────────
const MOVE_THRESHOLD = 12;

function createInkDrop(ox, oy, hue, speed) {
  const energy    = Math.min(speed / 8, 1);
  const blobCount = Math.round(8 + energy * 4);
  const lifetime  = 240 + Math.random() * 120;   // frames (4–6 s at 60 fps)
  const maxRadius = 12 + energy * 28;
  const decay     = 1 / lifetime;

  const blobs = [];
  for (let i = 0; i < blobCount; i++) {
    const angle       = Math.random() * Math.PI * 2;
    const startDist   = Math.random() * maxRadius * 0.3;
    const startRadius = 4 + Math.random() * 4;
    const endRadius   = maxRadius * (0.5 + Math.random() * 0.5);

    blobs.push({
      x:            ox + Math.cos(angle) * startDist,
      y:            oy + Math.sin(angle) * startDist,
      vx:           Math.cos(angle) * (maxRadius * 0.5) / lifetime + (Math.random() - 0.5) * 0.3,
      vy:           Math.sin(angle) * (maxRadius * 0.5) / lifetime + (Math.random() - 0.5) * 0.3,
      radius:       startRadius,
      radiusGrowth: (endRadius - startRadius) / lifetime,
      life:         1.0,
    });
  }

  return { hue, blobs, decay };
}

// ── Render loop ───────────────────────────────────────────────
function tick() {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const alive = [];
  for (const drop of inkDrops) {
    let anyAlive = false;
    for (const b of drop.blobs) {
      if (!paused) {
        b.x      += b.vx;
        b.y      += b.vy;
        b.radius += b.radiusGrowth;
        b.life   -= drop.decay;
      }
      if (b.life <= 0) continue;
      anyAlive = true;

      const alpha = b.life * b.life * 0.75;
      ctx.save();
      ctx.shadowColor = `hsl(${drop.hue}, 80%, 35%)`;
      ctx.shadowBlur  = 22;
      ctx.globalAlpha = alpha;
      ctx.fillStyle   = `hsl(${drop.hue}, 75%, 40%)`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, Math.max(0, b.radius), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (anyAlive) alive.push(drop);
  }
  inkDrops = alive;

  rafId = requestAnimationFrame(tick);
}

// ── Pointer handlers ──────────────────────────────────────────
function onPointerDown(e) {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  const r   = canvas.getBoundingClientRect();
  const x   = e.clientX - r.left;
  const y   = e.clientY - r.top;
  const hue = COLORS[colorIndex].hue;

  activePointers[e.pointerId] = {
    x, y, lastX: x, lastY: y, lastEmitX: x, lastEmitY: y, hue,
  };

  inkDrops.push(createInkDrop(x, y, hue, 0));
}

function onPointerMove(e) {
  e.preventDefault();
  const ptr = activePointers[e.pointerId];
  if (!ptr) return;
  const r  = canvas.getBoundingClientRect();
  ptr.lastX = ptr.x;
  ptr.lastY = ptr.y;
  ptr.x     = e.clientX - r.left;
  ptr.y     = e.clientY - r.top;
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
  inkDrops = [];
}

// ── Public API ────────────────────────────────────────────────
function start() {
  colorIndex = 0;
  paused     = false;
  inkDrops   = [];
  for (const id in activePointers) delete activePointers[id];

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

  emitIntervalId = setInterval(() => {
    for (const id in activePointers) {
      const ptr = activePointers[id];
      const dx  = ptr.x - ptr.lastEmitX;
      const dy  = ptr.y - ptr.lastEmitY;
      if (dx * dx + dy * dy < MOVE_THRESHOLD * MOVE_THRESHOLD) continue;
      const speed = Math.sqrt(
        (ptr.x - ptr.lastX) ** 2 + (ptr.y - ptr.lastY) ** 2
      );
      inkDrops.push(createInkDrop(ptr.x, ptr.y, ptr.hue, speed));
      ptr.lastEmitX = ptr.x;
      ptr.lastEmitY = ptr.y;
    }
  }, 40);

  rafId = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(rafId);
  clearInterval(emitIntervalId);
  rafId = null;
  emitIntervalId = null;

  canvas.removeEventListener('pointerdown',   onPointerDown);
  canvas.removeEventListener('pointermove',   onPointerMove);
  canvas.removeEventListener('pointerup',     onPointerUp);
  canvas.removeEventListener('pointercancel', onPointerCancel);
  playBtn.removeEventListener('click', onPlayBtn);
  clearBtn.removeEventListener('click', onClearBtn);

  paused   = false;
  inkDrops = [];
  for (const id in activePointers) delete activePointers[id];
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function isEmpty() {
  return inkDrops.length === 0 && Object.keys(activePointers).length === 0;
}

window.InkEffect = { start, stop, isEmpty };

})();
