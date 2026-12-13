# Late keeper encounter pass (Chapters IV–VII)

## Intent and scope

Preserve the seven-seal campaign and the bible's encounter lessons. This is an independent gameplay pass on main, complementing the separate Chapter II–III encounter work without inheriting that branch's older engine baseline. This does not introduce final boss models, new animations, full-length chapters, a new save format, or a claim of final balance.

| Keeper | Three attack families | Answer |
| --- | --- | --- |
| Ossuary Regent | Court of Witnesses, Silver Judgment, Ashen Verdict | Prioritize two announced support acolytes; move across a committed sweep's flank; use the inner ring space. |
| Mother of Thorns | Rootfall, Thorn Corridor, Bramble Crown | Move before the ground erupts; preserve a path between parallel pools; choose inner or outer safe ground. |
| Starless Sentinel | Meridian Volley, Starfall Passage (or Broken Meridian if blocked), False Constellation | Read two staggered volleys, cross a marked straight charge lane, exploit the gap in a radial fan. |
| Hollow King | Crown's Edict, The Unpaid Debt, Mercy's End | Recombine the ring, fan, sweep and targeted-ground lessons; the third phase layers one additional committed action. |

The Regent, Mother and Sentinel change phase at 50% health. The Hollow King changes at 65% and 30%. Transitions occur when the boss next reaches a normal action boundary, reset the pattern cycle and remove that keeper's previous projectiles and ground attacks, with a stationary 1.8s preparation-free interval. A surviving King that crosses both thresholds in a single burst enters phase II and commits at least one phase-II pattern before phase III. Lethal damage is never capped or denied; a sufficiently powerful build may kill the king before another phase can start. No unrelated encounter is erased. Attacks start only with line of sight within 12m; fixed target points never pursue the player after being marked. All attack families use the existing collision, armor, invulnerability, projectile and footprint code.

The Regent calls at most two living support acolytes on the first pattern of a phase, at preannounced floor points. Existing restored chapter-IV acolytes without an encounter ID count as witnesses and toward the cap, using the existing save representation. Witnesses are encounter pressure, not renewable loot: they grant no XP, gold, items, flasks, mercy healing or reward-bearing kill count. Defeating them still removes a threat and plays the normal death effect. A spawn is skipped rather than relocated if its point becomes unsafe at contact. The Sentinel's 5.5m charge uses four overlapping warning rings (radius 2.4m) covering its swept contact capsule; a blocked route instead uses a named volley. The straight charge stops on obstruction instead of sliding away from its warning. Hazards use existing bounded pulse timing and may persist briefly through recovery. The HUD displays committed intent, seal breaking, actual recovery, pursuit, stagger or waiting; it no longer labels a ready or distant keeper as recovering. A chapter-specific audio cue supplements shape and text rather than replacing them.

No new dependencies or assets. Transient attack intent and phase reset at a restored checkpoint as before. Existing saves remain compatible. This is encounter depth, not new character sculpture or verified hardware performance.

## Review gates

The new deterministic planner tests exercise all twelve pattern families across four seeds, timing bounds, phase variants, and committed ground positions. Integration tests use actual ward activation, damage, pause, phase cleanup, charge movement, summon caps and save restoration. The existing visual QA suite captures real authoritative warnings at the game camera and the final keeper HUD at 1280×720 and 1024×768; those are controlled fixtures, not human playtesting. The normal full-campaign agent and CI remain required for progression and regression review. Local clone/dependency access is unavailable; only the isolated planner checks were executed here. Do not merge before canonical checks and inspection of actual captures.

## Formal review corrections

Added a real Nova threshold-crossing regression with no forced boss timer resets, intermediate phase guarantee for a surviving King, unrelated-hazard preservation, status-state checks, and rewardless witness removal before and after restore. The controlled damage boost is a fixture, not a player balance measurement. Full canonical checks and runtime review remain required.
