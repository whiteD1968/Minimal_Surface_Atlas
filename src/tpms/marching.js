import * as THREE from "three";
import { evaluateSurface } from "./fieldFns";

const TETRAS = [
  [0, 5, 1, 6],
  [0, 1, 2, 6],
  [0, 2, 3, 6],
  [0, 3, 7, 6],
  [0, 7, 4, 6],
  [0, 4, 5, 6]
];
const CUBE_CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const CUBE_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7]
];
const TET_EDGES = [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]];

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function normal(a, b, c) {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const mag = Math.hypot(nx, ny, nz) || 1;
  return [nx / mag, ny / mag, nz / mag];
}

function polygonizeTetra(points, values, iso) {
  const inside = values.map((v) => v <= iso);
  const edges = [];
  for (const [a, b] of TET_EDGES) {
    if (inside[a] !== inside[b]) {
      const denom = values[b] - values[a] || 1e-6;
      const t = (iso - values[a]) / denom;
      edges.push(mix(points[a], points[b], t));
    }
  }
  if (edges.length < 3) return [];
  if (edges.length === 3) return [edges];
  if (edges.length === 4) return [[edges[0], edges[1], edges[2]], [edges[0], edges[2], edges[3]]];
  return [];
}

function trilinearOffset(u, v, w, offsets) {
  const c00 = [
    offsets[0][0] * (1 - u) + offsets[1][0] * u,
    offsets[0][1] * (1 - u) + offsets[1][1] * u,
    offsets[0][2] * (1 - u) + offsets[1][2] * u
  ];
  const c10 = [
    offsets[3][0] * (1 - u) + offsets[2][0] * u,
    offsets[3][1] * (1 - u) + offsets[2][1] * u,
    offsets[3][2] * (1 - u) + offsets[2][2] * u
  ];
  const c01 = [
    offsets[4][0] * (1 - u) + offsets[5][0] * u,
    offsets[4][1] * (1 - u) + offsets[5][1] * u,
    offsets[4][2] * (1 - u) + offsets[5][2] * u
  ];
  const c11 = [
    offsets[7][0] * (1 - u) + offsets[6][0] * u,
    offsets[7][1] * (1 - u) + offsets[6][1] * u,
    offsets[7][2] * (1 - u) + offsets[6][2] * u
  ];

  const c0 = [
    c00[0] * (1 - v) + c10[0] * v,
    c00[1] * (1 - v) + c10[1] * v,
    c00[2] * (1 - v) + c10[2] * v
  ];
  const c1 = [
    c01[0] * (1 - v) + c11[0] * v,
    c01[1] * (1 - v) + c11[1] * v,
    c01[2] * (1 - v) + c11[2] * v
  ];

  return [
    c0[0] * (1 - w) + c1[0] * w,
    c0[1] * (1 - w) + c1[1] * w,
    c0[2] * (1 - w) + c1[2] * w
  ];
}

function latticeIndex(ix, iy, iz, nx, ny) {
  return ix + nx * (iy + ny * iz);
}

function latticeOffset(u, v, w, lattice) {
  const { divX, divY, divZ, offsets } = lattice;
  if (!offsets?.length || divX < 1 || divY < 1 || divZ < 1) return [0, 0, 0];

  const nx = divX + 1;
  const ny = divY + 1;
  const nz = divZ + 1;

  const gx = Math.max(0, Math.min(divX, u * divX));
  const gy = Math.max(0, Math.min(divY, v * divY));
  const gz = Math.max(0, Math.min(divZ, w * divZ));

  const i0 = Math.min(divX - 1, Math.floor(gx));
  const j0 = Math.min(divY - 1, Math.floor(gy));
  const k0 = Math.min(divZ - 1, Math.floor(gz));
  const i1 = i0 + 1;
  const j1 = j0 + 1;
  const k1 = k0 + 1;

  const tx = gx - i0;
  const ty = gy - j0;
  const tz = gz - k0;

  const c000 = offsets[latticeIndex(i0, j0, k0, nx, ny)] || [0, 0, 0];
  const c100 = offsets[latticeIndex(i1, j0, k0, nx, ny)] || [0, 0, 0];
  const c010 = offsets[latticeIndex(i0, j1, k0, nx, ny)] || [0, 0, 0];
  const c110 = offsets[latticeIndex(i1, j1, k0, nx, ny)] || [0, 0, 0];
  const c001 = offsets[latticeIndex(i0, j0, k1, nx, ny)] || [0, 0, 0];
  const c101 = offsets[latticeIndex(i1, j0, k1, nx, ny)] || [0, 0, 0];
  const c011 = offsets[latticeIndex(i0, j1, k1, nx, ny)] || [0, 0, 0];
  const c111 = offsets[latticeIndex(i1, j1, k1, nx, ny)] || [0, 0, 0];

  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const c00 = lerp(c000, c100, tx);
  const c10 = lerp(c010, c110, tx);
  const c01 = lerp(c001, c101, tx);
  const c11 = lerp(c011, c111, tx);
  const c0 = lerp(c00, c10, ty);
  const c1 = lerp(c01, c11, ty);
  return lerp(c0, c1, tz);
}

