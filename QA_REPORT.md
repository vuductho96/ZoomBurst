# ZOMBURST Phase 01 QA

## Environment and reproduction

Windows 10 Pro 22H2 (build 19045), Intel Core i5-8400, Node 20.18.0, Google Chrome 158.0.8127.91, Playwright 1.65.2. Browser automation used the requested Playwright suite with installed Chrome. Desktop gameplay used a 1440 × 900 viewport. Chromium emulated touch at 390 × 844 and 844 × 390. The suite also checked a 1024 × 768 tablet viewport.

- Install dependencies with `npm install`.
- Run the unit suite with `npm test`.
- Install Chromium with `npx playwright install chromium` and run `npm run test:e2e`. On Windows, set `$env:ZOMBURST_BROWSER_CHANNEL = 'chrome'` to use an installed Google Chrome.
- Run `npm run build` to type-check and bundle the production game.

Playwright starts Vite on 127.0.0.1:5173 when needed. Scripted encounters use the development interface to seed repeatable zombie positions or near-terminal conditions. Kill tests drive the canvas through browser mouse or touch input. The fast-swipe test starts and ends beyond a normal zombie and kills a second zombie outside the swept field through the first death explosion.

## Verified results

| Check | Result |
| --- | --- |
| Vitest unit suite | 17 passed |
| Playwright Chromium suite | 16 passed in 31.1 seconds |
| Production build | TypeScript and Vite succeeded |
| Production offline launch | Chrome registered the worker on localhost, went offline, reloaded, started a run and observed the timer advance. Zero console errors and no debug hooks |
| Browser console and network | No console errors or external HTTP requests in the gameplay smoke test |

The initial browser run exposed a missing favicon request. Adding an inline icon removed the 404. The final full suite exercised the corrected build. A separate production smoke test caught a cache lookup mismatch for Vite’s cross-origin headers. The worker now matches precached assets by URL, and the offline smoke test passed on retest.

## Coverage

| Area | Verification |
| --- | --- |
| Entry and restart | Start with a live canvas and 30 zombies, manually pause and resume, lose browser focus while holding an attack, finish both terminal outcomes, restart twice |
| Mouse and touch | One-event desktop swipe, sustained mouse pulses, Chromium touch drags before and after portrait-to-landscape rotation, no body scrolling |
| Rewards | Normal and tank kill rewards, chained damage, one-time combo bonus, XP overflow |
| Upgrades | Three distinct choices and exactly one rank, queue and combo freeze during level-up, Cursor Expansion kills a target outside starting reach |
| Responsive layout | Canvas stays within 1440 × 900, 390 × 844, 844 × 390 and 1024 × 768 viewport bounds |
| Settings and scores | Volume, mute, shake, and reduced effects persist after reload. Debug-generated results leave the personal best unchanged |
| Visual evidence | Actual gameplay captured after a successful mouse or touch detonation. HUD, shockwaves, cursor, rewards and zombie silhouettes are visible |
| Performance | Live animation sampled at 500 and 1,000 active zombies |

The unit suite covers swept geometry, input sample independence, ordered and bounded explosion handling, duplicate death and reward protection, combo settlement, XP progression, upgrade stacking and caps, all six special upgrades, infection pressure and state transitions.

## Performance sample

| Active zombies | Mean frame interval | Mean FPS | 95th-percentile interval |
| ---: | ---: | ---: | ---: |
| 500 | 17.28 ms | 57.86 | 16.8 ms |
| 1,000 | 26.57 ms | 37.63 | 33.5 ms |

## Measurement scope

Stress runs sample 90 consecutive frame intervals at each population and report mean FPS and the 95th-percentile interval. Sampling keeps infection disabled so the population remains active. These samples characterize Chrome on this machine under the scripted entity load. Frame pacing during sustained mass detonations, physical mobile devices, iOS Safari, and long-session memory remain unmeasured. Terminal tests seed conditions near the end of a run, so they verify outcome logic and UI without measuring victory difficulty over five minutes of unassisted gameplay.

## Gameplay evidence

- [Desktop](screenshots/desktop-gameplay.png)
- [Mobile portrait](screenshots/mobile-gameplay.png)
