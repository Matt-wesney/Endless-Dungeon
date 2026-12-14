import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import type { AreaEffect } from '../game/types';

export interface EffectVisual {
  group: Group;
  material: MeshBasicMaterial;
  fillMaterial: MeshBasicMaterial;
  ownedGeometry: BufferGeometry[];
  warningDuration: number;
  contactDuration: number;
}

/** Ground cues retain the exact simulation footprint through warning and contact. */
export class CombatEffectFactory {
  private readonly ring = new RingGeometry(0.94, 1, 64);
  private readonly disc = new RingGeometry(0, 1, 64);

  create(effect: AreaEffect): EffectVisual {
    const group = new Group();
    const material = new MeshBasicMaterial({ color: effect.color, transparent: true, opacity: 0.8, depthWrite: false, side: DoubleSide, toneMapped: false });
    const fillMaterial = new MeshBasicMaterial({ color: effect.color, transparent: true, opacity: 0.06, depthWrite: false, side: DoubleSide, toneMapped: false });
    const isArc = effect.arc > 0 && effect.arc < Math.PI * 1.98;
    const inner = Math.max(0, Math.min(1, effect.innerRadius / Math.max(0.001, effect.radius)));
    const start = -Math.PI / 2 - effect.arc / 2;
    const ownedGeometry: BufferGeometry[] = [];
    const outlineGeometry = isArc || inner > 0.94 ? new RingGeometry(Math.max(inner, 0.94), 1, 64, 1, isArc ? start : 0, isArc ? effect.arc : Math.PI * 2) : this.ring;
    const fillGeometry = isArc ? new RingGeometry(inner, 1, 40, 1, start, effect.arc) : inner > 0 ? new RingGeometry(inner, 1, 64) : this.disc;
    if (outlineGeometry !== this.ring) ownedGeometry.push(outlineGeometry);
    if (fillGeometry !== this.disc) ownedGeometry.push(fillGeometry);
    const outline = new Mesh(outlineGeometry, material);
    const fill = new Mesh(fillGeometry, fillMaterial);
    outline.rotation.x = fill.rotation.x = -Math.PI / 2;
    fill.position.y = -0.003;
    group.add(outline, fill);
    if (effect.kind === 'potion-ward') {
      const innerWard = new Mesh(this.ring, material);
      innerWard.rotation.x = -Math.PI / 2; innerWard.scale.setScalar(0.78);
      group.add(innerWard);
    }
    if (inner > 0) {
      // Keep the safe hole exact; the border sits on the dangerous side of it.
      const boundaryGeometry = new RingGeometry(inner, Math.min(1, inner + 0.014), 64, 1, isArc ? start : 0, isArc ? effect.arc : Math.PI * 2);
      const boundary = new Mesh(boundaryGeometry, material);
      boundary.rotation.x = -Math.PI / 2;
      group.add(boundary);
      ownedGeometry.push(boundaryGeometry);
    }
    if (isArc) {
      // Mark both committed edges, so sector direction is readable without hue.
      const vertices: number[] = [];
      for (const [angle, direction] of [[start, 1], [start + effect.arc, -1]]) {
        const edge = angle + direction * 0.018;
        const a = [Math.cos(angle) * inner, Math.sin(angle) * inner, 0];
        const b = [Math.cos(angle), Math.sin(angle), 0];
        const c = [Math.cos(edge), Math.sin(edge), 0];
        const d = [Math.cos(edge) * inner, Math.sin(edge) * inner, 0];
        vertices.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
      const edgesGeometry = new BufferGeometry();
      edgesGeometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
      const edges = new Mesh(edgesGeometry, material);
      edges.rotation.x = -Math.PI / 2;
      group.add(edges); ownedGeometry.push(edgesGeometry);
    }
    // Remaining time and delay count down together during a warning. Their
    // difference preserves the contact phase even when the first rendered frame
    // arrives after the warning began.
    const contactDuration = effect.kind === 'telegraph' || effect.kind === 'hazard' || effect.kind === 'shockwave'
      ? effect.remaining - effect.delay : effect.duration;
    const visual = { group, material, fillMaterial, ownedGeometry, warningDuration: effect.delay, contactDuration };
    this.update(visual, effect);
    return visual;
  }

  update(visual: EffectVisual, effect: AreaEffect): void {
    visual.group.position.set(effect.x, 0.06, effect.z);
    visual.group.rotation.y = effect.angle;
    const lifetime = Math.max(0, Math.min(1, effect.remaining / Math.max(0.01, effect.duration)));
    const warning = effect.kind === 'telegraph' || effect.kind === 'hazard';
    // A shrinking impact would falsely tell the player that part of the struck
    // area is safe. Expansion is reserved for non-damaging decorative effects.
    const contact = warning || effect.damage > 0 || effect.kind === 'slash' || effect.kind === 'shockwave' || effect.kind === 'nova' || effect.kind === 'potion-ward';
    visual.group.scale.setScalar(contact ? effect.radius : effect.radius * (0.5 + (1 - lifetime) * 0.5));
    visual.material.opacity = warning ? 0.82 : lifetime * 0.9;
    const warningProgress = 1 - Math.max(0, Math.min(1, effect.delay / Math.max(0.001, visual.warningDuration)));
    visual.fillMaterial.opacity = warning ? effect.delay > 0 ? 0.065 + warningProgress * 0.145 : 0.23 : lifetime * 0.11;
    if (effect.kind === 'shockwave') {
      // A long windup must not dilute the strike: fade over contact time alone.
      const contactLifetime = Math.max(0, Math.min(1, effect.remaining / Math.max(0.01, visual.contactDuration)));
      visual.material.opacity = contactLifetime * 0.9;
      visual.fillMaterial.opacity = contactLifetime * 0.23;
    }
    if (effect.kind === 'potion-ward') {
      visual.material.opacity = Math.min(0.9, effect.remaining * 4);
      visual.fillMaterial.opacity = Math.min(0.045, effect.remaining * 0.2);
    }
    if (effect.kind === 'slash') { visual.material.opacity = lifetime * 0.75; visual.fillMaterial.opacity = lifetime * 0.14; }
  }

  disposeVisual(visual: EffectVisual): void {
    visual.group.removeFromParent();
    visual.ownedGeometry.forEach(geometry => geometry.dispose());
    visual.material.dispose(); visual.fillMaterial.dispose();
  }

  dispose(): void { this.ring.dispose(); this.disc.dispose(); }
}
