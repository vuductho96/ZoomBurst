# ZOMBURST

ZOMBURST is a single-player Canvas 2D incremental roguelite. Hold the left mouse button or drag a finger through the horde to trigger chain reactions. Cast Meteor, Thunder and Freeze with keys 1–3, the skill buttons or optional voice commands. Stay below 100% infection until the five-minute timer runs out.

## Run locally

Use Node.js 20 or newer.

```shell
npm install
npm run dev
```

Open the URL printed by Vite. Press Escape or use the Pause button to pause. Audio starts on interaction. The game and its procedural assets require no network services after loading. The production build precaches its shell on HTTPS and localhost so it can reopen offline after its first online load.

```shell
npm run build
npm run preview
```

Serve the generated `dist/` through a static HTTP host. Vite uses relative build paths, so the same output can be used as a future Capacitor web directory. A native wrapper remains outside this phase.

## Permanent progression

Choose a horde difficulty, play a run, and spend settled gold in the Mutation Lab. Its five branches contain 25 permanent nodes. Purchases apply at the start of the next run. Random level-up cards and their effects apply to the current run.

Victory adds a percentage bonus to settled gold. Defeat settles earned gold, and abandoning the arena forfeits pending gold. The Results screen shows the credit and the wallet balance. Records aggregate legitimate settled runs.

The versioned profile uses browser storage. Use **Settings → Export Profile** to keep a portable JSON backup. Import and reset both ask for confirmation. Use HTTPS or localhost for cross-tab Web Locks and the offline production cache. Browsers without safe profile writes offer a read-only practice mode.

## Voice controls

Start a run and choose **Mic off** to enable the browser microphone prompt. Select one recognition language in **Settings → Recognition language**.

| Shortcut | Skill | English (en-US) | Vietnamese (vi-VN) |
| --- | --- | --- | --- |
| 1 | Meteor | Meteor | Thiên thạch |
| 2 | Thunder | Thunder | Sấm sét |
| 3 | Freeze | Freeze | Đóng băng |

Say the command on its own. Voice suspends on pause or during upgrade selection, and each new run starts with voice off. Browser speech recognition may use a remote recognition service and require internet access. The game does not record, store, or send microphone audio to its own server. Keyboard and button controls work offline.

## Test

```shell
npm test
npm run test:e2e
npm run balance
```

See [PHASE_03_REPORT.md](PHASE_03_REPORT.md) for progression QA and estimates, [PHASE_02_REPORT.md](PHASE_02_REPORT.md) for manual microphone checks, and [GAME_DESIGN.md](GAME_DESIGN.md) for mechanics and tuning. The balance script can emit detailed data with `npm run --silent balance -- --json`.

## Debug

Append `?debug` to the development URL or press F2. The overlay shows frame timing, population, particle counts, spawn pressure, spatial queries, queued explosions, chain generations, infection rate, upgrade ranks, voice state, recognition events, command outcomes and skill casts by input source. Debug actions that change the run disqualify its score. The production bundle excludes the debug module and browser test hooks.