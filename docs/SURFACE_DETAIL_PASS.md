# Seven realms — architectural surface detail pass

## Intent and production boundary

This pass makes the existing campaign's floors read as intentionally constructed and used rather than uniformly scattered rubble. It preserves the original seven-chapter route, combat, collision, progression, saves and material palette. It is a bounded static environmental detail pass, not a claim of new encounters, fully authored chapters, finished photoreal assets or release quality.

| Realm | Architectural motif | Small-scale wear |
| --- | --- | --- |
| Ashen Threshold | Paired brass procession inlay and worn votive cross | Ash and fractures |
| Drowned Archive | Bronze counting marks and paired iron rails | Damp dark scars |
| Emberworks | Recessed-looking grating bars and shift markers | Soot and heat-worn seams |
| Pale Ossuary | Paired bone memorial tablets and funerary separator | Small bone fragments |
| Thorn realm | Interwoven root veins and seed shape | Shallow woody remnants |
| Astral Bastion | Meridian rays and instrument center | Worn metal traces |
| Hollow Crown | Broken crown emblem and royal brass trim | Tarnished brass traces |

## Implementation and limits

- Each room's longitudinal axis defines paired rhythms; side rooms and sanctums shift them outward. Quiet repeated emblems alternate with interrupted lines. The smaller room owns overlapping thresholds, consistent with the existing region naming rule.
- Seeded marks are denser near room boundaries. They use a separate coordinate hash, so presentation cannot advance the simulation's random stream. Architectural inlays are seed-independent; variation lives in wear.
- Details are thin, non-emissive and non-interactive, restricted to flat paving tops, never presented as new solid props. The central guide, ward rings, boss circle, exit, spawn, discoveries and collision obstacles have reserved clearance.
- The plan is bounded to 1,400 pieces per chapter and 112 per room. At most six additional static instanced batches share the world's existing box geometry and PBR materials. They receive existing lighting but do not cast shadows. No new texture, asset, per-frame allocation, animation, material, save field or simulation dependency is introduced.
- The tests assert repeatability, seed-dependent wear, distinct material signatures, progression-state independence, clearances, bounded counts and tile ownership across the authored campaign.

## Masonry continuation

Rear walls now repeat small architectural cartouches and quiet course ties; front low walls receive slender cap joints. The additional fittings reuse the realm's floor vocabulary and stay within the existing masonry profile, excluding buttresses and practical light anchors. Their chapter budget is 420 pieces, sharing the same six instanced material batches as the floor details. Micro wear candidates are hash-ranked before the per-room cap so a large room does not only receive marks at its first scanned wall. Generated obstacles reserve the maximum existing radius, keeping architectural inlays stable across seeds.

## Verification status

An isolated execution of the planner with the seven authored room configurations and representative obstacle fixtures passed 35 chapter/seed combinations. A second isolated check executes the actual world generator and exact authored memories, uses the real seeded obstacle radii, and verifies all three new test groups after stripping TypeScript syntax for the isolate. This checks the planning algorithm; it is not a full TypeScript build, canonical simulation suite or actual renderer run. The environment could not clone the repository or install its locked dependencies. The added tests are designed for the canonical npm check workflow. Actual browser captures at the supported viewports, visual readability review, and measured GPU cost remain required before accepting the pass as production-ready.

## Current-main integration

Reconciled the static world-renderer changes with the existing pressure-site geometry. Floor details now reserve every authored pressure warning circle plus a 0.35 m quiet margin. Added a regression covering all eight sites over five seeds. The original per-room and chapter piece budgets, six material-batch limit, shared geometry and no-new-shadow policy are retained. Whole-chapter batches trade a small bounded triangle budget (at most 21,840 box triangles) for fewer draw calls; actual frame-time and camera-culling costs have not been measured on target hardware. Routine CI checks deterministic planning, types, simulation, build and play/save/reload. Native visual acceptance and target-hardware profiling remain follow-up review tasks under the new nightly/on-demand CI policy.
