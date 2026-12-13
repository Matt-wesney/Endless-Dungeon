# Engine architecture

## What this engine owns

The project uses a custom TypeScript gameplay runtime over Three.js, with a DOM interface and a Vite static build. The custom layer owns simulation, collision and navigation, chapter rules, combat, progression, save validation, voxel construction, presentation coordination, and procedural audio. Three.js supplies the rendering API, scene graph, materials, and associated rendering utilities.

The current presentation is a hybrid: sculpted voxel actor meshes use skeletal animation within batched architectural geometry and PBR materials. The v0.2 production opening pass expands the Ashen Threshold and adds discovery and relic systems across the seven compact chapters. This is a step toward the production destination, not completion of the full vertical-slice milestone or AAA fidelity. The remaining asset, animation, authored campaign, and hardware-validation work is described in the roadmap.

The runtime uses Three.js rather than implementing a graphics API. It has planar gameplay collision and a hybrid environment, not a fully voxelized destructible world or a custom global-illumination solver.

## Ownership boundaries

| Area | Source | Responsibility |
| --- | --- | --- |
| Application lifecycle | `src/main.ts` | Browser startup, user actions, input routing, frame scheduling, storage boundary, and coordination of game, presentation, audio, and UI |
| Authoritative game | `src/game/engine.ts` | Fixed-step updates, player/enemy behavior, combat, projectiles, area effects, objectives, rewards, death, chapter transitions, and event emission |
| Shared contract | `src/game/types.ts` | Typed state, input, actor, item, world, and event definitions |
| Content | `src/game/content.ts` | Seven chapter identities, palettes and lore; 14 collectible memories; three relic powers; skills, talents, and bounded progression constants |
| Spatial layout | `src/game/world.ts` | Authored rooms, named regions, physical discoveries, guardian encounters, and seeded obstacle dressing |
| Interaction selection | `src/game/interaction.ts` | Shared proximity, line-of-sight, guardian, inventory, and flask-refill rules for both UI prompts and actual interaction |
| Navigation | `src/core/navigation.ts` | Walkability, collision substeps, line-of-sight sampling, cached navigation grids, and A* routing |
| Math and randomness | `src/core/math.ts` | Small geometry helpers and the serializable Mulberry32 random stream |
| Items and stats | `src/game/progression.ts` | Item generation, salvage values, experience thresholds, player creation, and one derived-stat calculation path |
| Portable checkpoint files | `src/platform/checkpoint-files.ts` | Bounded file reads, full isolated simulation validation and supported-version normalization before preview |
| Save format | `src/game/save.ts` | Encoding and strict, versioned validation before state restoration |
| Renderer | `src/engine/renderer.ts` | Scene/camera/render pipeline, visual synchronization, effects, quality settings, and graphics lifecycle |
| World presentation | `src/engine/world.ts`, `world-landmarks.ts` | Materials, instanced architecture, placed realm landmarks, discovery objects, shrines, lights, and the exit portal, derived from the collision layout |
| Actor presentation | `src/engine/actors.ts`, `actor-sculpt.ts`, `actor-motion.ts` | Public actor API, cached sculpted voxel geometry, independent skeletons, per-surface PBR attributes, and procedural articulated poses |
| Voxel mesher | `src/engine/voxel.ts` | Material-indexed volumes, shape sampling, exposed-face extraction, and local vertex occlusion |
| Architectural cells | `src/engine/geometry.ts` | Closed, outward-facing chamfered stone cells and dressed floor slabs with bounded triangle budgets |
| Desktop input | `src/engine/input.ts` | Camera-relative movement, latched pointer/key presses, world picking, and focus cleanup |
| Materials | `src/engine/materials.ts`, `material-textures.ts` | Original coordinated albedo, tangent-normal, and roughness maps for stone, wood, metal, and bone; Three.js PBR material families |
| Audio | `src/engine/audio.ts`, `audio-score.ts` | User-unlocked synthesis, chapter tonal sketches, local encounter pressure, event cues, footsteps, volume, voice limits, and disposal |
| Interface | `src/ui/interface.ts`, `styles.css`, `icons.ts` | HUD, panels, focus behavior, input isolation, minimap, settings, and original SVG iconography |

