# Soft Canvas — Magic Paint v0.0
### Rainbow Stars prototype

A toddler-friendly particle painting app. Children draw on the screen
with their fingers and produce trails of glowing stars. The star color
cycles through the rainbow (red → orange → yellow → green → blue →
purple) each time all fingers are lifted.

---

## File structure

```
Soft Canvas_Magic Paint v0_0/
├── index.html    — app shell, canvas element, control bar
├── style.css     — layout, dark background, UI button styles
├── particles.js  — particle engine, touch input, color cycle logic
└── README.md     — this file
```

---

## Running locally

No build step required. Open `index.html` directly in a browser:

```bash
# Option A — just open the file
open index.html

# Option B — local dev server (avoids any file:// quirks on mobile)
npx serve .
# then open http://localhost:3000 on your phone's browser
```

To test on a real phone during development, make sure your phone and
computer are on the same Wi-Fi network, then open:
`http://<your-computer-local-ip>:3000`

---

## Controls

| Control | What it does |
|---|---|
| Draw with finger / mouse | Emits rainbow star particles |
| Lift all fingers | Advances to the next color |
| ❚❚ Pause button | Freezes all particles mid-air |
| ▶ Play button | Resumes particle physics |
| Clear | Removes all particles instantly |

---

## Key constants to tune (particles.js)

| Constant / variable | Where | What it controls |
|---|---|---|
| `COLORS` array | top of file | The hue cycle order and values |
| `emitInterval` (40 ms) | `setInterval` call | How often stars spawn while held |
| `count` (2–3) | inside `emitForPointer` | Stars per emission tick |
| `speed` (1.2–3.4) | inside `createParticle` | How fast stars fly outward |
| `size` (6–16px) | inside `createParticle` | Star radius range |
| `decay` (0.012–0.030) | inside `createParticle` | How quickly stars fade |
| `0.04` gravity | inside `tick` | Downward pull per frame |
| `0.18` trail fade | `ctx.fillStyle` in `tick` | Motion-trail opacity |
| `shadowBlur: 8` | inside `tick` | Glow intensity |

---

## Next steps / planned effects

- [ ] Ink in Milk
- [ ] Multicolor Goo
- [ ] Neon Lights
- [ ] Effect-chooser UI (pre-reader friendly — icons only)
- [ ] Save drawing to camera roll (Capacitor plugin)
- [ ] Haptic feedback on color change (Capacitor plugin)

---

## Capacitor wrapper (iOS + Android)

When ready to package for the app stores:

```bash
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
npx cap init "Soft Canvas" com.softcanvas.magicpaint --web-dir .
npx cap add ios
npx cap add android
npx cap sync
npx cap open ios      # opens Xcode
npx cap open android  # opens Android Studio
```
