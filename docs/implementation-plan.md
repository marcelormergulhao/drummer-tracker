# `Drummer Tracker` — Implementation Plan (TypeScript + Vite PWA)

## Goal
Build **Drummer Tracker** as a **tablet-first Progressive Web App (PWA)** designed for a **10-inch Android tablet (Redmi Pad 2)** mounted on a music stand next to a drum kit—and equally usable on desktop.

---

## 1. Tech Stack & Tablet Architecture

- **Language & Build:** **Node.js + TypeScript + Vite + React** (`vite-plugin-pwa` for automatic Android PWA manifest, offline Service Worker, and caching).
- **Testing:** **Vitest** (+ Testing Library) for unit & behavioral tests of pure domain logic (SM-2 spaced repetition, Tempo Ladder rules, timestamp/chapter parsing, drum notation grid-to-SVG engine, IndexedDB persistence).
- **Installable Custom App on Android (Redmi Pad 2):**
  - Fullscreen standalone PWA (no browser bars) installable directly from Chrome.
  - **Offline-First Storage (`IndexedDB`):** Songs, sections, drum notation patterns, attached chart screenshots, BPM history, and spaced-repetition schedules stay locally on the device, with **1-tap JSON Export/Import** for backup and PC ↔ tablet sync.
  - **Deployment:** Static build deployable directly to **GitHub Pages** (via GitHub Actions) or Cloudflare Pages / Netlify over HTTPS for instant Android PWA install & **Screen Wake Lock** support.
- **Drummer-First Tablet Ergonomics (10" Landscape):**
  - Large tap-friendly targets (`48px+`) for easy interaction between takes.
  - **Screen Wake Lock toggle** so the Redmi Pad 2 stays awake during practice.
  - Landscape split-view (YouTube Player + Notation Reference alongside Section Controls / Tempo Ladder / Metronome).

---

## 2. Music Notation Mapping (3-Way Reference System)

Every **song section / hotspot** and **technique feeder exercise** supports three complementary notation references:

### A. Built-In Standard Drum Staff Renderer & Tap-to-Edit Grid (SVG)
- Renders **real 5-line standard drum sheet music (SVG)**: percussion clef, stems/beams, `x` cymbal noteheads (Crash, Ride, Closed/Open/Foot Hi-Hat), Toms (High, Mid, Floor), Snare (normal, `>` accent, `(o)` ghost notes), Bass Drum, sticking labels (`R L R L K K`), and beat counts (`1 e & a ...`).
- Supports 16th-note and triplet/shuffle grids (1–2 bars), touch-friendly editing, and an optional lightweight Web Audio synthesized preview.
- Pre-loaded notation cards for all built-in **Technique Feeder Exercises** matched to the study plan.

### B. Chart Screenshot / Image Attachments per Section
- Attach screenshots of tricky passages (e.g., from Songsterr, PDFs, or books) directly to any section—stored offline in `IndexedDB` with tap-to-zoom.

### C. External App Handoff Links
- 1-tap links per song/section to **Songsterr**, **Moises**, **Soundslice**, and **Groove Scribe**.

---

## 3. Core Features

### Song Decomposition Studio (YouTube-Powered)
- **YouTube IFrame Player API:** Paste any YouTube URL to load title/author/duration/thumbnail and play directly inside the workspace.
- **Section Slicing:** Live **"Mark Start / Mark End"** capture while listening, **1-click YouTube Timestamp/Chapter paste parser**, and genre structure presets (*Pop-Punk / Indie Rock*, *J-Rock / Anime*, *Funk-Pop*, *Heavy / Alt Rock*).
- **Instant A–B Looping & Speed Presets (`0.5x` – `1.0x`)** + **Live Tap Tempo** for exact song BPM.
- **Hotspots 🔥 & Technique Tags:** Tagging a section (`Ghost Notes`, `Kick Doubles`, `16th Stamina`, `Crash Ride`, `Linear Fill`, `Half-Time Shift`) links matching notated Pad/Kit Feeder Drills to daily practice.

### Practice Engine & Spaced Repetition
- **Tempo Ladder per Section:** `Current Clean BPM / Target BPM`, `%` progress bar, **5-Rep Clean Streak counter**, `+3 / +5 BPM` step-up, and `"Missed → Reset -5 BPM"` rule.
- **Web Audio Precision Metronome:** Subdivisions (`1/4`, `1/8`, `1/16`, `Triplets`), **Auto-Increment Ladder Mode**, and **Gap Click Mode** (Benny Greb style).
- **Daily 30-Min Weekday Session Planner:**
  1. *Song-Linked Warm-Up / Pad Feeder* (5 min — with live drum notation)
  2. *Spaced Repetition Review* (5 min — SM-2 *Hard / Good / Easy* scheduling)
  3. *Active Song Hotspot Ladder* (15 min)
  4. *Context Play-Along & Session Logger* (5 min — logs Pad vs. Kit minutes & streaks)
- **5-Level Song Mastery (`L0`–`L5`) & 12-Month Repertoire Shelf:** Tracks the `1 song / month` goal and Mastery Gate checklist (100% BPM → Transitions → Moises Drumless → Recorded Audit → 14-day Cold Recall).

### Starter Content
- Pre-seeded with 2 decomposed example songs (*Green Day – Holiday*, *Bruno Mars – Locked Out of Heaven*) with built-in drum notation grooves, plus 6 notated Pad/Kit Feeder Exercises (all editable/deletable).
