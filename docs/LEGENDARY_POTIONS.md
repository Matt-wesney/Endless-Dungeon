# Legendary flask collection — refinement pass

## Rules and design intent

A vessel is permanent relic equipment, not a fifth ability or a second consumable economy. Equip it deliberately from Equipment (I); F spends one of the same four charges and shares the standard three-second cooldown, ward refills, recovery and save rules. Carrying a flask does not activate it. Its modest role-specific item stats compete with ordinary relics; the player gives up their current relic power to change their flask. A normal restorative flask still heals 60%.

Five roles make the choice meaningful: **Renewal** is a recovery specialist; **Ward** buys a short, non-stacking defensive window; **Ember** sacrifices healing for resource recovery; **Tempo** shortens specific ability recovery; **Rupture** converts a charge into a close-range attack. At 35% life or below, certain vessels gain their stated extra heal, measured before drinking. Healing and ember restoration cap at maximum. At full life a flask must offer a real benefit: at least 10% missing ember, a listed skill with at least 0.25s remaining, a reachable burst target, or a nearby threat with a ward that extends protection by over 0.15s. A ward never shortens existing immunity; a dodge does not shorten it either. Bursts hit only living targets within the stated radius plus body radius and line of sight, respect ordinary critical damage, and stagger non-bosses for 0.5s. A stronger existing stun is not overwritten.

Flasks are **additional** bounded item rewards: 8% ordinary kills, 35% elites, guaranteed on boss kills only if there is room under the ordinary item cap and an unowned eligible vessel. Existing equipment, gold, flask-charge drops and mandatory boss/cache rewards are preserved. Pick from missing native vessels first, then missing earlier ones; never future ones. Carried or grounded copies are excluded; selling one makes it eligible again. This is not a permanent collection journal and does not promise that every vessel can be acquired in one run.

## Catalog

| Chapter | Vessel | Role | Life (critical) | Ember | Ward | Skill recovery | Burst |
|---|---|---|---:|---:|---:|---|---:|
| The Ashen Threshold | Flask of the Last Hearth | renewal | 70% (90%) | 0% | 0s | — | — |
| The Ashen Threshold | Bellkeeper’s Blood | ward | 45% | 0% | 1.1s | — | — |
| The Ashen Threshold | Penitent’s Fire | ember | 40% | 55% | 0s | — | — |
| The Ashen Threshold | Vesper’s Last Light | rupture | 45% | 0% | 0s | dodge −1.55s | 100% / 3.2m |
| The Drowned Archive | Tincture of the Drowned Sun | renewal | 65% (80%) | 25% | 0s | — | — |
| The Drowned Archive | Archivist’s Living Ink | tempo | 35% | 65% | 0s | lance −1.05s | — |
| The Drowned Archive | Blackwater Pearl Elixir | ward | 50% | 0% | 1.25s | — | — |
| The Drowned Archive | Tidebreak Draught | rupture | 40% | 0% | 0s | — | 145% / 4m |
| The Cinderworks | Furnace Saint’s Ichor | rupture | 45% | 25% | 0s | — | 125% / 2.8m |
| The Cinderworks | Molten Oath | tempo | 35% | 0% | 0s | nova −4s | 110% / 3m |
| The Cinderworks | Banked Inferno | ember | 30% | 100% | 0s | — | — |
| The Cinderworks | Cold Iron Cordial | ward | 60% | 0% | 0.8s | — | — |
| The Pale Ossuary | The Regent’s Mercy | renewal | 65% (100%) | 0% | 0s | — | — |
| The Pale Ossuary | Bone Ward Tincture | ward | 40% (55%) | 0% | 1.35s | — | — |
| The Pale Ossuary | Draught of the Last Burial | tempo | 55% | 0% | 0s | dodge, lance −1.55s | — |
| The Pale Ossuary | Ossuary Choir Distillate | rupture | 35% | 35% | 0s | — | 170% / 3.4m |
| The Viridian Wound | Nectar of the First Seed | renewal | 60% (85%) | 30% | 0s | — | — |
| The Viridian Wound | Thornblood | rupture | 30% (50%) | 0% | 0s | — | 195% / 3m |
| The Viridian Wound | Heart of the Garden | ward | 45% | 0% | 1s | dodge −1.55s | — |
| The Viridian Wound | Verdant Rebirth | renewal | 55% (95%) | 0% | 0s | dodge −1.55s | — |
| The Astral Bastion | Fallen Star Elixir | tempo | 35% | 55% | 0s | nova −3.5s | — |
| The Astral Bastion | Tincture of the False Firmament | ward | 50% | 0% | 1.5s | — | — |
| The Astral Bastion | Astral Step | tempo | 40% | 20% | 0.65s | dodge, lance −1.55s | — |
| The Astral Bastion | Starless Comet | rupture | 35% | 0% | 0s | lance −1.05s | 220% / 3.6m |
| The Hollow Crown | Hollow Ambrosia | ember | 60% (100%) | 70% | 0s | — | — |
| The Hollow Crown | The King’s Last Vow | ward | 55% (70%) | 0% | 1.35s | dodge −1.55s | — |
| The Hollow Crown | Choir’s End | tempo | 40% | 40% | 0s | lance, nova −4.5s | — |
| The Hollow Crown | Dawn Unbound | rupture | 45% (65%) | 0% | 0s | dodge, nova −2.6s | 150% / 4m |

## Critique and response

