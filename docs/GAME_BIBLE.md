# Endless Dungeon: The Hollow Crown

## Authority and scope

**Game bible v0.1 — established before production, December 7, 2026.**

This is the creative and systems reference for the project. The game is an original action RPG inspired by the immediacy, build expression, and dangerous exploration of the genre. Its setting, characters, art, names, sound, and implementation must remain original.

The owner's continuing requirement is **AAA ambition and exceptional care in every commit**. That requirement is operationalized in [QUALITY_BAR.md](QUALITY_BAR.md) and the repository's [AGENTS.md](../AGENTS.md). It is a standard of decisions and verification, not a declaration that an early build already has the resources, content, fidelity, or polish of a shipped AAA game.

This document distinguishes the **first playable pass**, the **production destination**, and **design targets**. A feature described here is not automatically implemented. The README and release notes must report the actual build, including limitations. Changes to the project's identity, campaign, combat model, or rendering approach require a recorded design decision and an update here.

## 1. The promise

> Descend through a buried world. Fight with purpose. Bring its stolen fire home.

You are the **Ashwarden**, the last member of an order that tended a city-wide network of sacred furnaces. Beneath a dying cathedral lies an empire buried by its own attempt to defeat mortality. Seven Ember Seals hold its fractured layers together. The **Choir Below** is awakening them, and the **Hollow King** is learning to speak through the living.

The player moves through richly lit, materially convincing environments built from finely resolved voxels. An armored silhouette, a white-hot weapon edge, and a brief clearing in the fog communicate more than a field of unreadable effects. The desired feeling is weight, danger, discovery, and a growing command of forbidden fire.

### Design pillars

1. **Every strike is readable and consequential.** Anticipation, contact, reaction, and recovery form a coherent event. Enemies obey the same language of commitment as the player.
2. **Voxels describe matter.** Small-scale chipping, layered masonry, fractured metal, eroded bone, and ash deposits create physical texture. Large toy-like cubes and noisy silhouettes fail the art direction.
3. **Build choices change decisions.** Equipment and passives support different attack rhythms, resource use, and risk tolerance. A choice must matter in play, not only on a stat screen.
4. **The descent has an authored shape.** Procedural variation lives within intentional routes, landmarks, encounters, and revelations. Seven chapters form one causal story.
5. **Atmosphere serves interaction.** Darkness, fog, bloom, and sound establish place while preserving enemy silhouettes, danger cues, navigation, and accessible UI.

### Product frame

| Topic | First playable pass | Production destination |
| --- | --- | --- |
| Platform | Desktop browser; mouse and keyboard; static deployment | Desktop-first release strategy selected after performance and content validation |
| Perspective | Elevated three-quarter action camera | Tuned camera, occlusion treatment, and configurable accessibility |
| Player | One Ashwarden combat kit | Several coherent archetypes or specializations, gated by proof of combat quality |
| Campaign | Seven compact playable chapters using a shared encounter framework | Seven authored chapters with unique traversal, enemy ecology, quests, cinematics, and substantial encounter variation |
| Visuals | Procedural PBR materials, dense voxel-derived detail, dynamic lighting, atmospheric effects | Photoreal material response and fine voxel surfaces supported by authored assets, reference matching, and measured budgets |
| Progression | Equipment, rarity, leveling, passive choices, persistent progress | Deeper item families, meaningful affixes, crafting, build respec, and carefully controlled endgame scaling |
| Play mode | Offline single-player simulation | Multiplayer is a separate product decision; no architecture claim that it is already supported |
| Audio | Original procedural sound and ambience where implemented | Authored sound library, spatial mix, layered music, performance, and dialogue |

## 2. World, tone, and story

### The world before the descent

The city of **Vesper** once maintained seven great furnaces. Each transformed a different human burden—memory, labor, grief, hunger, distance, power, and death—into an apparent blessing. Its king ordered the furnaces joined, believing a perfect circuit would make his people immortal. The circuit instead folded the city inward. The cathedral remains above ground; the rest became the Endless Dungeon.

