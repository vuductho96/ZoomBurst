# ZOMBURST Phase 03 report

## What changed

Phase 03 adds a permanent Gold wallet, five connected Mutation Lab branches, selectable horde presets, a pre-run screen, lifetime records, and a settlement breakdown. Gold earned in the arena remains pending until the run ends. Abandoning a run forfeits its pending gold. Debug runs do not credit the profile. Victory adds 20% to settled base and combo gold before permanent victory bonuses.

Run upgrades remain temporary. At the start of each run, the game captures permanent ranks and the selected horde configuration. The existing cursor, explosions, skills, zombie spawning and infection use those starting values with the existing run modifiers. Each difficulty keeps the verified production population ceiling at 500. Higher presets change spawn pressure, distribution, composition and eligible rewards. Extinction uses the full purchased cluster-density and elite caps.

A versioned LocalStorage profile stores the wallet, purchased ranks, selected horde, records, settings and settlement receipts in one authoritative record. Profile writes use a shared browser lock, and an independent run lock guards concurrent runs. Transactions load the latest revision before applying a purchase or settlement. The UI can export and import JSON, asks before replacing or resetting a profile, and explains failures.

## Permanent upgrades

Costs are Gold. Growth applies to each successive purchase and costs round up. A capstone has one rank. Point bonuses are percentage points.

| Node | Upgrade and per-rank effect | Max | Base × growth | Prerequisites |
| --- | --- | ---: | ---: | --- |
| D01 | Destructive Touch, +0.2 cursor damage | 20 | 100 × 1.30 | — |
| D02 | Expanded Field, +3% base radius | 20 | 120 × 1.32 | D01 3 |
| D03 | Rapid Detonation, −2% base pulse interval | 15 | 250 × 1.35 | D01 5 |
| D04 | Critical Touch, +2 points to 2× direct critical chance | 15 | 500 × 1.40 | D02 5, D03 5 |
| D05 | God Hand, +25% starting field damage and +15% radius | 1 | 25,000 × 1 | D01 15, D02 10, D03 10, D04 10 |
| C01 | Blast Amplification, +0.2 explosion damage | 20 | 120 × 1.30 | — |
| C02 | Shockwave Expansion, +3% base explosion radius | 20 | 150 × 1.32 | C01 3 |
| C03 | Chain Potential, +1.5 points to propagation chance | 15 | 200 × 1.35 | C01 5 |
| C04 | Secondary Detonation, +1 point to secondary blast chance | 15 | 450 × 1.40 | C02 5, C03 5 |
| C05 | Chain Singularity, +15% starting blast radius and +5 points to secondary blast chance | 1 | 30,000 × 1 | C01 15, C02 10, C03 10, C04 10 |
| A01 | Arcane Haste, −1.5% base skill cooldown | 15 | 150 × 1.32 | — |
| A02 | Meteor Mastery, +5% base damage and +2% radius | 20 | 200 × 1.33 | A01 3 |
| A03 | Thunder Mastery, +5% base damage and one target every two ranks | 20 | 200 × 1.33 | A01 3 |
| A04 | Frost Mastery, +0.1 s Freeze duration | 15 | 200 × 1.33 | A01 3 |
| A05 | Archmage, +20% skill damage and −10% additional cooldown | 1 | 30,000 × 1 | A01 10, A02 10, A03 10, A04 10 |
| H01 | Increased Population, +5 points selectable spawn bonus | 20 | 100 × 1.28 | — |
| H02 | Dense Hordes, +3 points selectable density bonus | 15 | 150 × 1.32 | H01 3 |
| H03 | Elite Mutation, +1 point selectable elite probability | 15 | 300 × 1.35 | H01 5 |
| H04 | High-Value Infection, +3 points selectable horde reward bonus | 15 | 350 × 1.35 | H02 5, H03 5 |
| H05 | Endless Swarm, unlocks Extinction at up to +200% spawn and a separate high-risk reward factor | 1 | 35,000 × 1 | H01 15, H02 10, H03 10, H04 10 |
| E01 | Gold Extraction, +3% base zombie gold | 20 | 150 × 1.32 | — |
| E02 | Experience Extraction, +3% base XP | 20 | 150 × 1.32 | E01 3 |
| E03 | Infection Resistance, −2% base infection growth | 20 | 200 × 1.35 | E01 3 |
| E04 | Lucky Mutation, +5% relative Rare and Epic choice weight | 15 | 350 × 1.38 | E02 5, E03 5 |
| E05 | Golden Apocalypse, +20% gold income and +10 points to victory bonus | 1 | 40,000 × 1 | E01 15, E02 10, E03 10, E04 10 |

The runtime applies permanent and run bonuses through the same damage, cooldown, spawn and reward calculations. Negative balances and invalid ranks fail validation. The settlement uses integer Gold after calculating run income at full precision. Combo Gold tops out at 4,500 per run. Base zombie income continues to accrue after reaching the combo cap.

## Save migration and recovery

