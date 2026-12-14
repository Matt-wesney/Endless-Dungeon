# Endless Dungeon

## The Hollow Crown

**A dark action RPG built around fine voxel detail, deliberate combat, and a seven-chapter descent.**

You are the Ashwarden. Beneath the last cathedral, a buried city is waking around seven failing Ember Seals. Recover its stolen fire, confront the Choir Below, and reach the king who refused to let his people die.

**Current stage: 0.3 · browser release pass · desktop browser · single-player.**

This repository contains the game bible, a custom TypeScript gameplay engine, and a compact playable campaign through all seven chapters. The opening production pass expands Chapter I with an authored safe arrival, named places, an optional guarded reliquary, and a more distinctive Bellkeeper encounter. Articulated voxel characters, physical material detail, discoverable memories, and functional relic powers carry through the campaign. Version 0.3 makes that campaign available through GitHub Pages, adds in-game guidance and portable save files, and fixes interrupted click movement and mouse releases.

The standing production ambition is AAA care and physically convincing fine-voxel visuals. This remains a developing game with original procedural art, skeletal animation, synthesized audio, and compact encounters. Full authored chapter depth, final character assets, measured hardware performance, and finished photoreal fidelity remain production work.

![The Hollow Crown title and checkpoint summary, captured from the production browser build](docs/media/ui-folio-title.png)

See the [game bible](docs/GAME_BIBLE.md), [opening production plan](docs/OPENING_PRODUCTION_PLAN.md), [architecture](docs/ARCHITECTURE.md), and [validation report](docs/VALIDATION.md). The screenshot above is an unmodified runtime capture.

Current field-folio interface: [equipment and comparisons](docs/media/ui-folio-equipment.png), [all nine talent choices](docs/media/ui-folio-talents.png), and [Chronicle](docs/media/ui-folio-chronicle.png). See the [UI/UX review record](docs/UI_UX_PASS.md) for the exact implementation, test evidence and fixture context.