The Ashwardens preserved the seals without understanding the bargain they sustained. Their last surviving keeper sends the player below when bells begin sounding from sealed graves. Each recovered seal restores a fragment of the city's history and also strengthens the voice of the imprisoned king.

The **Choir Below** consists of those whose selves were dissolved into the circuit. It alternates between collective prayer and disagreement. It can reveal truth without becoming a trustworthy guide. The **Hollow King** is a ruler emptied of individual desire, still pursuing an impossible promise to protect everyone forever.

### Tone rules

- Tragedy arises from choices, institutions, and failed care; gore alone is not atmosphere.
- NPCs speak concretely. Prefer a remembered bell, a flooded workshop, or a name scratched into stone to a paragraph of abstract prophecy.
- The player is competent but not invulnerable. Humor is sparse, human, and situational.
- Lore should enrich a route without stopping the action. First-pass delivery uses concise chapter text and readable journal entries; production can add performances and environmental storytelling.
- Do not use another game's distinctive terminology, recognizable characters, copied interface art, or proprietary assets.

### Campaign arc

The opening asks the Ashwarden to restore the seals. Chapters two through five expose what each seal costs. Chapter six reveals that the seals are also the king's prison. Chapter seven resolves the question: what deserves preservation when preservation itself has become cruelty?

The first pass concludes with a complete victory state after the Hollow King. Branching endings are a production goal, not required to pretend that the early campaign is complete narrative production. The future ending decision must be grounded in encounters and consequences the player has actually experienced.

## 3. Seven chapters

Each chapter must have a recognizable spatial landmark, a distinct palette and material language, a local combat lesson, and a boss whose readable behavior develops that lesson. Shared technical infrastructure is expected; interchangeable content is not the destination.

| Chapter | Place and visual identity | Story revelation | Encounter identity | Boss and climax |
| --- | --- | --- | --- | --- |
| I · **The Ashen Threshold** | Collapsed cathedral approach; cold slate, old brass, ash drifts, isolated amber fire | The bells are answering voices under the city. The order's wards are failing. | Teach movement, windups, priority targeting, first equipment, and recovery under light pressure. | **Bellkeeper Veyr**: deliberate strikes and an expanding bell shockwave teach spacing. Recover the first Ember Seal. |
| II · **The Drowned Archive** | Flooded records halls; oxidized bronze, wet stone, teal reflections, drowned shelves | The city erased memories of previous failed attempts at immortality. | Ranged pressure, safe repositioning, and threats that occupy space. | **Archivist of Tides**: volleys and marked pools force movement between attack windows. |
| III · **The Cinderworks** | Furnace galleries; black iron, scorched masonry, molten seams, orange heat | The city's promise relied on workers bound to its furnaces. | Alternating hazard windows and disciplined use of burst damage. | **Furnace Saint**: heavy slams, vent patterns, and a readable overload interval. |
| IV · **The Pale Ossuary** | Funerary vaults; chalky bone, silvered stone, pale dust, exhausted candles | Those called immortal continued to suffer without a means to die. | Target selection in mixed groups; interrupt or evade supporting threats. | **The Ossuary Regent**: summons and sweeping attacks turn target priority into the central test. |
| V · **The Viridian Wound** | Roots forcing their way through masonry; wet bark, verdigris, diseased green, abandoned gardens | Life has found a way into the circuit and is being consumed by it. | Constricting arenas, lingering danger, and planned escape routes. | **Mother of Thorns**: root eruptions and constricting zones reward patient positioning. |
| VI · **The Astral Bastion** | Fractured observatory and fortress; violet glass, dark steel, starlit dust | Restoring every seal will either bind the king again or return him whole. | Combined ranged and melee timing; overlapping but fair telegraphs. | **The Starless Sentinel**: staggered projectiles and directional charges demand mastery of dodge timing. |
| VII · **The Hollow Crown** | A throne suspended over the furnace circuit; black stone, crimson embers, restrained gold | The king preserved the city by denying it an end. The Ashwarden must stop the circuit's awakening. | Recombine learned patterns with recovery windows and an unambiguous final objective. | **The Hollow King**: escalating phases echo the descent without introducing unreadable surprise rules. Defeat produces a persistent campaign-complete state. |

### First-pass chapter structure