The profile imports supported legacy settings and the legitimate single-run kill record from prior phases. Existing storage keys are retained. Known legacy data does not establish lifetime totals or an earned-gold ledger, so those values start at zero. If the primary save fails validation, the game checks its last valid backup. An invalid primary and backup trigger a visible recovery notice. Unsupported future-version saves remain preserved. Imports validate before confirmation and retain the previous valid profile as backup. The profile stores numerical speech-cast counts only.

## Test environment

Independent browser QA used Windows 10 Pro 22H2, Intel Core i5-8400, Node 20.18.0, Chrome 158.0.8127.91 and Playwright 1.65.2. Desktop used 1440 × 900. Touch and orientation used 390 × 844 and 844 × 390 emulation. Unit checks cover deterministic calculations. Browser progression fixtures seed encounters or end conditions where needed. Mouse, keyboard, panel, purchase, reload, download and tab interactions use the running UI.

The first pre-integration Phase 02 baseline passed 28 of 29 tests. The remaining test measured Freeze duration after Playwright’s coarse poll returned. Sampling thaw at animation-frame cadence fixed the assertion, and the targeted baseline rerun passed. The engine and the three-second base Freeze duration were unaffected.

## Verified results

- Vitest passed **45/45** across four suites. The 15 new tests cover the registry, prerequisite and cost math, active gameplay effects, immutable run starts, the combo-gold cap, horde caps and settlement validation.
- Independent Playwright QA passed **46/46** in 1.8 minutes. The final rerun passed **47/47** in 1.9 minutes, including 29 prior-phase regressions and 18 progression cases. The local gameplay smoke test showed zero browser console errors and zero external HTTP requests.
- Type checking and the production Vite build passed. A separate production smoke test precached the app, disabled networking, imported a 125-Gold test profile, bought Destructive Touch, and reloaded to verify rank 1 and 25 Gold. The offline app then started Normal and keyboard Meteor killed zombies. Chrome logged zero console errors.

Reproduce with `npm test`, `npm run test:e2e`, and `npm run build`. To select an installed Chrome on Windows, set `$env:ZOMBURST_BROWSER_CHANNEL = 'chrome'` before Playwright. Otherwise install the bundled Chromium with `npx playwright install chromium`.

## Browser acceptance evidence

| Flow | Observed result |
| --- | --- |
| Progression from zero Gold | First run earned 125 base + 31 combo + 31 victory = 187 Gold. Buying Destructive Touch cost 100 Gold. Rank 1 and the 87 Gold remainder survived reload. The next run removed 1.2 HP per cursor pulse from a tank, up from 1.0. |
| Defeat and difficulty unlock | The next defeat credited base and combo without a victory bonus. The earned Gold funded H01 rank 5 and H03 rank 1. Infested started with ×1.25 spawns and ×1.08 infection pressure. Normal remained selectable. |
| Temporary modifiers | A chosen in-run upgrade changed the current run ranks and was absent from the new profile and next run. Reload after results kept the original settlement ID and amount. |
| Abandonment | The active run had 20 pending Gold. The confirmation described the pending reward loss. Abandoning left wallet and lifetime kills at zero. |
| Bulk purchase and prerequisites | Locked nodes could be inspected without buying. A 250 Gold wallet bought two D01 levels under Buy 5 for 230 total. A second immediate dispatch did not debit again. A real pointer double-click also bought one rank from a 500-Gold wallet. Buy Max bought only 20 ranks for their sequential costs. |
| Save integrity | Legacy migration retained a 123-kill record and opted settings, with 0 awarded Gold. Tests also recovered a backup, downloaded JSON, rejected invalid currency, confirmed replacement and reset, and reloaded the results. |
| Failed writes | A quota error left the purchase unchanged and displayed a save error. A failed 36-Gold result left no credit or receipt. Once storage recovered, an explicit retry credited 36 once. |
| Multiple tabs | Concurrent purchase attempts left one authoritative debit. A second active run was blocked until the first was abandoned. A different tab's purchase left active damage unchanged and applied at the next start. |
| Practice fallback | Simulating unavailable Web Locks showed read-only progression, allowed practice, and awarded no saved Gold or records. |
| Horde reward math | Eight tanks on Infested used the same starting Gold Extraction and tier-scaled H04 modifiers as the stat preview. The raw base total and integer settlement matched one application of both multipliers. |

The first visual review found overlapping nodes and clipped right edges inside the mobile Lab. Corrected separate grid row/column spanning and a bounded overlay track resolved both. Browser assertions now measure intersecting node rectangles, the Lab’s inner horizontal overflow, and whether the wallet and Purchase button stay inside the visible arena.

## Observed run economy

A separate full 300-second Phase 02 run used a live browser, real pointer swipes and keyboard casts. A high-frequency automation loop read positions to choose dense targets and never changed the game state or marked a debug run. It reached 256 kills and 332 pending Gold at 60 seconds, 870 kills and 1,488 Gold at 120 seconds, and won with 7,218 kills, a 7,218 combo, 45 active skill casts, and 67,620 Gold after the combo settled. Infection stayed at zero.

This run is an upper-end automated result rather than typical human play. Its sustained Extinction combo dominates earnings. Its inferred 54,096 combo bonus is more than four times ordinary zombie income. Phase 03 adds the 4,500 combo Gold limit to prevent one uninterrupted combo from funding a disproportionate share of the upgrade tree. Using the same 13,524 inferred base Gold, the capped combination would settle for 21,628 with the 20% victory bonus. That figure is a counterfactual estimate. The observed payout was 67,620 Gold.

