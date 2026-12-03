# ZOMBURST · Phase 03

You control an energy field in a dark arena. The field stays active while held and tests the full swept path of each gesture, including brief swipes between simulation steps. Each enemy has its own pulse deadline, so pointer event frequency does not multiply field damage. The simulation runs at 60 fixed steps per second.

Thirty normal zombies enter along the boundary at the start. The 2 to 50 zombies-per-second wave schedule blends over four seconds before each breakpoint. Individual entries, clusters and waves share randomized interior destinations. Runners, tanks and exploders enter as the run advances. The last type leaves a triple-radius blast.

A kill immediately grants gold and XP and starts an orange death effect. Direct kills schedule an immediate damaging blast. Blast descendants always show a death effect and normally have a 70% chance to schedule their own damaging blast 80 ms later. The queue orders by simulation time and insertion order, with an 85-event budget per rendered frame. Events beyond the budget stay queued through the next frame or upgrade pause.

A combo remains active for 1.5 seconds after its last kill. At 10, 25, 50, 100, 250 and 500 kills the gold multiplier rises to 1.1, 1.25, 1.5, 2, 3 and 5. On expiration or run completion, the game awards the rounded difference between the multiplied and base gold once. Combo gold has a 4,500-per-run budget to limit sustained max-tier compounding. Combo and individual chain milestones have distinct announcements.

Below 125 of the normal 500-enemy cap, infection falls. Above the threshold it rises quadratically, with extra pressure from blocked spawn attempts. At 100% the run ends in defeat. Survive 300 simulation seconds to win. Personal best ranks legitimate settled runs by kills and persists in the versioned profile.

The XP requirement starts at 12 and scales by 1.23 per level. Each level freezes the simulation and offers up to three distinct upgrades, weighted by rarity and limited by rank caps. Overflow XP can immediately open a new choice. The arena unlocks only when all earned choices have been selected.

| Upgrade | Effect |
| --- | --- |
| Cursor Expansion | Adds 15% of base radius per rank |
| Destruction Power | Adds 1 field damage per rank |
| Rapid Pulse | Multiplies the interval by 0.88 per rank, with a 34 ms floor |
| Mega Blast | Adds 20% of base blast radius per rank |
| Blast Power | Adds 1 blast damage per rank |
| Chain Master | Adds 10 percentage points per rank up to 100% |
| Critical Blast | Adds a 12 percentage point chance per rank for triple blast damage |
| Double Detonation | Adds a 14 percentage point chance per rank for a delayed second blast |
| Lightning Chain | While held, zaps up to two targets per rank every 1.4 seconds |
| Toxic Cloud | Adds an 18 percentage point chance per rank to leave a damaging cloud on death |
| Gravity Well | While held, starts a temporary pull every 3.1 seconds, with pull strength scaling per rank |
| Fire Trail | Dragging leaves temporary, periodically damaging embers with damage scaling per rank |
| Arcane Haste | Multiplies each new cast’s cooldown by 0.9 per rank, with a floor of 7s Meteor, 6s Thunder and 10s Freeze |
| Meteor Expansion | Adds 20% of base impact radius per rank |
| Meteor Overload | Adds 30% of base Meteor damage per rank |
| Thunder Cascade | Adds five maximum Thunder targets per rank |
| Superconductor | Adds 25% of base Thunder damage per rank |
| Absolute Zero | Adds 0.5 seconds of Freeze per rank, capped at five seconds |

## Active skills

| Skill | Base cooldown | Effect |
| --- | ---: | --- |
| Meteor (1) | 15s | Hits for 12 damage within a 120-unit radius after 450 ms. Captures the current or last in-arena aim. Without aim, it picks the center of the densest nearby spatial neighborhood, or the arena center if empty. |
| Thunder (2) | 12s | Starts at the living zombie nearest aim and jumps up to 100 units between strikes, dealing 5 damage per zombie. It strikes at most 20 distinct targets across a burst of about 0.8s or until the chain runs out of targets. |
| Freeze (3) | 20s | Stops the movement of existing and incoming zombies for 3s. Spawns, infection, the timer, damage, and cooldowns continue. Frozen enemies shatter on death. |

All inputs use one cast path and a shared simulation-time cooldown per skill. Effects resume at the same simulation timestamp after a pause or upgrade. Skill damage enters the same death, gold, XP, combo and queued explosion pipeline as the cursor field.

Voice is a per-run opt-in. The router accepts finalized exact aliases, ignoring capitalization, punctuation, and repeated whitespace. The Web Speech adapter closes the current session when play is suspended and uses up to three automatic retries per interruption streak. A session token guards callback delivery across pauses and runs.

## Permanent progression and settlement

The Mutation Lab has 25 nodes across five branches. Each purchase sums the individually rounded costs for its sequential ranks. Prerequisites and wallet balance are checked against the current profile when the transaction runs. Every completed run updates lifetime records. Victory adds 20% after base and combo gold, or 30% with Golden Apocalypse. Gold Extraction, Golden Apocalypse's income uplift, and the selected Horde reward multiplier are already included in each zombie's base gold. Settlement floors the base and victory amounts once. Confirmed abandonment and debug runs contribute no gold or lifetime statistics.

Permanent upgrades and horde settings are snapshotted on entry. Cursor and blast flat bonuses are added to base before percentage modifiers. Fixed base gains such as field-radius ranks scale the base, then capstone and temporary factors apply. Cooldown reductions multiply, with skill-specific floors. Chance bonuses add and clamp to 100%. Freeze duration adds permanent and temporary seconds up to 6.5 seconds. Infection resistance scales positive growth, including blocked spawns. Natural recovery follows its original rate. Difficulty affects spawning, eligible elite composition, clustering, growth pressure and reward rates. It never raises the 500-enemy normal capacity.

Horde ranks unlock discrete presets. Normal remains available with no Horde reward premium. Infested requires Population rank 5 and Elite Mutation rank 1. Outbreak and Apocalypse add larger density and elite requirements. Extinction requires Endless Swarm and uses the full purchased density and elite limits. The selector shows exact requirements, late-wave elite chance, and how purchased Horde reward ranks affect each preset.

The profile contains one authoritative wallet and settlement sequence with a bounded recent receipt list. Cross-tab profile writes run under one exclusive lock, and a separate lock allows one active progression run per browser origin. The previous valid profile is backed up before each authoritative update. The first Phase 03 load imports validated settings and the historical best kill count from legacy storage. Reset retains settings, and import keeps a backup of the replaced valid profile. The game resumes from the last saved profile after reload, so active runs and pending gold do not resume. [Web Locks specification](https://www.w3.org/TR/web-locks/)

Tune simulation, wave, zombie, combo, infection and upgrade values in `src/config/balance.ts`. Active skill values live in `src/config/skills.ts` and microphone timing in `src/config/voice.ts`. Permanent effects and prices live in `src/config/permanent.ts`, with horde presets in `src/config/difficulty.ts`. The pure simulation uses a spatial hash for damage queries. Rendering maintains uniform object proportions across orientations and caps backing resolution. Render effects degrade independently from simulation. Audio uses synthesized tones with per-cue throttling and a global voice budget.