The compact campaign proves the complete progression loop. A chapter establishes a safe arrival point, presents readable local objectives, leads through combat and rewards, resolves a boss encounter, and permits onward travel. **Three local ward-seals** pace exploration and combat before unlocking the boss. Defeating the boss activates the exit; approaching it and pressing **E** advances to the next chapter. One of the seven great **Ember Seals** is the narrative reward at each chapter climax. If the implementation simplifies this structure, release notes must describe that honestly.

Progression gates must be functional. A chapter label alone does not count as a playable chapter. At minimum the first pass requires a distinct chapter configuration, reachable objectives, a completable encounter sequence, an identifiable boss, a reward, and a reliable transition. Production will replace repetitive staging with authored routes and systemic variations.

### Spatial design

Landmarks must support orientation from the action camera. Routes use a primary line, optional reward pockets, short loops, and deliberate combat clearings. Collision must match visible traversable surfaces. Decorative debris cannot create invisible choke points. The near side of a room should not conceal the player behind a full-height wall. Architectural occlusion is solved through cutaway geometry, height composition, or fading rather than by making all objects transparent.

## 4. Combat and player expression

### Core loop

Read the room → select a threat → commit an attack → evade or reposition → collect a meaningful reward → improve the build → choose the next risk.

The first combat kit is intentionally complete enough to test this loop. More abilities are not a substitute for a responsive, comprehensible baseline.

| Action | Role | Design rules |
| --- | --- | --- |
| **Cleave** | Reliable close-range attack; establishes weight and direction | Facing matters. Use an explicit arc and range. Contact feedback matches actual hits. Repeated presses cannot bypass recovery. |
| **Ember Lance** | Ranged answer to priority targets | Direction and travel are visible. Cost or cooldown prevents unlimited bypass of close combat. Collision and damage are authoritative in the simulation. |
| **Cinder Nova** | Area control and a moment of release | Its radius is legible. Strong feedback accompanies a meaningful cooldown. It is a tactical commitment, not constant visual clutter. |
| **Dodge** | Mobility and a short defensive window | Costs time or a bounded resource. Invulnerability, if present, has explicit duration. Cannot pass through forbidden boundaries. |
| **Restorative flask** | Recovery under pressure | Capacity, recharge, and cooldown are communicated. Healing cannot silently exceed maximum health. |
| **Interact** | Wards, loot, and chapter travel | Interaction range and current context are clear. Input never triggers an unrelated action behind a menu. |

### Timing targets

These are starting design ranges to tune through play, not claims about the current implementation:

- Basic attack: approximately 120–220 ms anticipation, a short active contact interval, and 180–320 ms recovery.
- Standard enemy attack: at least 450–750 ms of legible warning at initial difficulty; elite and boss patterns have proportionally clear preparation.
- Dodge: approximately 300–450 ms movement with a bounded defensive interval; a visible cooldown or resource prevents continuous immunity.
- Boss danger: use shape, motion, contrast, and sound in addition to hue. High-damage effects need stronger anticipation than ordinary attacks.
- Damage response: a brief reaction, particles with a coherent origin, optional restrained camera response, and a readable health change. Visual hit pause must not desynchronize gameplay.

An input must produce the intended state transition by the next appropriate simulation tick. Rendering frame rate must not change attack rate, enemy speed, cooldown duration, or resource regeneration. Simulation time pauses when gameplay is paused; hidden tabs must not accumulate an unbounded catch-up burst.

### Enemy roles

Use distinct silhouettes and behavior for approach, pressure, support, and area denial. The first-pass roster may share rigging and materials, but the role must be apparent through movement and attack. Avoid tracking attacks that remain locked to the player until their damage frame without a designed dodge rule. Enemies must recover after attacks and obey collision and arena bounds.

Bosses are encounters with readable loops, not simply larger health pools. Phase changes require a clear cue, a finite transition, and a valid path back to normal play. Death, victory, and chapter transition are mutually coherent states. The game must not keep damaging a player behind a victory or pause screen.

## 5. Progression, items, and economy

### First-pass progression

