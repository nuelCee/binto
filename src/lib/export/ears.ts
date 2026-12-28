import type { MeshData } from "../geometry/build";

/**
 * Brim ears: discs on the bed at a part's corners, holding them down, that snap off after. Bambu
 * Studio's "Painted" brim, its ears where the project puts them. `radius`: each ear's (mm; the
 * smallest Bambu Studio offers is 2.5).
 */
export const EARS = { brim: "brim_ears", radius: 4 };

/**
 * Where a part's ears go: its four outermost corners on the bed. Each is the point of its first
 * layer furthest out towards that corner: on a bin, the outer corner of a corner foot, so none
 * lands between the feet. In Bambu Studio's frame for the part (mm): it centres every part on
 * its box, height and all, so the bed is half its height down. (An ear above the bed is dropped,
 * so they sit a touch below it.)
 */
export function earPoints({ positions }: MeshData): [number, number, number][] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
  const [cx, cy] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  const z = -(max[2] - min[2]) / 2 - 0.01;
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]): [number, number, number] => {
    let [best, at] = [-Infinity, [0, 0]];
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i + 2] > min[2] + 0.01) continue;
      const out = sx * positions[i] + sy * positions[i + 1];
      if (out > best) [best, at] = [out, [positions[i], positions[i + 1]]];
    }
    return [at[0] - cx, at[1] - cy, z];
  });
}

/** Bambu Studio's ear points file: each object's ears, by its place among the build's items (from 1). */
export function earPointsFile(
  objects: { index: number; points: [number, number, number][] }[],
): string {
  const lines = objects.map(
    ({ index, points }) =>
      `object_id=${index}|${points.map((p) => `${p.map((v) => v.toFixed(4)).join(" ")} ${EARS.radius} -1`).join(" ")}`,
  );
  return ["brim_points_format_version=1", ...lines].join("\n") + "\n";
}