export function resolveAdaptiveResolution(settings) {
  if (!settings.adaptiveQuality) return settings.resolution;
  const volume = settings.cropX * settings.cropY * settings.cropZ;
  const volumeFactor = Math.max(0.55, Math.min(1, Math.pow(216 / Math.max(8, volume), 0.2)));
  return Math.max(18, Math.min(60, Math.round(settings.resolution * volumeFactor)));
}

export function buildImplicitBuffers(params) {
  const { surfaceKey, resolution, repeats, frequency, isovalue, crop, scale, cornerOffsets = [], lattice = null } = params;
  const nx = resolution;
  const ny = resolution;
  const nz = resolution;
  const min = [-crop.x * 0.5, -crop.y * 0.5, -crop.z * 0.5];
  const max = [crop.x * 0.5, crop.y * 0.5, crop.z * 0.5];
  const step = [(max[0] - min[0]) / (nx - 1), (max[1] - min[1]) / (ny - 1), (max[2] - min[2]) / (nz - 1)];

  const offsets = cornerOffsets.length === 8 ? cornerOffsets : Array.from({ length: 8 }, () => [0, 0, 0]);

  const vertices = [];
  const normals = [];

  const offsetAt = (x, y, z) => {
    const u = (x - min[0]) / (max[0] - min[0]);
    const v = (y - min[1]) / (max[1] - min[1]);
    const w = (z - min[2]) / (max[2] - min[2]);
    const offCorner = trilinearOffset(u, v, w, offsets);
    const offLattice = lattice ? latticeOffset(u, v, w, lattice) : [0, 0, 0];
    return [offCorner[0] + offLattice[0], offCorner[1] + offLattice[1], offCorner[2] + offLattice[2]];
  };

  const valueAt = (x, y, z) => {
    // Evaluate the field in base space; offsets are applied once on output vertices.
    const fx = x * frequency * repeats.x;
    const fy = y * frequency * repeats.y;
    const fz = z * frequency * repeats.z;
    return evaluateSurface(surfaceKey, fx, fy, fz) - isovalue;
  };

  const sample = new Float32Array(nx * ny * nz);
  const idx = (i, j, k) => i + nx * (j + ny * k);

  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = min[0] + i * step[0];
    const y = min[1] + j * step[1];
    const z = min[2] + k * step[2];
    sample[idx(i, j, k)] = valueAt(x, y, z);
  }

  const quadLineVerts = [];
  let topology = null;
  if (surfaceKey === "batwing") {
    const cellNx = nx - 1;
    const cellNy = ny - 1;
    const cellNz = nz - 1;
    const cellCount = cellNx * cellNy * cellNz;
    const cellToVertex = new Int32Array(cellCount);
    cellToVertex.fill(-1);
    const cellIndex = (i, j, k) => i + cellNx * (j + cellNy * k);
    const uniqueVerts = [];

    const valueGradient = (p) => {
      const e = Math.max(step[0], step[1], step[2]) * 0.5;
      const gx = valueAt(p[0] + e, p[1], p[2]) - valueAt(p[0] - e, p[1], p[2]);
      const gy = valueAt(p[0], p[1] + e, p[2]) - valueAt(p[0], p[1] - e, p[2]);
      const gz = valueAt(p[0], p[1], p[2] + e) - valueAt(p[0], p[1], p[2] - e);
      const m = Math.hypot(gx, gy, gz) || 1;
      return [gx / m, gy / m, gz / m];
    };

    for (let k = 0; k < cellNz; k++) for (let j = 0; j < cellNy; j++) for (let i = 0; i < cellNx; i++) {
      const cubePos = CUBE_CORNERS.map(([dx, dy, dz]) => [min[0] + (i + dx) * step[0], min[1] + (j + dy) * step[1], min[2] + (k + dz) * step[2]]);
      const cubeVals = CUBE_CORNERS.map(([dx, dy, dz]) => sample[idx(i + dx, j + dy, k + dz)]);
      let vmin = Infinity;
      let vmax = -Infinity;
      for (const v of cubeVals) {
        if (v < vmin) vmin = v;
        if (v > vmax) vmax = v;
      }
      if (!(vmin <= 0 && vmax >= 0)) continue;

      const crossings = [];
      for (const [a, b] of CUBE_EDGES) {
        const va = cubeVals[a];
        const vb = cubeVals[b];
        if ((va < 0 && vb < 0) || (va > 0 && vb > 0)) continue;
        const t = (0 - va) / ((vb - va) || 1e-8);
        crossings.push(mix(cubePos[a], cubePos[b], t));
      }
      if (!crossings.length) continue;

      let px = 0; let py = 0; let pz = 0;
      for (const p of crossings) {
        px += p[0]; py += p[1]; pz += p[2];
      }
      px /= crossings.length;
      py /= crossings.length;
      pz /= crossings.length;
      const basePos = [px, py, pz];
      const off = offsetAt(basePos[0], basePos[1], basePos[2]);
      uniqueVerts.push([basePos[0] + off[0], basePos[1] + off[1], basePos[2] + off[2]]);
      cellToVertex[cellIndex(i, j, k)] = uniqueVerts.length - 1;
    }

    const tris = [];
    let quadCount = 0;
    const quadEdgeSet = new Set();
    const edgeKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
    const addQuadEdge = (a, b) => {
      const k = edgeKey(a, b);
      if (quadEdgeSet.has(k)) return;
      quadEdgeSet.add(k);
      const va = uniqueVerts[a];
      const vb = uniqueVerts[b];
      quadLineVerts.push(va[0] * scale, va[1] * scale, va[2] * scale, vb[0] * scale, vb[1] * scale, vb[2] * scale);
    };
    const addQuad = (a, b, c, d) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      const pa = uniqueVerts[a];
      const pb = uniqueVerts[b];
      const pc = uniqueVerts[c];
      const pd = uniqueVerts[d];
      const cx = (pa[0] + pb[0] + pc[0] + pd[0]) * 0.25;
      const cy = (pa[1] + pb[1] + pc[1] + pd[1]) * 0.25;
      const cz = (pa[2] + pb[2] + pc[2] + pd[2]) * 0.25;
      const g = valueGradient([cx, cy, cz]);
      const n = normal(pa, pb, pc);
      const dot = n[0] * g[0] + n[1] * g[1] + n[2] * g[2];
      if (dot < 0) {
        tris.push([a, d, c], [a, c, b]);
      } else {
        tris.push([a, b, c], [a, c, d]);
      }
      addQuadEdge(a, b);
      addQuadEdge(b, c);
      addQuadEdge(c, d);
      addQuadEdge(d, a);
      quadCount += 1;
    };

    for (let i = 0; i < cellNx; i++) for (let j = 1; j < cellNy; j++) for (let k = 1; k < cellNz; k++) {
      const v0 = sample[idx(i, j, k)];
      const v1 = sample[idx(i + 1, j, k)];
      if ((v0 < 0 && v1 < 0) || (v0 > 0 && v1 > 0)) continue;
      const c0 = cellToVertex[cellIndex(i, j - 1, k - 1)];
      const c1 = cellToVertex[cellIndex(i, j, k - 1)];
      const c2 = cellToVertex[cellIndex(i, j, k)];
      const c3 = cellToVertex[cellIndex(i, j - 1, k)];
      addQuad(c0, c1, c2, c3);
    }
    for (let i = 1; i < cellNx; i++) for (let j = 0; j < cellNy; j++) for (let k = 1; k < cellNz; k++) {
      const v0 = sample[idx(i, j, k)];
      const v1 = sample[idx(i, j + 1, k)];
      if ((v0 < 0 && v1 < 0) || (v0 > 0 && v1 > 0)) continue;
      const c0 = cellToVertex[cellIndex(i - 1, j, k - 1)];
      const c1 = cellToVertex[cellIndex(i, j, k - 1)];
      const c2 = cellToVertex[cellIndex(i, j, k)];
      const c3 = cellToVertex[cellIndex(i - 1, j, k)];
      addQuad(c0, c1, c2, c3);
    }
    for (let i = 1; i < cellNx; i++) for (let j = 1; j < cellNy; j++) for (let k = 0; k < cellNz; k++) {
      const v0 = sample[idx(i, j, k)];
      const v1 = sample[idx(i, j, k + 1)];
      if ((v0 < 0 && v1 < 0) || (v0 > 0 && v1 > 0)) continue;
      const c0 = cellToVertex[cellIndex(i - 1, j - 1, k)];
      const c1 = cellToVertex[cellIndex(i, j - 1, k)];
      const c2 = cellToVertex[cellIndex(i, j, k)];
      const c3 = cellToVertex[cellIndex(i - 1, j, k)];
      addQuad(c0, c1, c2, c3);
    }

    for (const [a, b, c] of tris) {
      const pa = uniqueVerts[a];
      const pb = uniqueVerts[b];
      const pc = uniqueVerts[c];
      const area = Math.hypot(
        (pb[1] - pa[1]) * (pc[2] - pa[2]) - (pb[2] - pa[2]) * (pc[1] - pa[1]),
        (pb[2] - pa[2]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[2] - pa[2]),
        (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0])
      );
      if (area < 1e-8) continue;
      const n = normal(pa, pb, pc);
      vertices.push(pa[0] * scale, pa[1] * scale, pa[2] * scale);
      vertices.push(pb[0] * scale, pb[1] * scale, pb[2] * scale);
      vertices.push(pc[0] * scale, pc[1] * scale, pc[2] * scale);
      normals.push(...n, ...n, ...n);
    }

    topology = {
      mode: "batwing_quad_first",
      generatedVertices: uniqueVerts.length,
      quadRegions: quadCount,
      triangulatedFaces: tris.length
    };
  } else {
    const addTriangle = (a, b, c) => {
      const wa = offsetAt(a[0], a[1], a[2]);
      const wb = offsetAt(b[0], b[1], b[2]);
      const wc = offsetAt(c[0], c[1], c[2]);
      const aa = [a[0] + wa[0], a[1] + wa[1], a[2] + wa[2]];
      const bb = [b[0] + wb[0], b[1] + wb[1], b[2] + wb[2]];
      const cc = [c[0] + wc[0], c[1] + wc[1], c[2] + wc[2]];
      const ux = bb[0] - aa[0];
      const uy = bb[1] - aa[1];
      const uz = bb[2] - aa[2];
      const vx = cc[0] - aa[0];
      const vy = cc[1] - aa[1];
      const vz = cc[2] - aa[2];
      const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (area2 < 1e-6) return;
      const n = normal(aa, bb, cc);
      vertices.push(aa[0] * scale, aa[1] * scale, aa[2] * scale);
      vertices.push(bb[0] * scale, bb[1] * scale, bb[2] * scale);
      vertices.push(cc[0] * scale, cc[1] * scale, cc[2] * scale);
      normals.push(...n, ...n, ...n);
    };

    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const cubePos = CUBE_CORNERS.map(([dx, dy, dz]) => [min[0] + (i + dx) * step[0], min[1] + (j + dy) * step[1], min[2] + (k + dz) * step[2]]);
      const cubeVals = CUBE_CORNERS.map(([dx, dy, dz]) => sample[idx(i + dx, j + dy, k + dz)]);
      for (const tet of TETRAS) {
        const p = tet.map((id) => cubePos[id]);
        const v = tet.map((id) => cubeVals[id]);
        const tris = polygonizeTetra(p, v, 0);
        for (const tri of tris) addTriangle(tri[0], tri[1], tri[2]);
      }
    }
  }

  const position = new Float32Array(vertices);
  const normalArr = new Float32Array(normals);
  const quadLines = new Float32Array(quadLineVerts);
  return { position, normal: normalArr, quadLines, topology };
}

export function buildGeometryFromBuffers(buffers) {
  const srcPos = buffers.position;
  const eps = 1e-6;
  const keyFor = (x, y, z) => `${Math.round(x / eps)}|${Math.round(y / eps)}|${Math.round(z / eps)}`;
  const vertexMap = new Map();
  const unique = [];
  const indices = [];

  for (let i = 0; i < srcPos.length; i += 3) {
    const x = srcPos[i];
    const y = srcPos[i + 1];
    const z = srcPos[i + 2];
    const key = keyFor(x, y, z);
    let id = vertexMap.get(key);
    if (id === undefined) {
      id = unique.length / 3;
      unique.push(x, y, z);
      vertexMap.set(key, id);
    }
    indices.push(id);
  }

  const clean = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    if (a === b || b === c || c === a) continue;
    clean.push(a, b, c);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(unique, 3));
  geometry.setIndex(clean);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.userData.quadLinePositions = buffers.quadLines || null;
  geometry.userData.topology = buffers.topology || null;
  return geometry;
}