Experience produces levels and bounded improvements. Passive choices have explicit talent ranks and support several different priorities—for example damage, resilience, resource economy, and movement—while keeping calculations visible. The first equipment slots are **weapon, armor, and relic**. The player can inspect equipped items and compare relevant statistics before changing them. Unequipped items can be salvaged for gold; an item that remains equipped must never be removed by a bulk salvage action.

Loot uses clear rarity treatments, item names, and useful differences. A higher rarity is a distribution of possibilities, not an unconditional upgrade. The first pass should prefer a small comprehensible item model to a large collection of nonfunctional affix text.

### Production item direction

- Equipment families: weapon, armor, and relic slots, expanding only when each slot creates useful decisions.
- Item identity: base family, level or tier, rarity, and a small set of explicit modifiers.
- Affixes: distinguish additive from multiplicative behavior; cap runaway combinations; use one central calculation path.
- Build-defining rewards: alter how an ability behaves or how resources are used; they require dedicated balance and usability work.
- Economy: gold or salvage must have implemented sinks before accumulating as meaningless numbers. Trading, monetization, and a live-service economy are outside this first pass.

Damage, health, experience, rewards, and affixes must be data-driven. No item may grant a benefit that the combat model does not implement. The UI must display the same derived statistics used by the simulation. Save loading validates item values and progression bounds before applying them.

### Collectible wearable sets

The first wearable expansion introduces helmet and boots alongside chest armor, preserving independent weapon and relic choices. The Last Vigil is a three-piece armor set with a two-piece armor bonus and a complete-set Cinder Nova cooldown modifier. See [the wearable catalog and rules](EQUIPMENT_SETS.md). The wearable pass uses individually authored voxel portraits, ground sculptures and fitted character gear; the full-set Nova has a distinct bell cue and verdigris accent. Human visual and balance review remain separate gates.

### Legendary flask collection

Legendary flasks are reusable vessels in the existing relic slot, not an extra slot or independent consumable economy. Four chapter-themed vessels per realm alter the F-key ability using the same four charges, three-second cooldown and ward refills. They support five tactical roles: renewal, ward, ember, tempo and rupture. Stronger healing is conditional on critical life; short protection is never additive, and offensive/resource options need a meaningful tactical benefit at full life. Optional bonus drops preserve ordinary equipment and mandatory boss/cache rewards, and prioritize unowned native vessels before earlier ones. Authored fine-voxel silhouettes, contrasting fittings, lore and exact effect readouts communicate each role without requiring color alone. Relic changes involving a flask wait for its shared recovery to finish; rare pickups prioritize a nearby vessel when pack space is scarce, save it promptly, and never auto-equip it. See the [flask catalog and review](LEGENDARY_POTIONS.md) for rules and first-pass tuning. Human playtesting and visual review remain required.

### Failure and recovery

Death must provide an understandable route back into play. The first pass uses checkpoint recovery and automatic saves at documented checkpoints, retaining validated progression according to its save policy. Avoid severe economic loss while encounter balance is still experimental. Production penalties are a later design decision, supported by playtesting rather than genre habit.

## 6. Visual and audio direction

### Voxel material language

The target is **fine voxel construction with physically convincing rendering**. Voxel resolution is chosen by screen coverage and silhouette needs. A hero's armor should read as plates, seams, dents, and trim; a column should read as weathered masonry with a coherent load-bearing structure. The voxel grid is a means of representing matter, not the visual subject.

Use fine surface sampling around hero assets and damaged edges. Eliminate internal faces or batch repeated cells where practical. Avoid building every visible surface from one oversized cube, applying random color per cell, or using uniformly sharp silhouettes for all materials. Fine detail must survive the chosen camera distance; detail that only adds shimmer or draw cost should be removed or filtered.

Materials separate base color, roughness, metallic response, emissive energy, and surface normal detail. Stone is not polished metal. Wetness changes roughness and color coherently. Gold is used sparingly to preserve its significance. Emission communicates heat or magic and must not erase surface detail through bloom.

### Lighting and composition

