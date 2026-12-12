# Wearable equipment — The Last Vigil

## Goal and scope
Introduce real helmet and boots slots alongside the existing armor (chest), weapon and relic slots. Preserve weapon and relic choice, including legendary flasks. Start with one authored, three-piece armor set and six competing standalone wearables. This pass adds authored wearable drop sculptures and shared CPU-rasterized inventory portraits, not final worn character meshes.

## The Last Vigil
An order of cathedral keepers who stood beneath the bells after the final prayer.

| Piece | Slot | Earliest chapter | Unscaled stats |
| --- | --- | --- | --- |
| Vigilkeeper’s Helm | Helmet | I | 2 armor, 8 life |
| Vigilkeeper’s Aegis | Armor | II | 4 armor, 14 life |
| Vigilkeeper’s Sabatons | Boots | III | 2 armor, 3% movement |

Two distinct equipped pieces: **Unbroken Vigil**, +3 armor. Three: **The Final Bell**, Cinder Nova cooldown multiplied by 0.75 (6.8s → 5.1s). Thresholds stack and are computed from the equipped identities, never inventory count. A replacement immediately changes derived stats and future cooldown durations; while Nova is recovering, a swap that changes its full-set multiplier is blocked in both directions. Other equipment changes remain permitted. Individual stat rolls scale with level and chapter of acquisition; set pieces use rare rarity and a stable catalog identity separate from instance IDs.

Standalone choices: Ashcloth Hood / Pilgrim’s Treads (I), Archive Visor / Sounding Boots (II), Kilnward Coif / Furnace Greaves (III). Later chapters may drop all unlocked families scaled to current depth. The catalog is extensible. A collected set piece can be reforged from its inspection panel to the current chapter and player level for 20 + 5 × zero-based chapter + 2 × player level gold, only when its stats improve. Reforging keeps the instance ID, identity, equipment reference and protection; no duplicate farming or destruction is necessary.

## Acquisition
Independent bonus wearable rolls after existing boss, ordinary, and flask rewards, inside the existing ground item cap. Bosses guarantee one unowned eligible set piece when capacity permits; elites have a 45% set chance, ordinary enemies 7%. Prefer the earliest missing piece; check inventory and ground, never drop future pieces. If no set drop, ordinary/elite/boss wearable chances are 12%/45%/100%. Standalone pieces are chosen from unlocked families, preferring the current chapter's pool when available. No alteration of the main combat RNG stream. Set pieces are not auto-equipped, start protected from salvage, and trigger a checkpoint save on pickup. Existing boss relic reservation remains intact.

## UI and persistence
Show five slots, a Sets filter, wearable filtering, set count, named thresholds, per-piece equipped status, and the preview of gains/losses on replacement (including non-set replacements). Use nine individually authored fine-voxel sculptures for portraits and ground drops, plus labeled set identity and distinct set beams. Retain existing rarity semantics. Full-set Nova gains a verdigris accent and restrained bell cue without changing damage or radius. No claim of new worn 3D meshes. Save version 3 requires five slot fields. Legacy v1/v2 saves normalize absent new fields to null; present fields must reference a matching inventory item. Reject unknown catalog identities, mismatched slots, future wearables, duplicate set identities, and forged migration provenance; restore authored name/description for catalog gear. Existing v1 world migration behavior stays unchanged. Wearable stats must match a legitimate historical acquisition chapter at the recorded item level. Older builds cannot load v3. The exact original valid v1/v2 browser checkpoint is saved under a separate pre-v3 backup key before overwriting the active key. If backup fails, the original remains intact and the new run is session-only. Save files can download the original unchanged for import into a compatible earlier build. Comparisons distinguish item-local deltas from actual character armor and Nova cooldown projections. Unclaimed set gear moves to the next chapter’s arrival floor with the same item and instance ID, including when the pack is full; the final gate warns that unclaimed gear will be left behind.

## Validation
Add simulation tests for identity, thresholds, cooldown, replacement, loot eligibility, protection and save round-tripping/legacy defaults. Run existing npm run check and browser suites; record any unavailable verification. Do not merge before review and green quality gates. Human balance review and authored fine-voxel models/portraits remain future work.

## QA hardening
The initial branch passed all ten pre-existing browser suites and the canonical type/simulation/build gate. That did not directly exercise the new set UI. The dedicated `npm run test:sets` production browser suite uses a validated Chapter III checkpoint, collects a ground piece through ordinary simulation, checks protection and filters, activates both thresholds through real equipment actions, verifies projected armor and Nova cooldown, inspects replacement, casts Q, and reloads. It records native screenshots at 1280×720, 1440×900 and 1920×1080, modal focus wrapping, overflow and console errors. Simulation regressions cover strict version migration, malformed identities, last-slot pickup, full-pack chapter recovery, boss/ground caps, live armor damage, and seeded eligibility. The new checks must run on the final revision; the initial branch results are not evidence that the hardened revision passed. This remains a first content pass: balance, authored portraits and character meshes need human review.

## Review corrections
Cooldown loadout commitment, in-place gold-funded reforging, wearable-specific stat validation, pre-migration backup and original-file export, inline inventory feedback and compact loadout, nine shared portrait/drop sculptures, and a distinct full-set Nova cue. Added targeted simulation, storage, geometry and browser assertions. The previous head passed all eleven browser suites and 136 automated tests; these changes require a new CI run. Native visual inspection, equipped character meshes, human balance testing and broader campaign seeds remain outstanding until separately verified.
