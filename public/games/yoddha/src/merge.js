import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Merge the direct Mesh children of `obj` that share a material into a single
// mesh (keeps the hierarchy intact, so rigged joints still animate).
// Meshes flagged with userData.keep stay separate. Recurses into child groups.
export function mergeChildren(obj, recurse = true) {
  const groups = new Map();
  for (const c of [...obj.children]) {
    if (c.isMesh && !c.userData.keep && !c.isSkinnedMesh && c.geometry.attributes.uv && c.geometry.attributes.normal) {
      const key = c.material.uuid + (c.castShadow ? 's' : 'n');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    } else if (recurse && !c.isMesh && c.children.length) mergeChildren(c, true);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((m) => {
      m.updateMatrix();
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      g.applyMatrix4(m.matrix);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, list[0].material);
    mesh.castShadow = list[0].castShadow; mesh.receiveShadow = true; mesh.userData.owned = true;
    list.forEach((m) => obj.remove(m));
    obj.add(mesh);
  }
}