- A cool ambient environment and restrained warm practical lights establish the opening chapter's language.
- Each chapter has a deliberate palette, supported by material and encounter changes.
- The player, threatening enemies, interactables, and traversable space remain readable at default settings.
- Shadows ground objects. Fog establishes depth. Neither may obscure a lethal tell.
- Camera effects support contact and atmosphere; screen shake, flashes, and strong postprocessing need adjustable intensity as they mature.
- Establish visual reference frames from real runtime captures. Concept images never count as proof of implementation.

### Interface

The interface should feel like engraved metal, worn parchment, restrained glass, and ember-lit instruments without sacrificing clarity. Typography has a clear hierarchy. Small labels and decorative borders do not compete with combat. Health, resource, cooldowns, objectives, and boss state remain visible during action. Menus have real controls, clear focus, readable hover/selection states, and an obvious close action. Do not ship buttons that only imitate functionality.

### Audio

Sound should locate danger, distinguish materials, and reinforce timing. Weapon contact, enemy windup, spell release, injury, pickup, and chapter completion are separate events. Ambience and music leave room for combat cues. Start audio only after user interaction, respect mute and volume settings, and fail gracefully when audio is unavailable. Original synthesized sound is acceptable for the first pass when labeled accurately; it is not a substitute for the eventual authored mix.

## 7. Engine and content architecture

The first engine is a **custom TypeScript gameplay runtime using Three.js for WebGL2 rendering and Vite for development and static builds**. We own simulation, player state, combat, progression, chapter rules, voxel generation, presentation integration, and save behavior. Three.js owns the underlying rendering abstraction. This is not a claim to have written a new graphics API or a native AAA engine.

Separate simulation from rendering and DOM state. Keep authoritative combat rules deterministic where practical with seeded randomness and a bounded fixed-step update. Content belongs in typed data, not scattered UI conditionals. Rendering may interpolate and add non-authoritative presentation variation. Resource disposal, scene transitions, pause behavior, and error states are part of engine work.

The first pass needs repeatable builds, strict type checking, meaningful simulation tests, and a browser smoke path. The architecture should make it possible to change art, tuning, or chapter layouts without rewriting combat. Multiplayer, full destructible terrain, native platform support, and a proprietary editor are future evaluations, not hidden commitments.

### Persistence contract

Save data has an explicit version, validated shape, bounded numeric values, and safe defaults. Corrupt or unavailable browser storage must not prevent play. A save should preserve player progression and an understood checkpoint; it need not serialize every transient particle or enemy state. Do not claim exact mid-combat restoration if the system restores a checkpoint. Provide deliberate new-game/reset behavior with protection against accidental loss.

## 8. Accessibility and usability

Desktop mouse and keyboard are the first supported input path. Document controls inside the game and in the README. Menus must be operable without fighting live gameplay input. Focus loss clears held input, and modal screens pause or explicitly isolate combat.

Do not rely only on red/green differences. Pair objective colors with shape, icon, text, or motion. Support mute and sensible quality settings in the first pass where possible; adjustable motion, remapping, controller support, scalable text, and comprehensive accessibility review are production work. Unimplemented options must be absent or explicitly identified in documentation, never decorative toggles.

## 9. Completion criteria

The first large pass is successful when a player can start a new run, understand the controls, fight, improve the Ashwarden, progress through all seven compact chapters, defeat the final boss, observe a completion state, and resume valid saved progression without a critical blocker. The codebase must support repeatable builds and further production work. The result is still an early playable foundation.

The production destination additionally requires authored campaign depth, validated performance on target hardware, professional asset and audio production, broad accessibility, robust balance, content review, and sustained playtesting. [PRODUCTION_ROADMAP.md](PRODUCTION_ROADMAP.md) describes that route. The commitment is to carry the quality standard forward while reporting the evidence honestly.

## 10. v0.2 production opening decisions

**Recorded December 7, 2026, after the seven-chapter first playable foundation.** This addendum records the production opening pass while preserving the v0.1 vision above. It advances the Ashen Threshold and shared campaign systems. It does **not** declare milestone M3 complete, seven fully authored production chapters, photorealism, or shipped AAA quality.

### An arrival with a place in the story

