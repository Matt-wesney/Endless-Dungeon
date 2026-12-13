# Keyboard combat and target selection

This pass implements the keyboard-combat portion of the accessibility roadmap. It is not a claim of complete accessibility, controller support, full remapping, or final combat tuning.

## Design

- Preserve the mouse path: left click follows/strikes or moves; right click casts. Z (Cleave) and X (Ember Lance) send the same ordinary InputFrame attack/lance flags, including hold-to-repeat and normal cooldown, mana, interruption and collision behavior.
- R cycles living candidates at most 12 meters away, in view and with unobstructed ground line of sight. The first candidate is nearest, ties use stable enemy IDs; subsequent presses advance and wrap. No automatic acquisition after release, invalidation or death. C releases, even if cycle is pressed in the same frame.
- Movement stores a facing direction independently of pointer position. A keyboard lock tracks the selected enemy's position but never chases it, changes projectile trajectories, changes damage, or bypasses collision. Without a lock, keyboard attacks use the last movement direction (or current facing if the player has not moved).
- Any actual mouse button takes priority over keyboard attacks in that sample, releases lock and returns to pointer aim. Incidental pointer motion does not break a lock. Pause, blur, visibility changes, chapter replacement, death and input clear invalidate transient aim. Repeated keydowns after clearing cannot restart a held key until a new press. Tab, browser modifier shortcuts and text fields are not repurposed.
- One static text/diamond label marks the selected enemy; HUD status distinguishes facing from lock. No new GPU meshes or per-enemy persistent resources. Only the current lock needs visibility/LOS validation per sample; cycling scans the existing enemy list once per press. No save/schema/dependency changes.

## Evidence gates

New focused tests cover deterministic cycle order, selection eligibility, live tracking, loss, release priority, world identity and movement-facing fallback. The existing production browser input suite now also checks keyboard cast/release, route cancellation, live target selection, explicit release, pause and mouse takeover, and captures the actual target label.

The isolated target-selection checks were executed using the new implementation with TypeScript annotations removed and the repository's floor/line-of-sight functions. The complete canonical typecheck, simulation suite, production build and browser checks require the GitHub Actions environment: repository cloning/dependency installation were unavailable locally. Review the keyboard-target capture and guide at smaller desktop viewports before accepting; no claim of visual acceptance or representative player accessibility is made.

## CI review correction

The first CI run passed the canonical types, simulation and production build and the existing pointer checks plus keyboard cast/release and click cancellation. It failed the exact guide-control-list assertion (which still expected the old list) and timed out selecting the first vigil after the pointer suite's variable movement. The updated assertion requires both new control rows; the targeting test now uses a separate validated checkpoint with two real nearby enemies, verifies distinct target IDs while cycling, and keeps production diagnostics read-only. These are test corrections, not a claim that the replacement browser run passed.

## Formal review corrections

The corrected input and production smoke jobs passed in run 49046934687. Its interface job failed when the title Chronicle heading had zero-sized bounds. Source review found an unnecessary first-frame folio rebuild: opening rendered the markup but left the cached signature empty, making the next unchanged frame replace the heading and focus targets. Record the rendered signature synchronously, include actual checkpoint Chronicle progress, and test heading identity across frames without relaxing visibility assertions. The exact cause of the observed CI failure remains subject to rerun.

Pause, blur and modal clearing now release the lock and all held input while retaining the active aim device and remembered movement direction. Only a gameplay mouse click returns to pointer aim; a new world resets the saved movement vector. The browser test displaces the cursor, pauses with a lock, then verifies a stationary dodge travels in the prior keyboard direction. The suite also captures the lock at 1024×768. Full new CI and visual acceptance remain required.