Dependencies flow toward the game contract. The simulation does not import Three.js or the DOM. Presentation reads game state and consumes `GameEvent` messages; it does not decide whether a hit occurred or whether an exit is unlocked. UI actions call the game/application boundary instead of editing stats directly.

## Simulation and frame lifecycle

The game advances at a **60 Hz fixed step**. The browser supplies elapsed frame time and a typed `InputFrame`; the game accumulates bounded time and advances complete simulation ticks. Rendering can run at a different frequency. Attack timing, damage, regeneration, movement, cooldowns, and AI remain simulation concerns.

The intended frame order is:

1. Read and normalize current input, including aim and optional ground destination.
2. Block gameplay input while a modal or nonplaying state owns interaction.
3. Advance the game through its bounded fixed-step update.
4. Drain events for damage feedback, sound, notifications, and save requests.
5. Synchronize rendering, audio, and HUD with the resulting state.
6. Render the frame and schedule the next one.

One-shot inputs and held inputs have different semantics. A single interaction should not repeat for every catch-up tick. Focus loss clears held controls; pause and hidden-tab handling avoid unbounded catch-up. A click destination remains current only while input supplies `moveTarget`: ordinary mouse release preserves it, while attacks, interruption, and pause cancel it. Pointer capture and `event.buttons` reconciliation handle outside releases and button chords. Phase changes are explicit: `menu`, `playing`, `paused`, `dead`, `chapter-complete`, and `victory`.

Graphics context loss suspends rendering and pauses the descent. Restoration keeps an existing menu and requires the player to resume; a premature resume request cannot restart combat. A fatal frame exception cancels future frames and disables automatic/pagehide saves so the last good checkpoint survives the reload action.

### Determinism boundary

Authoritative random decisions use the game's seeded random stream. The stream state is serializable. The world has authored chapter layouts with seeded dressing; it does not claim to generate arbitrary connected dungeons from unconstrained random rooms.

Presentation can use independent randomness for effects such as synthesized noise. It cannot feed that variation back into damage, loot, or navigation. Fixed-step reproducibility supports testing, but it is not a claim of a network rollback protocol or cross-platform bit-identical multiplayer simulation.

## Navigation and collision

Rooms describe the traversable floor as a union of rectangles. Circular occupancy checks sample a character's boundary against that floor and test the same obstacle positions and radii used by presentation. Movement is subdivided so fast dodge motion cannot simply jump through a pillar. Failed diagonal movement can slide along an allowed axis.

Ground-click navigation first checks direct line of sight, then uses a cached grid and eight-connected A*. Diagonal moves cannot cut blocked corners. Requested points are adjusted to nearby walkable space where possible. Caches are keyed by world and a conservative radius bucket, so a replaced chapter layout can be garbage-collected.

This is planar action-RPG navigation. Rendered steps, floors, and decorative height do not imply a complete 3D rigid-body simulation. Future vertical traversal requires a deliberate extension of both collision and navigation.

### Regions and physical discoveries

The opening begins in the Last Hearth at `(0, 43)`, continues through Pilgrim's Steps into the existing narthex/nave route, and adds an optional western passage and Ilyra's Reliquary. Chapter I has eleven named room regions. When rooms overlap, `regionAt` chooses the smallest containing room, giving thresholds a deterministic identity. Other chapters retain their compact routes with named regions.

Every chapter has two memory objects and one guarded reliquary. Their IDs belong to typed content. The 14 memories and seven caches have matching circular obstacles; interaction checks aim at the near edge of the collider rather than incorrectly testing line of sight into its solid center. `getInteraction` chooses the nearest eligible context and returns its action or blocking reason. The same function drives the E action and the visible prompt, preventing separate UI and gameplay interpretations.

Memory objects become used and append a memory ID once. Caches require their named encounter guardians and nearby threats to be cleared, and require room in the pack before awarding an item. Opening one awards an actual relic and gold, marks its ID collected, and requests a save. Discovery state also records visited/current region IDs. These are authored interactions with persisted outcomes; they do not constitute a general quest scripting system.

