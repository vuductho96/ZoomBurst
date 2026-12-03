# ZOMBURST Phase 02 report

## Gameplay and architecture

Meteor captures the aim point and lands after a short warning. With no valid aim, it targets a dense zombie group. Thunder starts near the aim and follows living targets in range, with a per-cast target cap and unique hits. Freeze stops zombie movement throughout the arena, including new arrivals, while the run timer, infection, spawns, damage and cooldowns continue. All three skills use the existing zombie damage, death, reward and explosion pipelines.

A shared Skill Manager owns targeting, active effects and simulation-time cooldowns. Keyboard shortcuts 1–3, mouse and touch buttons, and accepted voice commands all call that manager. The skills are configured alongside the existing progression values. Arcane Haste, Meteor Expansion, Meteor Overload, Thunder Cascade, Superconductor and Absolute Zero are selectable run upgrades.

An optional speech provider wraps the browser Web Speech API. The command router normalizes English and Vietnamese aliases, accepts final recognized results only, and gates activation by the run state and deduplication window. Opt-in, permission and recovery state are separate from the skill engine. The HUD shows readiness, cooldown, microphone status, language and recognition feedback. Phase 02 keeps artwork, effects and audio procedural.

## Test environment

Windows 10 Pro 22H2, Intel Core i5-8400, Node 20.18.0, Google Chrome 158.0.8127.91 and Playwright 1.65.2. Desktop used 1440 × 900. Touch used Chromium emulation at 390 × 844 and 844 × 390. Automated speech cases replace the browser constructor with a deterministic mock that sends browser-shaped result and lifecycle events through the real adapter.

Before Phase 02 edits, the Phase 01 browser suite passed 16/16 in 33.9 seconds. It exercised the existing cursor, rewards, chain reactions, progression, infection, terminal outcomes, restart, settings and controls. A separate perimeter-swipe playtest reached level 2 with 13 kills, 13 gold and 1 XP carried over.

## Independent test results

Vitest passed 30/30, including 17 existing game tests, eight skill tests and five voice tests. The skill tests cover stacking, cooldown floors, freeze caps and targeted damage. TypeScript checking and the production Vite build passed.

The independent Playwright suite and the final rerun both passed 29/29 in 1.2 minutes. The final rerun also verified disabling the microphone from the paused state. It included all 16 Phase 01 cases and 13 Phase 02 cases. The gameplay smoke test observed zero browser console errors and no requests to external HTTP origins.

| Area | Verified result |
| --- | --- |
| Meteor | Keyboard cast snapshots the aim, does no immediate damage, and kills a tank plus a second zombie outside its impact radius through the existing death chain. Rewards match both deaths. |
| Thunder | A keyboard cast begins at the tank nearest the aim and kills 20 distinct tanks, leaving the remaining two targets alive. |
| Freeze | Existing zombies and newly spawned zombies hold position. Cursor damage and simulation time continue. Movement starts again when the three-second effect expires. |
| Cooldown and concurrency | A repeated Meteor input does not cast. Mock voice can cast while the mouse remains held, and a real browser swipe damages another target before Meteor lands. Voice follows the same cooldown after a keyboard cast. |
| Voice commands | English and Vietnamese aliases, punctuation and case normalization, unsupported and denied states, interim suppression, unknown and multi-command rejection, native final replay suppression, and repeated utterance rejection. |
| Voice lifecycle | Permission is untouched until opt-in. Pause and upgrade menus suspend recognition, eligible resumes reconnect, explicit opt-out cancels restart, stale events cannot cast in a fresh run, and network retries stop after the initial session plus three retries. Mock peak recognizer concurrency was one. |
| Touch and resize | All three skill buttons cast with emulated touch across portrait and landscape. The skill bar did not activate the cursor and the canvas stayed usable. |
| Production offline | Installed the service worker, disabled the network, reopened the game, and used keyboard Meteor to earn kills and start its cooldown. Microphone remained off and the browser logged zero console errors. |
| Mixed stress | Started a dense 1,000-zombie pile, queued a large detonation, then routed Meteor and Thunder through the mock recognizer. More than 500 zombies died. In a late-wave scenario, natural spawns continued during Freeze and newly spawned zombies stayed stationary. |

