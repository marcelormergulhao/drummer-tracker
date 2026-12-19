# Drummer Tracker (`Drum Master`)

An offline-first, dark-mode Progressive Web App (PWA) for intermediate drummers to decompose songs, map drum notation, practice via Tempo Ladders and Spaced Repetition, and master 1 song per month—designed for a **10-inch Android tablet (Redmi Pad 2, `1280×800` landscape)** and desktop.

## Quick Start

```bash
npm install
npm run dev
```

### Build & Verification

```bash
npx tsc --noEmit       # Strict TypeScript check
npm test               # Vitest unit & persistence/UI tests
npm run build          # Production build + PWA manifest & Service Worker
npm run test:e2e       # Playwright 1280x800 tablet-emulated E2E + offline reload
```

## Installing on Redmi Pad 2 over Home LAN (No Cloud Required)

Build and serve the production PWA on your local Wi-Fi network:

```bash
npm run build
npm run serve:lan
```

Vite prints your PC's LAN URL (for example, `http://192.168.1.50:4173`).

### One-Time Android Chrome Setup (for Offline PWA Install & Screen Wake Lock)

Chrome normally restricts Service Workers and Screen Wake Lock to HTTPS origins. To trust your home PC's LAN address once on the Redmi Pad 2:

1. Open Chrome on the tablet and navigate to `chrome://flags/#unsafely-treat-insecure-origin-as-secure`.
2. Set the flag to **Enabled** and add your PC's LAN origin (e.g., `http://192.168.1.50:4173`).
3. Tap **Relaunch**.
4. Visit `http://192.168.1.50:4173`, open the Chrome menu (`⋮`), and tap **Add to Home screen / Install app**.

Once installed, the app caches its assets locally via Service Worker and stores all songs, sections, feeders, and practice logs in `IndexedDB`—it continues working completely offline even when your PC is turned off.

## Documentation

- [Study Plan](docs/study-plan.md) — Personalized 12-month "1 Song / Month" curriculum, daily 30-min weekday template, and band-specific technique feeders.
- [Implementation Plan](docs/implementation-plan.md) — Architecture, TypeScript/Vite PWA stack, 3-way drum notation system, and core features.
- [Drum Learning Research](docs/research.md) — Research on intermediate drum paths, song deconstruction methodology, and companion apps.