## Voxel and rendering pipeline

### Volumes and surface extraction

`VoxelVolume` stores material IDs in a bounded `Uint8Array`. Zero is empty. Boxes, beveled boxes, ellipsoids, and predicates sample authored shapes into a dense local volume. Current actor parts use cell sizes around **2.3–4.0 cm**; the volume default is **5.5 cm**. Resolution is a content decision, not a promise that every part of the world uses that cell size.

`meshVoxels` runs on the CPU. It emits a quad only when a solid cell borders empty space, batches indices by material, computes local corner occlusion, and returns a Three.js `BufferGeometry` with normals, UVs, colors, bounds, and useful counts. Internal faces are removed. Adjacent coplanar faces are **not greedily merged** in this implementation.

### Actor sculpture and skinning

`ActorFactory.create(kind)` preserves the renderer-facing API. Six roles—player, husk, stalker, acolyte, brute, and boss—have distinct proportions, heads, armor/cloth layers, and weapons. Their voxel parts are constructed once, transformed into a shared bind pose, and merged into a single geometry per role. Intermediate part geometries are disposed after merging. The retained cache is bounded to these six roles.

Each instance has one `SkinnedMesh`, one shared surface material, and its own 19-joint skeleton. Chest, head, shoulders, elbows, hands, hips, knees, ankles, weapon, and mantle articulate without rebuilding geometry. Vertices carry normalized rigid skin weights; color includes local voxel occlusion, and a separate attribute carries roughness, metalness, and emission. Shader customization preserves distinct steel, brass, cloth, bone, and ember responses within one surface draw per actor. Shadow and postprocessing passes can add their own work; the surface count is not a complete frame-cost measurement.

`ActorVisual.update(actor, dt, time, motion)` uses actual travel for gait and authoritative windup/attack/hurt/dodge state for motion. The player's `lastAction` selects cleave, lance, or nova, including a spell that interrupts a longer cleave timer. Cleave contact is aligned with the simulation's 0.12-second delay. Enemy preparation precedes release/recovery; a dead actor falls and a restored living actor clears that pose. Reduced motion dampens cosmetic bob, breathing, and recoil while preserving action readability.

Conservative local bounds cover the authored poses without measuring every deformed vertex each frame. Skeleton bone textures have per-instance lifetime; disposing an actor releases its skeleton without invalidating living actors' shared sculpture or material. The factory owns final disposal of those shared resources. The renderer retains at most 16 defeated enemy presentations for a short collapse/ash departure, with chapter replacement releasing them immediately.

These are procedural articulated rigs with rigid segmented weighting and a simple mantle joint. They are not motion-captured performances or simulated cloth. The seven bosses currently share the boss role's underlying sculpture; chapter patterns, setting, and identity supply their encounter differences. Actual game-camera review remains necessary to assess silhouette, foot contact, clipping, and attack readability.

### Environment construction

`WorldVisual` consumes the same `WorldLayout` as collision. Floor, boundary, and prop generation therefore share a source of spatial truth. Repeated architectural pieces are grouped into material/spatial batches and rendered with `InstancedMesh`. Stone cells use closed 44-triangle chamfer geometry. Fine voxel details, chamfered architectural pieces, traditional primitives, and shader effects coexist deliberately. A bounded pool of seven local lights follows the nearby visible braziers.

`RealmLandmarks` adds memorials, supported rose windows, the Bellkeeper's cast bell, archive mechanisms, boilers, ossuary niches, thorn roots, astronomical rings and the throne. Substantial decorative solids stay beyond traversal; discovery chests and lecterns instead match explicit simulation colliders. Window and boiler placement checks their full rotated support footprint against every room, with bounded local adjustment when adjacent rooms overlap. This prevents a prop whose center is outside one room from protruding into another. Floor ornament remains shallow. The world owns and disposes the resulting cached geometry, materials and instanced resources.