- **Economy:** the initial replacement roll displaced authored opening gear (CI reproduced this). Replaced it with independently seeded bonus loot; the existing ground cap and reserved boss slot remain authoritative. No old assertion was weakened.
- **Choice quality:** initial variants were often numerical reskins, some dominated the baseline or each other, and three-second immunity on a three-second cooldown threatened encounter reads. Reworked all 28, capped ward duration at 1.5s, introduced critical-life recovery and partial cooldown reductions, tuned item stats by role, and kept important alternatives to full healing.
- **Control and clarity:** full-health burst flasks were unusable even against a nearby enemy, while a trivial ember deficit could consume a charge. Shared simulation/HUD eligibility now considers meaningful tactical benefits. Pickup cannot silently change F. The inspection puts effect bullets ahead of passive bonuses, gives explicit equip/charge/cooldown instructions, and uses a flask role label in the HUD.
- **Visual identity:** the initial version used the identical generic flask icon and orange cast burst. The revised seven silhouette profiles with each of their four metal fitting patterns assigned exactly once, unique enamel tints, chapter-specific metal palettes and role hallmarks form 28 authored designs. Both world drops and inventory portraits use the exact same fine-voxel geometry; the latter reuse the established CPU studio renderer. Materials are glazed enamel, worn metal and cork, not unimplemented transparent glass. A distinct double-ring tracks live immunity; burst rings use their real radius and vessel tint, and existing reduced-motion particle limits apply.
- **Audio and feedback:** avoid redundant legendary cast particles; use one chapter-toned chime and a restrained burst cue. Ground labels explicitly identify a flask and use bounded priority stacking so bonus equipment labels remain legible; item flavor is unique to each vessel.
- **Remaining evidence:** geometry connectivity, uniqueness and resource reuse tests are included, together with a separate validated browser fixture, native screenshots at 1280/1440/1920, an atlas assembled from all 28 actual inventory portraits, equipment and tooltip checks. These do not replace visual inspection of actual captures or representative human playtesting. The current numerical tuning is a first-pass design hypothesis, not a certified balance result. Existing save version 2 remains valid; no transient effect is persisted. All new art is original procedural geometry.

The first refinement CI verified all 28 effects, connected geometry, original loot regression and seven-chapter completion. A new pickup fixture erroneously counted only grounded drops even when automatic pickup had already collected them; the follow-up counts both locations, requires 32 real kills, checks the save, and asserts no automatic flask equip. The atlas and compact detail test intentionally preserve scrolling and verify each effect line and pinned action rather than demanding every stat fit simultaneously.

### Source-geometry visual critique

A local contact-sheet preview of all 28 voxel forms was inspected before the final sculpt pass. This was a separate CPU approximation of the source sculpture and portrait lighting, not a game screenshot. The first sheet exposed overly uniform corks, compressed silhouette differences, pale-on-pale bone/crown marks, and a flat color treatment. The final sculpt pass widens the canteen and reliquary, narrows the ampoule, differentiates square and hexagonal cross sections, adds four physically connected closures, gives each flask an authored deeper enamel tint independent of its bright gameplay effect color, and sets role marks into dark medallions. A second source-geometry sheet was inspected; stronger contrast and cap silhouettes were visible. All 28 locally sampled volumes remained connected. The production browser atlas and screenshots remain the required evidence for actual in-game lighting and UI review.

## Third pass — release-readiness repair

The preceding commit passed all 118 type/simulation/geometry checks and eight of nine browser suites. The general UI job passed its original 14 captures and input checks, then timed out opening an additional game context (one rendered frame, no recorded console exception). Its report and native 1280px HUD/equipment captures were retrieved and inspected. The potion-specific screenshots had not been produced. The new flask review has a separate browser process/job, retains the existing general UI suite and adds a dedicated filter, all 28 unique decoded native portraits, scroll and pinned-action checks, bounded tooltips, and real Q/F input with saved charge/resource assertions. This isolates the extra load rather than lengthening the original deadline or weakening existing checks.

**Tactical logic:** a ward's full-life eligibility now checks incoming projectile paths, time to contact, actual shared annular/sector damage footprints and occlusion; it excludes spent impacts and non-damaging effects. Nearby living, reachable enemies remain a deliberate preemptive-use allowance. Relic changes involving a flask are blocked during the shared cooldown, including while paused, preventing immediate equip/drink/unequip combinations. Other equipment remains swappable. Instant use does not overwrite the animation action of an ongoing attack or dodge. Ward visual lifetime accounts for its creation tick.

**Reward and persistence:** nearby vessels receive pickup priority, so a normal item cannot consume the final pack slot in the same collection step. Uncollected ordinary gear stays on the floor. A rare pickup requests a save after collection, not during the intermediate duplicated state. Stable flask power IDs refresh old draft names and lore on validated import without replacing earned stats, locks or instance IDs. This is not a general anti-cheat redesign.

**Clarity and visuals:** actual 1280px game captures confirmed the folio's constrained inspection column and small HUD ability slots. A dedicated Flask filter, chapter/role label, current F comparison and visible swap restriction give players the information they need in the existing layout. The HUD shows immediate capped healing and actual direct life/ember/recovery/ward/target results after use, separately from later kill/level rewards; the critical bonus is also called out in text. The existing approved 28 source sculptures are retained rather than introducing gratuitous geometry churn. Final native browser evidence and representative balance assessment remain distinct acceptance gates.
