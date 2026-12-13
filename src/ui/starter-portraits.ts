import { Color, Vector3 } from 'three';
import { createStarterGeometry, type EquipmentArtId } from '../engine/starter-sculpt';
import { getLegendaryPotion } from '../game/legendary-potions';
import { starterArt } from '../game/starter-items';
import { wearableDefinition } from '../game/equipment-sets';
import type { Item } from '../game/types';

const portraits = new Map<EquipmentArtId, string>();
const SIZE = 160;
interface Face { xy: number[]; depth: number; color: string }

/** CPU orthographic studio portrait of the actual voxel sculpture. No secondary WebGL
 * context, remote assets, or per-frame render loop. Each identity is rasterized once. */
export function starterPortrait(item: Item): string | undefined {
  const potion = getLegendaryPotion(item.power);
  const definition = starterArt(item) ?? wearableDefinition(item.wearableId) ?? (potion ? { id: potion.id, slot: 'relic' as const } : undefined);
  if (!definition) return undefined;
  const cached = portraits.get(definition.id);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const geometry = createStarterGeometry(definition.id);
  try {
    const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
    const colors = geometry.getAttribute('color'), params = geometry.getAttribute('surfaceParams');
    const camera = new Vector3(0.34, 0.23, 1).normalize();
    const right = new Vector3(0, 1, 0).cross(camera).normalize();
    const up = camera.clone().cross(right).normalize();
    const light = new Vector3(-0.43, 0.72, 0.82).normalize();
    const half = light.clone().add(camera).normalize();
    const tilt = definition.slot === 'weapon' ? 0.56 : definition.slot === 'relic' ? 0.12 : 0;
    const c = Math.cos(tilt), s = Math.sin(tilt);
    const point = new Vector3(), normal = new Vector3(), tint = new Color();
    const faces: Face[] = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    // meshVoxels emits four consecutive vertices for each exposed quad.
    for (let i = 0; i < positions.count; i += 4) {
      normal.fromBufferAttribute(normals, i);
      if (normal.dot(camera) <= 0) continue;
      const xy: number[] = [];
      let depth = 0, red = 0, green = 0, blue = 0;
      for (let j = i; j < i + 4; j++) {
        point.fromBufferAttribute(positions, j);
        const x = point.dot(right), y = point.dot(up);
        const px = x * c + y * s, py = -x * s + y * c;
        xy.push(px, py); depth += point.dot(camera) / 4;
        minX = Math.min(minX, px); maxX = Math.max(maxX, px);
        minY = Math.min(minY, py); maxY = Math.max(maxY, py);
        red += colors.getX(j) / 4; green += colors.getY(j) / 4; blue += colors.getZ(j) / 4;
      }
      const diffuse = 0.64 + 0.49 * Math.max(0, normal.dot(light)) + params.getZ(i) * 0.4;
      const specular = params.getY(i) * 0.22 * Math.pow(Math.max(0, normal.dot(half)), 4 + (1 - params.getX(i)) * 11);
      tint.setRGB(Math.min(1, red * diffuse + specular), Math.min(1, green * diffuse + specular), Math.min(1, blue * diffuse + specular));
      faces.push({ xy, depth, color: tint.getStyle() });
    }
    if (!faces.length) return undefined;
    const scale = (SIZE - 26) / Math.max(maxX - minX, maxY - minY);
    const centerX = (maxX + minX) / 2, centerY = (maxY + minY) / 2;
    faces.sort((a, b) => a.depth - b.depth);
    // Subpixel strokes with the face's own color close antialiasing seams at voxel edges.
    ctx.lineWidth = 0.55; ctx.lineJoin = 'round';
    for (const face of faces) {
      ctx.beginPath();
      for (let i = 0; i < 8; i += 2) {
        const x = SIZE / 2 + (face.xy[i] - centerX) * scale;
        const y = SIZE / 2 - (face.xy[i + 1] - centerY) * scale;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = face.color; ctx.strokeStyle = face.color;
      ctx.fill(); ctx.stroke();
    }
    const uri = canvas.toDataURL('image/png');
    portraits.set(definition.id, uri);
    return uri;
  } finally { geometry.dispose(); }
}