Materials use base color, metalness, tangent-normal detail, roughness, and emission through Three.js `MeshStandardMaterial`; the Drowned Archive's water uses `MeshPhysicalMaterial`. Four original surface families generate coordinated, periodic 256×256 albedo, normal, and roughness maps, keeping wear and material response related. Metal patina, stone fissures, wood grain, and bone fibers use separate functions. The world owns each map's lifetime. Chapter palettes and wetness parameters then distinguish the environments. These are generated PBR materials, not scanned assets or proof of finished photorealism.

The renderer owns scene-level lighting, camera behavior, effects, and quality decisions. Quality settings must change real rendering cost while preserving the geometry and danger information required to play. Runtime captures and hardware profiling, rather than shader names or voxel counts, determine visual and performance acceptance.

## Combat, progression, and chapter flow

The Ashwarden has a melee attack, ranged lance, area nova, dodge, and restorative flask. The simulation owns their ranges, costs, cooldowns, collisions, and damage. Effects and sounds follow emitted events. Enemy and boss behavior belongs to the same authoritative update.

Each chapter uses three ward-seals to pace the approach to its boss. Defeating the boss opens the onward route. Chapter seven resolves to a campaign-complete state. Content and presentation provide the seven chapter identities while the progression framework remains shared.

Equipment occupies weapon, armor, and relic slots. Inventory records use stable IDs. `deriveStats` is the common calculation path for equipped modifiers, talents, level scaling, and the values shown to the player. Salvage value and item generation are data-driven. A visible item affix must have a matching rule in that calculation path.

Item protection is a persisted `locked` flag checked by `salvageItem`; equipped or locked items cannot be salvaged. Relic powers are typed IDs on the equipped relic, with effects resolved by the game rather than inferred from item text:

| Power | Authoritative behavior |
| --- | --- |
| `nova-echo` | Schedules a second nova at the original cast position after 0.7 seconds, with 50% damage and 80% radius; no second resource cost |
| `lance-chain` | Gives the lance four pierces and one redirection toward an unhit enemy within six meters; damage falls by 25% after the ricochet |
| `ember-trail` | Leaves up to six short-lived patches along Ashstep, each applying 20% weapon damage every 0.5 seconds for a 1.6-second lifetime |

Delayed echoes, ricochet target IDs, and trail counters are transient combat state. Resetting or changing the chapter clears them. The item and its selected power persist. The Bellkeeper's opening encounter now uses outward bell rings, locked directional sweeps, and staggered marked strikes; these remain simulation-defined damage shapes whose rendering and sound must agree with their safe spaces.

## Persistence and recovery

The current save format is **version 3**. Encoding records the seed, random-stream state, IDs, chapter, player progression, inventory and equipment references, talent ranks, surviving encounter identities, activated ward-seals, boss state, checkpoint, ground loot, run statistics, time, and discovery progress. Items include optional validated power IDs and protection flags.

Loading validates before mutating the running game. Checks include payload size, supported version, finite bounded numbers, chapter range, valid item slots and stat keys, unique item/enemy IDs, equipment ownership, talent budgets, seal IDs, and consistency between boss and chapter-completion states. Invalid saves return a failure result rather than being partially applied.

Discovery validation accepts only known IDs from the current and earlier chapters, rejects duplicates, and requires a nonempty current region to belong to the current world and its visited list. Item IDs are unique across inventory and ground drops; numeric enemy/drop IDs share a separate validated namespace. Ground rewards are bounded to 96 ordinary item drops plus one reserved boss reward, 64 coalesced gold piles, and 12 flasks. The encoder, production rules, and decoder share these limits.

### Legacy migrations (versions 1 and 2)

Valid existing version 1 saves pass common progression/item/encounter validation before migration. The decoder starts their discovery record empty, preserving the distinction between progress earned earlier and new lore. A chapter I journey with no bound ward moves its old `(0, 25)` checkpoint to the new arrival `(0, 43)`. If an added discovery collider overlaps a legacy enemy spawn or loot position, restoration may move it to walkable floor within two meters; failure to find valid nearby space rejects the load.

