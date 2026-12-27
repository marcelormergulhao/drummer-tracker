# Drummer Tracker (`Drum Master`)

An offline-first, dark-mode Progressive Web App (PWA) for intermediate drummers to decompose songs, map 3-way drum notation, drill hotspots via Tempo Ladders and SM-2 Spaced Repetition, run 30-minute weekday sessions, and master 1 song per month—designed for a **10-inch Android tablet (Redmi Pad 2, `1280×800` landscape)** and desktop.

---

## Quick Start (Local Development)

**Prerequisites:** Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Installing on Your Hardware

### 1. Android Tablet (Redmi Pad 2) — Over Home Wi-Fi LAN (No Cloud Required)

Build the production PWA and serve it from your PC on your local network:

```bash
npm run build
npm run serve:lan
```

Vite prints your PC's LAN URL (for example, `http://192.168.1.50:4173`). Make sure your PC and tablet are on the same Wi-Fi network (and allow port `4173` through Windows Firewall if prompted).

#### One-Time Android Chrome Setup (Offline PWA Install + Screen Wake Lock)

Android Chrome restricts Service Workers and the Screen Wake Lock API to HTTPS origins unless your home LAN origin is explicitly trusted once:

1. Open **Chrome** on the Redmi Pad 2 and go to:
   ```text
   chrome://flags/#unsafely-treat-insecure-origin-as-secure
   ```
2. Set the flag to **Enabled** and enter your PC's LAN origin (e.g. `http://192.168.1.50:4173`).
3. Tap **Relaunch** (restart Chrome completely).
4. Visit `http://192.168.1.50:4173`, wait 2–3 seconds for the Service Worker to cache assets, open Chrome's menu (`⋮`), and tap **Add to Home screen → Install**.
5. Launch **Drummer Tracker** from your tablet home screen (it opens fullscreen without browser bars).

#### Hardware Verification Checklist (Redmi Pad 2)
- Tap **Settings (⚙)** → confirm status says `Offline PWA cache ready`.
- Turn on **Airplane Mode** (or stop `npm run serve:lan` on your PC), relaunch the app from your home screen, and confirm **Today**, **Songs**, **Feeders**, **Metronome**, and **Drum Synth** work completely offline.
- Tap **Keep Awake** in the top bar → confirm it switches to **Awake On** so the screen stays lit on your music stand.

> **Alternative (HTTPS Hosting):** If you deploy the built `dist/` folder to any static HTTPS host (Cloudflare Pages, Netlify, Vercel, or GitHub Pages), Android Chrome enables PWA install and Screen Wake Lock out of the box—no `chrome://flags` step needed.

---

### 2. Desktop Install (Windows / macOS / Linux)

1. Build and start the production preview locally:
   ```bash
   npm run build
   npm run preview
   ```
2. Open **http://localhost:4173** in Chrome or Edge.
3. Click the **Install Drummer Tracker** icon in the right side of the address bar (or menu → **Cast, save, and share → Install page as app**).

---

### 3. Syncing Data Between Desktop PC and Tablet (Offline JSON Backup)

All data (songs, sections, drum notation, compressed chart screenshots, feeders, and practice logs) lives locally in `IndexedDB`. To move progress between devices:

1. On the source device, open **Settings (⚙)** → tap **Export JSON** to download `drummer-tracker-backup-YYYY-MM-DD.json`.
2. Transfer the file to the other device (Quick Share / Nearby Share, USB, Google Drive, or messaging Saved Messages).
3. On the target device, open **Settings (⚙)** → tap **Import JSON** → choose the file → leave **Smart Merge (Recommended)** selected → tap **Confirm Import**.
   - **Smart Merge** combines both devices by record ID, keeping whichever record has the newer `updatedAt` timestamp and preserving the single-Active focus song invariant.
   - **Full Replace** overwrites the local device completely with the backup file.
   - **Reload Built-in Feeders** restores deleted built-in Pad/Kit feeders without removing your custom songs or feeders.

---

## Verification & Architecture Commands

```bash
npm run typecheck      # Strict TypeScript check (tsc --noEmit)
npm test               # Vitest unit, storage, UI & arch-analyzer suites
npm run build          # Production build + PWA manifest & Service Worker
npm run test:e2e       # Playwright 1280x800 tablet E2E + offline reload suite
npm run arch:pr        # Regenerate Graphify architecture explorer & PR test-traceability diff
```

Serve the generated local architecture explorer anytime with:

```bash
python -m http.server 4174 --directory graphify-out/arch-site
```

---

## Documentation

- [Study Plan](docs/study-plan.md) — Personalized 12-month "1 Song / Month" curriculum, daily 30-min weekday template, and technique feeders.
- [Implementation Plan](docs/implementation-plan.md) — Architecture, TypeScript/Vite PWA stack, 3-way drum notation system, and core features.
- [Drum Learning Research](docs/research.md) — Research on intermediate drum paths, song deconstruction methodology, and companion apps.