Chapter I now begins at **the Last Hearth**, south of the original narthex, with a quiet introduction to movement, a nearby memory, and Keeper Mara's instruction to follow the names the order preserved. Pilgrim's Steps leads toward the first vigil and the Broken Nave. A western passage opens an optional branch into **Ilyra's Reliquary**, where **Sister Ilyra, the Unburied** guards a record of people denied a burial. Eleven named regions establish the opening route and its threshold spaces. The three ward-seals and Bellkeeper progression retain their role in the seven-seal campaign.

Ilyra represents failed care rather than arbitrary treasure guarding: her unfinished burial ledger connects the opening's lost names to Vesper's refusal to mourn. The final chapter's new memory places the King's promise beside his child's grave. That personal origin explains the promise without excusing what it became. The Choir's final request remains permission to rest, consistent with ending the circuit's coercion.

### Discoveries with persistent consequences

Each of the seven chapters now contains **two collectible memories and one guarded reliquary**: 14 memories and seven caches across the compact campaign. Memories are physical, collider-backed objects that add readable journal entries once. Reliquaries have named guardians, a clear blocked/available interaction state, actual item and gold rewards, and a pack-capacity check before opening. The prompt and E action use one authoritative selection rule. Collected IDs, opened caches, and visited regions survive death, checkpoint reload, and chapter travel.

The memories support the established causal arc: names suppressed, labor consumed, mourning forbidden, living growth exploited, a false sky revealed, and the King's promise finally released. These are authored environmental discoveries. Voiced scenes, branching quests, cinematic performance, and the full production population of each chapter remain later work.

### Relics that change a decision

The relic slot now supports three implemented powers. **Echo of the First Flame** repeats Cinder Nova at its original position after 0.7 seconds with half damage and a smaller radius, rewarding control of a chosen space. **The Bell's Second Voice** grants Ember Lance four pierces and one nearby-target ricochet with reduced subsequent damage, rewarding target grouping. **Footsteps of the Furnace** leaves up to six brief damaging patches along Ashstep, turning a movement choice into temporary area pressure. These effects are simulation rules with explicit timing and bounds, not descriptive affixes alone.

Only the equipped relic supplies its power. The player can compare the power with ordinary statistics and protect an item with a persisted lock; salvage rejects equipped and protected items. Power balance and the depth of resulting builds still require human playtesting. The opening boss receives clearer authored bell rings, locked sweeps, and staggered marked strikes rather than relying on additional health alone.

### Presentation and compatibility decisions

Six sculpted voxel profiles now distinguish the Ashwarden, husk, stalker, acolyte, brute, and boss. Layered plates, cloth, skeletal forms, hands, knees, feet, and role-specific weapons are merged into one cached skinned surface per role. Each actor owns an articulated skeleton while sharing its role's geometry and a common material. Motion uses actual movement and action state for anticipation, contact, recovery, casting, dodge, hurt, and collapse. Fine surface sampling and articulated proportions advance the voxel direction; these procedural rigs still require game-camera review and further authored animation. The seven bosses share the current boss sculpture.

Original procedural audio adds chapter tonal sketches, a small fixed harmonic/air bed, local encounter response, sparse phrases, material-sensitive footsteps, discovery/relic cues, and the Bellkeeper's toll. Short cues share a 24-voice ceiling; six continuous sources are separate and fixed. Gesture unlock, exact mute, menu ducking, suspension handling, and cleanup remain requirements. This is a restrained adaptive synthesis pass, with subjective mix review and future authored production audio still required.

Save version 3 records five equipment references and wearable identities in addition to the discoveries, item protection, relic powers, and authored encounter identities introduced in v2. Valid version 1 journeys migrate without inventing collected lore or discarding earned progression. The opening checkpoint moves to the Last Hearth when no ward has been bound, and legacy entities displaced by new physical discoveries receive a bounded nearby-floor correction. New optional guardians are introduced once. Restoration continues to use the last checkpoint, preserving progression rather than claiming exact mid-combat continuation.

The permanent quality bar applies to this pass and every following commit. Structural animation/audio tests, simulation and migration tests, actual browser captures, playability review, and honest limitations remain separate kinds of evidence. None substitutes for the remaining production art, encounter depth, balance, accessibility, and hardware measurement.
