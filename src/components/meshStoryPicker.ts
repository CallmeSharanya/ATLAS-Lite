import type { MeshInstance, Vec3 } from "playcanvas";
import type { StoryPoint } from "@/lib/stories";

export function createMeshPicker(pc: typeof import("playcanvas"), instances: MeshInstance[]) {
  const geometry = instances.flatMap(({ mesh, node }) => {
    const positions: number[] = [];
    if (!mesh?.getPositions(positions)) return [];
    const indices: number[] = [];
    mesh.getIndices(indices);
    const matrix = node.getWorldTransform();
    const point = new pc.Vec3();
    for (let index = 0; index < positions.length; index += 3) {
      point.set(positions[index], positions[index + 1], positions[index + 2]);
      matrix.transformPoint(point, point);
      positions[index] = point.x;
      positions[index + 1] = point.y;
      positions[index + 2] = point.z;
    }
    return [{ positions, indices }];
  });

  return (origin: Vec3, direction: Vec3): StoryPoint | null => {
    let nearest = Infinity;
    const a = new pc.Vec3(), edge1 = new pc.Vec3(), edge2 = new pc.Vec3();
    const p = new pc.Vec3(), offset = new pc.Vec3(), q = new pc.Vec3();
    for (const { positions, indices } of geometry) {
      const count = indices.length || positions.length / 3;
      for (let index = 0; index + 2 < count; index += 3) {
        const ia = (indices[index] ?? index) * 3;
        const ib = (indices[index + 1] ?? index + 1) * 3;
        const ic = (indices[index + 2] ?? index + 2) * 3;
        a.set(positions[ia], positions[ia + 1], positions[ia + 2]);
        edge1.set(positions[ib] - a.x, positions[ib + 1] - a.y, positions[ib + 2] - a.z);
        edge2.set(positions[ic] - a.x, positions[ic + 1] - a.y, positions[ic + 2] - a.z);
        p.cross(direction, edge2);
        const determinant = edge1.dot(p);
        if (Math.abs(determinant) < 1e-12) continue;
        offset.sub2(origin, a);
        const u = offset.dot(p) / determinant;
        if (u < 0 || u > 1) continue;
        q.cross(offset, edge1);
        const v = direction.dot(q) / determinant;
        if (v < 0 || u + v > 1) continue;
        const depth = edge2.dot(q) / determinant;
        if (depth > 0 && depth < nearest) nearest = depth;
      }
    }
    if (!Number.isFinite(nearest)) return null;
    const point = direction.clone().mulScalar(nearest).add(origin);
    return [point.x, point.y, point.z];
  };
}
