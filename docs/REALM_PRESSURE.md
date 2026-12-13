# Realm pressure · Drowned Archive and Cinderworks

## Design and scope

The existing compact campaign keeps its seven seals, fixed ward locations, authored encounters, and persisted discovery identities. Chapter II needs ranged repositioning and Chapter III needs machinery with a readable rhythm. This pass makes their environmental language mechanical, without introducing a mandatory puzzle, new save schema, or invisible collision.

| Realm | Sites | Warning | Radius | Raw damage | Recharge after warning |
| --- | ---: | ---: | ---: | ---: | ---: |
| Drowned Archive | 4 bronze drains | 1.4 s | 1.65 m | 18 | 8 s |
| Cinderworks | 4 iron vents | 1.5 s | 1.8 m | 23 | 8.5 s |

A site primes only within its radius plus 0.65 m, with unobstructed line of sight. The target is the actual grate, not a tracking attack. A committed warning produces one burst, never a recurring damage field. The existing authoritative circular hit test accounts for player radius, line of sight, armor, and dodge invulnerability. It uses the same world-space radius as the ground cue. No attack is silently resumed from a save: timers and effects reset on chapter entry, death retry and load. Pause freezes simulation time. A fixed list of eight sites and a bounded recharge map require no random draws, physics body, or new persisted entity.

The grates use low-profile original batched metal geometry, a narrow static material ring, and the existing exact-radius warning visual. A dashed minimap ring, contextual field notes, revised arrival descriptions, localized audio cues and small bounded particles provide redundant information. The two chapters also have contextual room descriptions and local encounter names; their counts, positions, types, and stable IDs are preserved.

## Compatibility and evidence

No layout, collision, checkpoint, item, save format, or enemy encounter ID changes. Existing v1/v2 checkpoints should retain their progress and receive a fresh warning if they later approach machinery. This is a local encounter-depth pass, not completion of either full production chapter. In particular, the dry causeways remain static and water does not simulate physics.

The new focused tests exercise location clearance, reachability, warning/contact timing, escape, cooldown, pause, checkpoint reload, and chapter isolation. The original seven-chapter and browser suites remain required. Local checkout and dependency installation were blocked by GitHub DNS in the authoring environment; CI must run the canonical checks. Runtime visuals, audio audibility, performance and balance still require review, not merely source inspection.

## Keeper encounter pass

Both keepers now use a three-pattern rotation with locked world-space attack plans, a text cue while winding up, an audio motif, and a recovery window of at least 1.4 seconds after the final warning. Targets are copied at commitment; late movement cannot move a warning. Floor-targeted circles use a tightly bounded projection and avoid overlapping relocated centers. An interrupted source cancels still-pending damaging strikes under the existing combat contract.

| Keeper | Pattern | Read and response | Phase two |
| --- | --- | --- | --- |
| Archivist | Catalogue Flood | Two lingering pools, one offset toward a flank; leave the marked floor | Third pool on the opposite flank |
| Archivist | Index Volley | A locked projectile fan, then a delayed pool | Seven projectiles instead of five |
| Archivist | Receding Tide | Annular wave; use its inner or outer safe space | Delayed circle at the original player position |
| Furnace Saint | Cross Vent | Four staggered vent locations around the keeper, with a central refuge | Rotates the array by 45 degrees |
| Furnace Saint | Hammerfall | A heavy centered slam; retreat beyond the circle | Delayed strike at the original player position |
| Furnace Saint | Exhaust Sweep | Opposite committed sectors; use either lateral flank | Increased second-sweep damage |

This pass deliberately does not change enemy health, weapon stats, the campaign gates, saves or boss reward economy. Pattern timing and damage are tuning candidates until actual play review. The new unit and integration tests are independent of Three.js and assert footprint, target commitment, phase variation, warning and recovery, annulus safety, lateral safety, and interruption.

### Browser regression coverage

The controlled development-browser visual review now triggers actual machinery warnings in both realms from validated checkpoint fixtures. It checks all eight authored ring meshes against simulation coordinates, asserts a single visible active warning in reduced-motion mode, verifies the paused warning timer, captures the real canvas, and resumes the simulation to assert exactly one armor-adjusted hit. This is targeted regression coverage, not a claim of completed art review or player-earned progression.

## Updated stacked base

This branch now incorporates the reconciled Legendary Arsenal base (including current main's flask systems and split mandatory campaign browser scenarios). The original realm pressure, keeper patterns, visual checks and regressions are retained. Environmental telegraphs remain source-less and are not cancelled by the enemy-source/stun gate; the current main combat-footprint helper remains authoritative. Both original branch histories are preserved. Combined CI must pass before integrating into main; this merge is not a new playtest result.
