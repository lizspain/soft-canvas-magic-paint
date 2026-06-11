/* ============================================================
   Soft Canvas — Magic Paint v0.0
   mode.js  —  Mode manager + switcher UI
   ============================================================
   To add a new mode, append one entry to MODES and ensure the
   effect file exposes window.<EffectName> = { start, stop, isEmpty }.
   No other changes needed.
   ============================================================ */

'use strict';

(function () {

// ── Mode registry ─────────────────────────────────────────────
const MODES = [
  { id: 'stars', label: 'Rainbow Stars', icon: '⭐', accentHue:  54, effect: () => window.StarsEffect },
  { id: 'neon',  label: 'Neon Lights',   icon: '💡', accentHue: 180, effect: () => window.NeonEffect  },
  { id: 'ink',   label: 'Ink in Milk',   icon: '💧', accentHue: 220, effect: () => window.InkEffect   },
];

let currentModeId  = null;
let currentEffect  = null;
// When true, the switcher is hidden even on an empty canvas (user dismissed it).
// Resets to false whenever the canvas becomes non-empty (user started drawing),
// so the switcher reappears automatically when the canvas empties again.
let switcherSuppressed = false;
let switcherVisible    = null;

// ── Build switcher DOM ────────────────────────────────────────
const switcher     = document.getElementById('modeSwitcher');
const btnContainer = switcher.querySelector('.mode-buttons');

MODES.forEach(mode => {
  const btn = document.createElement('button');
  btn.className      = 'mode-btn';
  btn.dataset.modeId = mode.id;
  btn.setAttribute('aria-label', mode.label);
  btn.innerHTML      = `<span class="mode-icon">${mode.icon}</span>`;
  btn.style.setProperty('--accent', `hsl(${mode.accentHue}, 100%, 65%)`);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();   // don't bubble to the overlay dismiss handler
    setMode(mode.id);
  });
  btnContainer.appendChild(btn);
});

// Tapping anywhere on the overlay background (outside the card) dismisses it
switcher.addEventListener('pointerdown', (e) => {
  // Only dismiss when clicking the overlay itself, not the card or buttons
  if (e.target === switcher) {
    switcherSuppressed = true;
  }
});

// ── Mode switching ────────────────────────────────────────────
function setMode(id) {
  if (currentEffect) currentEffect.stop();

  const mode    = MODES.find(m => m.id === id);
  currentModeId = id;
  currentEffect = mode.effect();
  currentEffect.start();

  // Body attribute drives mode-specific CSS (e.g. hides pause button in ink mode)
  document.body.dataset.mode = id;

  updateButtons(id);
  // Don't hide the switcher here — user can still change their mind.
  // The switcher dismisses when they tap outside the card or start drawing.
}

function updateButtons(activeId) {
  btnContainer.querySelectorAll('.mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.modeId === activeId);
  });
}

// ── Canvas-empty check → show/hide switcher ───────────────────
function isCanvasEmpty() {
  if (!currentEffect) return true;
  return currentEffect.isEmpty();
}

function checkEmpty() {
  const empty = isCanvasEmpty();

  // Once drawing starts, un-suppress so the switcher reappears when canvas empties
  if (!empty) switcherSuppressed = false;

  const shouldShow = empty && !switcherSuppressed;
  if (shouldShow === switcherVisible) return;
  switcherVisible = shouldShow;
  if (shouldShow) {
    switcher.classList.add('visible');
  } else {
    switcher.classList.remove('visible');
  }
}

// Independent visibility loop
(function visLoop() {
  checkEmpty();
  requestAnimationFrame(visLoop);
})();

// ── Expose public API ─────────────────────────────────────────
window.ModeManager = { MODES, setMode, isCanvasEmpty };

// ── Boot — stars selected by default, switcher visible ────────
setMode('stars');

})();