Migration associates legacy enemies with nearby compatible authored encounters where possible. New optional cache guardians are introduced once for an active journey. A migrated save is written as version 3, so subsequent loads preserve those encounter results and never repeat migration. The decoder-only `migratedFrom` marker is rejected in all input and is never emitted in a new save.

Version 2 saves receive empty helmet/boots fields if absent; all five equipment references are required in v3. Wearable identities must match their slot and unlock chapter; duplicate set identities are rejected across inventory and ground loot. Unclaimed set drops travel to walkable arrival floor on chapter advance. V3 checkpoints cannot be loaded by pre-expansion builds. Before overwriting a valid v1/v2 browser checkpoint, preserve the exact original bytes in `endless-dungeon:checkpoint:pre-v3`; if backup fails, keep the old active checkpoint and retain the new one for the session. Save files exposes the original download for import in an earlier compatible build. If already rolled back, use the browser's storage inspector to export the pre-v3 value as a JSON file, then import it through Save files.

Restoration is **checkpoint-based**. Transient projectiles, effect timers, individual enemy combat damage, and the exact mid-attack pose are not an exact-world snapshot. Surviving enemies are represented by their identities and spawn positions. Do not change the README to promise exact mid-combat continuation unless the format and restoration logic are extended to provide it.

Browser storage is a boundary concern: unavailable storage, quota failures, malformed values, and unsupported versions must leave the player able to start a new run. A deliberate new-game action confirms replacement of an existing checkpoint. Browser-local saves belong to the current origin and browser profile; there is no account or cloud synchronization in this pass.

### Portable checkpoint files

The title and pause menus expose Save files. File reads are bounded to 720 KB before allocating their text; the save decoder retains its 180,000-character limit. A separate GameEngine applies the full load contract, including reachable checkpoint and entity positions and supported v1 migration, without touching the live run. The UI previews normalized data and invalidates asynchronous reads when the player closes or changes panels. Only explicit import confirmation applies the serialized candidate, with a second full validation.

Downloads use a JSON Blob and a temporary object URL, which is revoked after the download starts or during application hot disposal. Downloading does not replace browser storage. A confirmed import writes the new checkpoint, refreshes title/scene state, and returns input to the world. If storage rejects the write, the UI clearly reports session-only play and retains the ability to download a portable checkpoint. Save version 3 uses the existing storage keys.

## Audio lifecycle

`AudioEngine.unlock()` is called from a user gesture. It creates or resumes the Web Audio context and fails quietly if audio is unavailable. The graph combines restrained ambience and one-shot effects through a compressor and master gain. Volume zero reaches exact silence through a short ramp.

The graph has exactly six persistent sources: one filtered air bed and five quiet harmonic partials. Seven original tonal sketches specify root, voicing, air texture, sparse note sequences, and footstep filtering. Nearby living enemies drive a bounded pressure value, with heavier contribution from elites and bosses. Slow gain/filter changes and a restrained pulse respond to that pressure. Exploration leaves room for sparse two-note phrases; it is not an always-playing melody. A single shared, procedurally generated short room impulse provides a quiet reverberant return.

The graph allows at most 24 active one-shot voices, reserving headroom for significant cues. Combat, discoveries, footsteps, score notes, and pulses use that same pool. Each voice stops and disconnects on completion. Footsteps follow measured player travel and stop adding sounds during pause, teleport, or dodge. Chapter changes retune the ambience; menu state ducks it. Muted, inactive, or suspended updates do not accumulate new score/footstep notes or a playback backlog.

Discrete cues cover real combat/reward events, region discovery, collected memory, opened reliquary, the three relic procs, and the Bellkeeper's inharmonic bell toll. The system owns no independent timers and never changes simulation state. `dispose()` stops sources, disconnects nodes, and closes the context. If graph creation fails partway, it also closes the partial context and permits a later user gesture to retry.

These sounds are original synthesis, not an authored orchestral score or a recorded production sound library. Actual devices and browser autoplay policies still require runtime verification.

## Resource lifecycle

