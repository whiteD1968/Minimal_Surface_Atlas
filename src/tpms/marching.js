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
  const modeFactor = settings.mode === "unit" ? 1 : settings.mode === "wall" ? 0.85 : 0.72;
  return Math.max(18, Math.min(60, Math.round(settings.resolution * volumeFactor * modeFactor)));
}

export function buildImplicitBuffers(params) {
  const { surfaceKey, resolution, repeats, frequency, isovalue, thickness, mode, crop, scale, cornerOffsets = [], lattice = null } = params;
  const nx = resolution;
  const ny = resolution;
  const nz = resolution;
  const min = [-crop.x * 0.5, -crop.y * 0.5, -crop.z * 0.5];
  const max = [crop.x * 0.5, crop.y * 0.5, crop.z * 0.5];
  const step = [(max[0] - min[0]) / (nx - 1), (max[1] - min[1]) / (ny - 1), (max[2] - min[2]) / (nz - 1)];

  const offsets = cornerOffsets.length === 8 ? cornerOffsets : Array.from({ length: 8 }, () => [0, 0, 0]);

  const vertices = [];
  const normals = [];

  const valueAt = (x, y, z) => {
    const u = (x - min[0]) / (max[0] - min[0]);
    const v = (y - min[1]) / (max[1] - min[1]);
    const w = (z - min[2]) / (max[2] - min[2]);
    const offCorner = trilinearOffset(u, v, w, offsets);
    const offLattice = lattice ? latticeOffset(u, v, w, lattice) : [0, 0, 0];
    const off = [offCorner[0] + offLattice[0], offCorner[1] + offLattice[1], offCorner[2] + offLattice[2]];

    const fx = (x + off[0]) * frequency * repeats.x;
    const fy = (y + off[1]) * frequency * repeats.y;
    const fz = (z + off[2]) * frequency * repeats.z;
    const base = evaluateSurface(surfaceKey, fx, fy, fz) - isovalue;
    if (mode === "unit") return base;
    if (mode === "wall") return Math.abs(base) - thickness;
    return Math.abs(base) - thickness * 0.7;
  };

  const sample = new Float32Array(nx * ny * nz);
  const idx = (i, j, k) => i + nx * (j + ny * k);

  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = min[0] + i * step[0];
    const y = min[1] + j * step[1];
    const z = min[2] + k * step[2];
    sample[idx(i, j, k)] = valueAt(x, y, z);
  }

  const addTriangle = (a, b, c) => {
    const n = normal(a, b, c);
    vertices.push(...a, ...b, ...c);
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

  const position = new Float32Array(vertices.length);
  const normalArr = new Float32Array(normals.length);
  for (let i = 0; i < vertices.length; i++) position[i] = vertices[i] * scale;
  for (let i = 0; i < normals.length; i++) normalArr[i] = normals[i];
  return { position, normal: normalArr };
}

export function buildGeometryFromBuffers(buffers) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(buffers.position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(buffers.normal, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