## Performance

Each row uses 90 consecutive requestAnimationFrame intervals at 1440 × 900, with the population held constant. Voice enabled means the recognition adapter had a listening mock session. The timed windows measure steady entity load. The mixed casting test followed those windows.

| Active zombies | Voice | Mean frame interval | Mean FPS | 95th-percentile interval |
| ---: | --- | ---: | ---: | ---: |
| 500 | Off | 17.65 ms | 56.64 | 16.8 ms |
| 500 | Mock on | 17.47 ms | 57.25 | 16.9 ms |
| 1,000 | Off | 29.73 ms | 33.63 | 35.5 ms |
| 1,000 | Mock on | 27.69 ms | 36.11 | 33.6 ms |

The independent Phase 02 pass measured 57.25 and 57.24 FPS at 500 zombies and 36.11 and 36.36 FPS at 1,000, with mock speech off and on respectively. The original Phase 01 test arrangement measured 59.79 and 38.71 FPS before the edits and 57.86 and 35.87 FPS on the final rerun. These are single-run samples of steady animation. Native speech service overhead remains unmeasured.

[Desktop Meteor gameplay](screenshots/phase02-desktop-meteor.png) · [Mobile Freeze gameplay](screenshots/phase02-mobile-freeze.png)

## Before and after

The baseline opened with the cursor as the only active attack. Passive upgrades came later. The Phase 02 encounters add deliberate pauses and bursts within the same input loop. Meteor lets the player commit to a cluster and move their cursor before impact. Thunder moves the action along a line of targets. Freeze temporarily holds positions while the player attacks as usual. Each cast consumes its own cooldown, preserving reasons to swipe between casts. Opening spawn, infection and XP thresholds were retained. The XP requirement multiplier moved from 1.22 to 1.23 to space later upgrade choices. In a fresh, unseeded Phase 02 run, Freeze held an opening group for Meteor, which earned 10 kills and 10 gold. A Thunder cast during a held swipe brought the run to 17 kills and level 2. These opening encounters and screenshots characterize the available tactics. Full-run balance still needs human playtesting.

## Compatibility and limitations

- **Actual microphone recognition was not tested.** Mocked events verify skill routing and the microphone lifecycle inside the game. They do not establish hardware capture, recognition accuracy, vendor service reliability or real-world latency.
- Web Speech support, language quality and service availability depend on the browser, device, permissions and network. Browser speech recognition can require internet and may send audio to the browser's recognition provider. The app stores no recordings and has no custom microphone server. Manual inputs work independently of speech. [W3C Web Speech API specification](https://webaudio.github.io/web-speech-api/)
- Touch used Chrome emulation. Physical-device browser behavior, real-service performance, thermal impact and long-session memory remain unmeasured.
- Functional victory and defeat tests seed conditions near the end of a run. Long-form balance and recognition while listening over a complete five-minute run still need human playtesting.

## Manual microphone checks

1. Run `npm install` and `npm run dev`. Open the local address in a Web Speech-capable browser. Use HTTPS when testing from a separate device over the network.
2. In Settings, choose English or Vietnamese. Start a run, enable the microphone and allow permission. Confirm it was off before enabling it.
3. Point at a zombie group and say “Meteor” or “Thiên thạch” for the selected language. Keep the mouse held and swipe during the cast. Confirm the impact and countdown while the cursor continues to damage zombies.
4. Repeat the same phrase during cooldown. Try “Thunder” / “Sấm sét” and “Freeze” / “Đóng băng,” then say an unrelated phrase. Check recognition feedback and verify only ready, valid skills activate.
5. Pause, resume and open a level-up. During pause, disable the microphone and verify it stays off after resuming. End or restart the run and check that the new run requires fresh opt-in.
6. Deny permission or open the game in an unsupported browser. Verify the skill buttons and keyboard shortcuts 1–3 still cast.