The [first playable cathedral capture](docs/media/first-playable.jpg) remains available as earlier runtime evidence. Additional v0.2 runtime views: [title](docs/media/title.jpg), [earned relic equipment](docs/media/equipment.jpg), [Ilyra's opened reliquary](docs/media/reliquary.jpg), and [Bellkeeper combat](docs/media/bellkeeper.jpg). The v0.3 browser pass adds native captures of [How to play](docs/media/how-to-play-v0_3.png) and [save import](docs/media/save-import-v0_3.jpg).

## Play in your browser

### [Play The Hollow Crown](https://dovvnloading.github.io/Endless-Dungeon/)

Open the game in a **desktop browser with WebGL2 and a keyboard**. Mouse combat is optional. Choose **Begin the descent**, or **Continue your descent** when a validated checkpoint is available. Open **How to play** for the route, controls, and checkpoint rules. No download or account is required. Touch and controller controls are not implemented. If rendering is slow, choose **Settings → Rendering quality → Balanced or Low**.

The title and pause menus provide **Save files** to download or import a checkpoint. Progress is stored locally in that browser; it is not synchronized to an account. Import previews the chapter, level, and discoveries and requires explicit confirmation before replacing a descent.

GitHub Pages publishes the production build from `main` only after its quality and browser checks pass, then tests the live site's assets, movement, combat input, save, reload, and Continue. The [deployment workflow](https://github.com/dovvnloading/Endless-Dungeon/actions/workflows/ci.yml) records deployment status and downloadable test evidence. See the [browser release plan](docs/BROWSER_RELEASE_PLAN.md) for the deployment and recovery contract.

## Play locally

Use **Node.js 22.12 or newer** and npm. CI uses Node.js 24. A desktop browser with WebGL2 and a keyboard is the supported first-pass setup; combat can use the mouse or keyboard.

```bash
git clone https://github.com/dovvnloading/Endless-Dungeon.git
cd Endless-Dungeon
npm ci
npm run dev
```

Open the local URL printed by Vite, normally `http://localhost:5173`. Choose **Begin the descent**. Audio unlocks after a user gesture. Settings provide volume, rendering quality, HUD scale, camera zoom, camera shake, and reduced motion.

For the production build:

```bash
npm run build
npm run preview
```

The preview normally runs at `http://localhost:4173`. Serve `dist/` through an HTTP server; opening `index.html` directly from the filesystem is not the supported path. Include [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) with redistributed builds.

## Your first descent

Begin at **the Last Hearth**, a safe arrival below the cathedral. The nearby lectern holds your first memory; approach and press **E** to remember it. Reading is optional and pauses the game. Follow the inlaid path toward the nave, or explore the westward Keeper's Passage to confront Sister Ilyra and recover her relic.

Clear the guardians around each ward-seal. Approach a seal and press **E** to bind it and establish a checkpoint. Three bound seals wake the chapter's keeper. Defeat the keeper, reach the open descent gate, and press **E** to continue. Each chapter also contains two memories and a guarded reliquary; these rewards are optional and persist through checkpoint recovery.

In the Drowned Archive and Cinderworks, marked floor drains and furnace vents prime when you approach. Their bright rings and distinct warning sounds precede a single pressure burst; leave the ring before it resolves. Wards and arrival checkpoints are outside these machinery footprints. The Archivist and Furnace Saint each cycle three named, committed attack patterns with explicit recovery windows and a second-phase variation. See [the realm-pressure production note](docs/REALM_PRESSURE.md) for mechanics and verification limits.

Use Cleave to control nearby threats, Ember Lance to reach dangerous ranged enemies, and Cinder Nova when you need space. Dodge away from marked attacks and use a flask before the next hit becomes fatal. Equipment and talent choices improve the Ashwarden as the descent continues.

### Controls

| Input | Action |
| --- | --- |
| **WASD** / **arrow keys** | Move |
| **Left mouse** on an enemy | Cleave toward the target |
| **Left mouse** on ground | Move to the destination |
| **Shift + left mouse** | Force attack toward the cursor |
| **Right mouse** | Ember Lance |
| **Z** / **X** | Cleave / Ember Lance toward current keyboard aim (hold to repeat) |
| **R** / **C** | Cycle visible nearby foes / release target |
| **Q** | Cinder Nova |
| **Space** | Dodge |
| **F** | Restorative flask |
| **E** | Remember, open a cleared reliquary, bind/refill at a ward, or use an open gate |
| **I** | Inventory and equipment |
| **T** | Talents |
| **J** | Chronicle / chapter journal |
| **Esc** | Pause, go back from a nested menu, or close the current folio |
| **Arrow keys / Home / End** in the pack | Inspect adjacent, first, or last items |

Keyboard combat uses the last movement direction when no enemy is locked. Press R to cycle living, visible enemies within 12 meters and clear line of sight; C releases. A lock tracks a foe, not the projectile, and is lost on death, obstruction, leaving range/view, or a pause. It never moves you automatically or alters attack range. A mouse button returns control to pointer aim. Pause or a modal releases the lock and held keys, but preserves keyboard-facing aim; a new world resets the remembered movement direction. Tab remains normal menu/browser focus navigation.

The interface pauses and isolates gameplay input while a blocking panel is open. Equipment, Talents and Chronicle share direct navigation. **Back / Escape** returns through nested menus; **Close** leaves the panel chain. Use **Save & return to title** in the pause menu to leave a run. Starting a new descent asks for confirmation before replacing an existing checkpoint.

## What is in this pass

- **The Ashwarden's field folio:** a new iron, bone-paper and copper interface across the title, combat HUD, equipment, talents, Chronicle, settings and recovery screens. Returning players get a primary Continue action with validated checkpoint details. Equipment separates worn gear, the pack and item inspection; comparison statistics precede lore, and keyboard inspection retains usable focus. See the [UI/UX design and review record](docs/UI_UX_PASS.md) for acceptance evidence and boundaries.
- **Seven connected compact chapters**, each with its own layout configuration, palette, lore, guardian, and progression endpoint.
- **An expanded opening:** eleven named regions, a safe sanctuary, an optional reliquary route, Sister Ilyra and her retinue, and Bellkeeper patterns with paired tolls, locked sweeps, and staggered strikes.
- **Fourteen collected memories and seven guarded relic caches**, with physical interaction objects, shared eligibility prompts, persistent discoveries, and a collected-only memory journal.
- **A complete baseline combat kit:** directional melee, a piercing projectile, area damage, dodge, healing, telegraphed enemies, and boss encounters.
- **Three original relic powers:** delayed Cinder Nova echoes, an Ember Lance redirect, and damaging trails left by dodges.
- **28 legendary flasks:** four themed vessels per chapter, with individually authored roles, lore and fine-voxel loot/inspection art. Bonus drops never replace standard equipment; enemies can award a flask (8% ordinary, 35% elite, boss guaranteed if capacity and an unowned vessel permit). Equip one in the relic slot to change **F**; it uses the same four-charge pool and three-second cooldown. [Flask catalog and design review](docs/LEGENDARY_POTIONS.md). Balance and runtime visual review remain subject to validation.
- **Character progression:** experience, levels, ranked talents, weapon/armor/relic equipment, rarity and stat modifiers, accurate replacement comparison, sorting/filtering, item protection, rare-salvage confirmation, and flask refills at awakened wards.
- **Legendary arsenal:** seven chapter-themed weapons with scaled legendary stats, real equipped-only Cleave/Lance/Nova powers, original emissive voxel sculpts shared between loot, held blades and inventory portraits, and bounded signature particles. Each boss leaves its original relic and its chapter's weapon (unclaimed boss weapons are recovered at the gate); elites have a 12% chance of an extra weapon when the floor has room. See [Legendary Arsenal](docs/LEGENDARY_ARSENAL.md) for mechanics, checks, and limitations.
- **Opening equipment collection:** twelve original fine-voxel weapons, armor pieces and relics in ordinary Chapter I–III drops, with authored stat profiles, mesh-derived portraits, and selected-item inspection. Movement and critical bonuses retain their fractional percentages; regeneration includes ember-per-second units. See the [art and loot plan](docs/STARTER_EQUIPMENT.md) and [equipment review](docs/STARTER_EQUIPMENT_REVIEW.md) for scope and measured evidence.
- **A custom simulation foundation:** a 60 Hz fixed step, seeded random decisions, collision, A* ground navigation, typed state, and explicit chapter/death/victory transitions.
- **Six articulated voxel character profiles:** the Ashwarden and five enemy roles each use one skinned surface with 19 joints, cached geometry, distinct anatomy, action-linked poses, and bounded death/collapse presentation. The seven keepers still share a base sculpture.
- **PBR environments:** coordinated original albedo/normal/roughness maps; dressed stone floors; supported stained-glass tracery, memorials and a cast bell; archive mechanisms, boilers, ossuary niches, thorn roots, astral instruments, and the final throne.
- **Original adaptive procedural audio:** chapter tonal sketches, restrained exploration phrases, nearby-threat pressure, surface-sensitive footsteps, combat/discovery cues, exact mute, and bounded voice/node lifetimes.
- **Version 2 checkpoint saves with deliberate v1 migration**, validated discoveries and equipment, settings, title/continue flow, and a final campaign-complete state.
- **Browser release readiness:** direct in-game How to play and recoverable field notes; validated checkpoint downloads/imports; safe interruption of click movement and mouse capture; graphics restoration that remains paused; useful startup/frame failure recovery.
- **Repeatable engineering checks:** strict TypeScript, simulation, geometry and presentation tests, a production build, browser smoke verification, GitHub Pages path verification, and deployment through GitHub Actions quality gates.

These systems establish and deepen the proving loop. The opening production milestone still requires reference-led art review, representative-player feedback, final animation/audio work, broader accessibility, and hardware-verified optimization before the same standard is expanded into full-length chapters.

## The seven chapters

| Chapter | Realm | Keeper |
| --- | --- | --- |
| I | **The Ashen Threshold** — a cathedral buried in cold ash | Bellkeeper Veyr |
| II | **The Drowned Archive** — the city's erased memories under black water | Archivist of Tides |
| III | **The Cinderworks** — furnaces that never released their workers | Furnace Saint |
| IV | **The Pale Ossuary** — a court where death was ordered to wait | The Ossuary Regent |
| V | **The Viridian Wound** — living roots caught in a hungry circuit | Mother of Thorns |
| VI | **The Astral Bastion** — an observatory facing a false sky | The Starless Sentinel |
| VII | **The Hollow Crown** — the promise beneath the throne | The Hollow King |

The full story, combat principles, visual direction, and production scope are in the [game bible](docs/GAME_BIBLE.md). Chapters IV–VII now have named, distinct keeper action sequences and recovery windows; the Hollow King has three health-gated phases. See the [late keeper design and review](docs/LATE_KEEPERS.md) for exact mechanics and verification boundaries.

## Saves and recovery

Progress is stored in this browser's local storage. Saves preserve progression and the latest bound ward, or the chapter arrival before a ward is bound. Returning to a run restores a valid encounter state; it does not recreate the exact instant of every projectile, enemy wound, or attack animation. Collected memories, opened caches, equipment, protected items, and earned relic powers survive this restoration.

Valid first-playable v1 saves migrate to v2 on the same storage key. Existing progression and item identities are retained; the old unbound opening checkpoint moves to the Last Hearth, and the optional guardians are introduced once. Unsupported or malformed data is rejected without replacing the active run.

### Carry a local descent to the online game

1. Update your local checkout to this version, then open it at the **same address and port** you used before. Browser storage belongs to the origin; `localhost`, `127.0.0.1`, different ports, and GitHub Pages each have separate saves.
2. Open **Save files** from the title or pause menu and choose **Download save**.
3. Open the [online game](https://dovvnloading.github.io/Endless-Dungeon/), choose **Save files → Choose save file**, and select the downloaded JSON.
4. Review the checkpoint preview and choose **Import & continue**, or **Replace & continue** if that browser already has a descent. Cancel or Escape leaves the existing descent intact.

Imports use the complete simulation save validator, including version migration and valid checkpoint positions. Malformed and oversized files are rejected before replacement. A browser that cannot write local storage can still play and download its current run; its import message explicitly says the checkpoint is available only for that session. Keep a downloaded copy before clearing site data.

There is no account or cloud save synchronization. Changing browsers or site origins creates a separate storage context, and clearing site data removes the local checkpoint. Unavailable storage does not prevent a new game. Future format changes require deliberate validation and migration decisions.

## Development and verification

```bash
# Strict types, meaningful automated tests, and production build
npm run check

# Install Chromium for browser verification
npx playwright install chromium

# Exercise the built game; this starts its own preview server on port 4173
npm run test:e2e

# Input cancellation and pointer-capture regressions
npm run test:input

# Portable saves, storage failure, and graphics recovery
npm run test:release

# Strict static hosting at /Endless-Dungeon/, including assets and reload
npm run test:pages

# Interface hierarchy, keyboard navigation, and native desktop captures
npm run test:ui

# Isolated legendary flask native portrait, inspection and F-key review
npm run test:flasks

# Opening fire, smoke, dust, quality presets, and pause/reduced-motion behavior
npm run test:atmosphere

# Controlled combat footprints, paused rendering, and original material maps
# Uses isolated development fixtures; production gameplay is checked separately
npm run test:visual

# Extended visual/discovery/chapter review; exports an earned campaign journey
# and starts its own production preview on port 4175
npm run test:production

# Focused optional-route, chapter-V, scene-lifetime and completed-save recheck
npm run test:production -- --targeted
```

On Linux environments that need browser system libraries, use `npx playwright install --with-deps chromium`. If the environment already supplies Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to that executable's path. Run the build before the browser smoke command and leave port 4173 available.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server with live updates |
| `npm run typecheck` | Strict TypeScript validation |
| `npm test` | Simulation, geometry, actor and audio lifecycle tests |
| `npm run build` | Type check and optimized static output |
| `npm run preview` | Serve the production output locally |
| `npm run check` | Canonical types + tests + build gate |
| `npm run test:e2e` | Baseline Playwright verification against the production build |
| `npm run test:input` | Real browser click-path, pause, mouse chord, and pointer-release regressions |
| `npm run test:release` | Save download/import, cross-origin transfer, cancel/reload, and failure recovery |
| `npm run test:pages` | Serve only `dist/` at the Pages project path and exercise startup, assets, controls, and persistence |
| `npm run test:ui` | Native title/HUD/equipment captures, compact layout, keyboard inspection, nested navigation, and real talent/save behavior |
| `npm run test:atmosphere` | Opening chapter FX, all quality presets, pause/reduced motion, earned chapter/boss captures, and later-chapter baseline |
| `npm run test:visual` | Controlled annular/sector contact, frozen world rendering, and material correctness with native WebGL captures |
| `npm run test:production` | Extended discovery, relic, options, chapter-rendering and completion review with earned fixtures |

[Routine CI](https://github.com/dovvnloading/Endless-Dungeon/actions/workflows/ci.yml) runs on pull requests, main pushes, and manual dispatches. It installs locked dependencies, runs every TypeScript/simulation/build check, and runs a real project-path browser smoke with no screenshots (`npm run test:pages -- --quick`). The smoke checks play, movement, combat, saving, reloading, and Continue, plus asset loading and runtime errors. Build and routine browser jobs have five-minute limits; runner queues and publishing add time.

[Full browser and visual review](https://github.com/dovvnloading/Endless-Dungeon/actions/workflows/full-review.yml) runs nightly at 08:17 UTC or on demand for a selected branch. It retains all 14 deep browser suites and their screenshots and requires all of them to pass its separate aggregate. Run it before major gameplay, UI, rendering, or save-format releases. Routine commits and publishing no longer wait for this long-running review.

On a `main` push or a manual run on `main`, the workflow packages the verified `dist/` artifact and deploys it to GitHub Pages. A separate read-only job tests the returned live URL and preserves its evidence; it does not rebuild or republish the game. Pull requests and manual runs on other branches validate without publishing. Deployment uses the `github-pages` environment and scoped Pages permissions; no personal access token is required. The repository must have **Settings → Pages → Source: GitHub Actions** enabled (configured for this repository). To verify an already deployed site, run `PAGES_URL=https://dovvnloading.github.io/Endless-Dungeon/ npm run test:pages`. Functional headless-browser results are separate from actual GPU performance and human playtesting. See [CI reliability](docs/CI_RELIABILITY.md) for failure diagnosis and the browser execution contract.

## Architecture

Gameplay lives in `src/game/` and `src/core/`. Rendering, voxel meshing, materials, actor rigs, world presentation, and audio live in `src/engine/`. The DOM interface lives in `src/ui/`; the application entry coordinates their lifecycles.

Three.js supplies the graphics renderer. The project owns the gameplay runtime and its voxel/content/presentation systems. The environment uses a deliberate mix of fine voxel meshes and batched conventional geometry. There is no full-world voxel destruction or greedy meshing claim in this pass.

Read [ARCHITECTURE.md](docs/ARCHITECTURE.md) for module boundaries, simulation timing, navigation, surface extraction, checkpoint semantics, and resource ownership.

## Quality standard and next production work

The [combat, materials, and detail QA report](docs/QA_COMBAT_VISUALS_2026_12.md) records the latest corrective pass, reproductions, campaign seed review, browser evidence contract, and remaining production acceptance work. It covers post-death combat, interrupted charges, attack footprints, material orientation and scale, paused visuals, HUD focus, cooldown information, and checkpoint/Chronicle recovery.

The game bible was established before production. **AAA ambition and exceptional care remain requirements for every future commit.** Changes must preserve coherent art direction, responsive and fair behavior, complete interactive features, repeatable checks, and accurate reporting of what was verified.

- [AGENTS.md](AGENTS.md) carries the standing contributor instructions.
- [QUALITY_BAR.md](docs/QUALITY_BAR.md) defines concrete playability, visual, engineering, performance, and accessibility gates.
- [PRODUCTION_ROADMAP.md](docs/PRODUCTION_ROADMAP.md) defines the path from the compact campaign to a production-quality opening and fully authored seven-chapter game.

The active milestone is a fully authored opening chapter that proves the final art, combat, animation, audio, and performance standard. Versions 0.2 and 0.3 make concrete progress toward it; the milestone remains open. The current chapters still share encounter infrastructure and procedural sculpture. Desktop mouse and keyboard are supported; controller support, multiplayer, native distribution, fully destructible terrain, a deep crafting/endgame economy, and comprehensive accessibility verification remain future decisions or work.

## Assets and licenses

The first-pass geometry, generated textures, interface icons, and synthesized sounds are original procedural project content. Cinzel and Manrope are bundled through Fontsource. Dependency versions, licenses, and the runtime font/renderer notices are recorded in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

A repository-wide license for the project's original code and assets has not been selected. Third-party components retain their respective licenses.