World geometry and materials belong to the world presentation object. Shared actor meshes and materials belong to its factory; each actor owns only its unique presentation resources. Audio, input listeners, UI timers, render targets, and scene objects have explicit teardown paths.

On a chapter change, rebuild chapter-owned presentation from the new layout and release replaced resources. Avoid recreating stable actor geometry every frame. On application shutdown, release long-lived factories and the audio context. A repeated-transition smoke test is useful for lifecycle correctness; memory profiling is still needed to establish production stability.

## Verification and CI

`npm run check` performs strict type checking, simulation/geometry/presentation tests, and a production build. `npm run test:e2e` exercises the production build through Playwright and starts its own local preview on port 4173. The optional `PLAYWRIGHT_CHROMIUM_EXECUTABLE` environment variable selects an existing Chromium executable where a managed environment supplies one.

`npm run test:production` is the extended review on port 4175. It first runs the existing ordinary-action campaign regression with `ED_EXPORT_CAMPAIGN_FIXTURES=1`, which observes the successful journey and exports validated snapshots only after its assertions pass. The browser then exercises fresh discovery input, earned relic equipment, preferences, all chapter restores, scene replacement, Bellkeeper inputs and final-save recovery. Normal unit-test runs do not emit those fixtures. Its native captures and report belong to the ignored `artifacts/production-review/` directory; they supplement the smaller CI smoke gate.

The `--targeted` mode covers the opened-reliquary route, Chapter V, repeated world replacement, and completed-save recovery with its own explicit scope/report. Reports are checkpointed after completed assertions and captures, and remain `passed: false` until their selected sequence completes. Both modes navigate only through ordinary controls and valid earned saves. A report from an interrupted run is partial evidence even when earlier assertions passed.

`tests/presentation.test.ts` checks normalized weights and valid joint indices, finite posed vertices within conservative bounds, death/revival and spell interruption, shared sculpture ownership, independent skeleton texture disposal, and bounded audio scheduling/cleanup. Audio checks use mocks and verify lifecycle behavior; they do not audition the mix or establish browser/device compatibility. Production-pass simulation tests cover physical discovery approaches, one-use reward persistence, item protection, actual relic effects, real version 1 fixtures, corrupt version 2 rejection, and Bellkeeper safe spaces.

The GitHub workflow uses Node.js 24, `npm ci`, the canonical checks, a Playwright Chromium install, and the browser smoke command. It preserves available runtime evidence under `artifacts/` even when validation fails, and uploads a successful build with third-party notices. The workflow also runs `test:input` (port 4176), `test:release` (port 4177), and `test:pages` (an ephemeral strict static server at `/Endless-Dungeon/`). A successful main push or manual main run uploads that same tested `dist/` as a Pages artifact and deploys through the `github-pages` environment with scoped Pages/OIDC permissions. PRs and other branches validate without publishing. GitHub Pages Source must be configured to GitHub Actions once; no personal access token is required. `PAGES_URL` lets the Pages script verify the deployed URL after publication.

After deployment, a separate read-only job receives the exact URL returned by Pages and runs the project-path browser test against the live game. It checks actual hosted resources and a start/move/save/reload/Continue journey, preserving separate live-site evidence. It does not rebuild or upload another artifact. A failed live verification leaves a visible failed workflow; it does not silently report deployment as verified or replace the published artifact.

The workflow's official actions are pinned to full commit SHAs verified against their upstream tag references when introduced. Updating dependencies or action pins is a deliberate change requiring the same checks as other build work.

Automated results prove the specific tested properties. They do not establish enjoyable combat, a balanced full campaign, accessibility completeness, hardware performance, or AAA visual fidelity. Review those against [QUALITY_BAR.md](QUALITY_BAR.md) and record the environment and limitations.

Wearable presentation keeps the original actor skeleton and one skinned surface draw. A hero owns at most one fitted variant at a time, rebuilt only when an equipped wearable identity changes and disposed on replacement or actor teardown. Reforging stats, unrelated gear, and paused frames do not allocate new hero geometry. The drop/portrait factory remains separately bounded to its catalog identities.