## Economy model

Run `npm run balance` for readable tables or `npm run --silent balance -- --json` for machine-readable checkpoints at 1, 5, 10, 25, 50 and 100 runs. The script uses actual node costs, prerequisites, difficulty configuration and settlement math. Clear rate, win rate, starting income and use of extra horde density are scenario assumptions. The table reports estimates.

| Strategy | First-run Gold | Run with five total ranks | Run with ten focus ranks | Mean Gold through run 10 | Ranks after run 10 | Lifetime earned by run 100 | First capstone |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Casual | 125 | 5 | 18 | 137 | 8 | 15,799 | Beyond run 100 |
| Average active | 440 | 2 | 5 | 543 | 19 | 63,069 | Beyond run 100 |
| High skill | 1,570 | 1 | 2 | 2,167 | 31 | 239,240 | Run 44 |
| Destruction | 515 | 2 | 5 | 652 | 21 | 75,811 | Beyond run 100 |
| Chain Reaction | 515 | 2 | 6 | 630 | 21 | 69,690 | Beyond run 100 |
| Arcane | 515 | 2 | 6 | 603 | 20 | 62,831 | Beyond run 100 |
| Economy | 515 | 2 | 5 | 632 | 20 | 83,209 | Beyond run 100 |
| Horde farming | 515 | 2 | 7 | 645 | 20 | 83,372 | Beyond run 100 |

All eight modeled strategies afford a first purchase after run one. The formal average strategy reaches five total ranks one run sooner than the lower end of the target, while casual specialization takes 18 runs. Horde farming reaches Infested after run three and Outbreak by run 25. At run 100 it has invested 57,212 Gold versus 70,314 for the Economy strategy. Despite taking higher horde risk, its projected cumulative earnings remain close to Economy's in this model. These scenarios do not model the exceptional sustained 7,218-kill combo observed in the browser baseline.

## Performance and screenshots

Each performance row is the mean and 95th-percentile requestAnimationFrame interval across 90 samples in Chrome at 1440 × 900. The basic-load rows use the existing arena arrangement. The paired rows use an identical dense arrangement with speech off and with a mock recognizer listening. The load tests hold population stable while sampling.

| Scenario | Active zombies | Mean frame | Mean FPS | p95 frame |
| --- | ---: | ---: | ---: | ---: |
| Phase 02 baseline arrangement | 500 | 17.10 ms | 58.49 | 16.8 ms |
| Phase 02 baseline arrangement | 1,000 | 29.73 ms | 33.63 | 34.6 ms |
| Phase 03 same arrangement | 500 | 17.94 ms | 55.75 | 18.1 ms |
| Phase 03 same arrangement | 1,000 | 26.31 ms | 38.01 | 36.1 ms |
| Phase 03 dense, voice off | 500 | 18.32 ms | 54.59 | 18.2 ms |
| Phase 03 dense, voice off | 1,000 | 28.08 ms | 35.61 | 36.2 ms |
| Phase 03 dense, mock listening | 500 | 18.74 ms | 53.35 | 18.4 ms |
| Phase 03 dense, mock listening | 1,000 | 29.18 ms | 34.27 | 36.0 ms |

The independent 500-zombie samples ranged from 53.35 to 55.75 FPS and the 1,000-zombie samples ranged from 34.27 to 38.01 FPS. The final rerun's standard arrangement measured 59.79 and 37.37 FPS respectively. These samples describe steady animation on this host. Sustained effects and native speech capture remain unmeasured.

- [Desktop Mutation Lab](screenshots/phase03-desktop-mutation-lab.png)
- [Mobile Mutation Lab](screenshots/phase03-mobile-mutation-lab.png)
- [Desktop run settlement](screenshots/phase03-desktop-settlement.png)

## Known limitations

- Chrome touch emulation covers portrait and landscape. Real touch latency, Safari layout and device-specific storage behavior remain unmeasured.
- Voice regression uses a deterministic browser recognition mock. Actual microphone accuracy, native service overhead and availability remain unverified.
- A secure origin with browser storage and Web Locks is needed to persist progression reliably across tabs. Offline play uses the cached production app after the first load. [Web Locks specification](https://www.w3.org/TR/web-locks/)
- Gold income is skill-dependent. Scripted browser encounters demonstrate mechanics, and the economy model is for comparison across strategies. Neither establishes player-population retention or typical human income.
- Progress lives in this browser profile. Users can export JSON before clearing browser data or moving to another device.

## Phase 04 recommendations

- Record consensual human playtests across first-run, casual and sustained sessions. Use observed settlements and time to first upgrade to retune economy assumptions.
- Evaluate capstone pacing and whether high-risk horde tiers improve realized gold per minute across multiple skill levels.
- Test native English and Vietnamese microphone recognition on supported desktop and mobile browsers, including interruptions and offline fallback.
- Measure late-game frame pacing during sustained explosions on physical mobile hardware before raising the production population cap.
