import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Viewport3D } from "./components/Viewport3D";
import { buildGeometryFromBuffers, resolveAdaptiveResolution } from "./tpms/marching";
import { SURFACES, SURFACE_ORDER } from "./tpms/surfaces";

const DEFAULT_CORNERS = Array.from({ length: 8 }, () => [0, 0, 0]);

function makeLatticeOffsets(divX, divY, divZ) {
  return Array.from({ length: (divX + 1) * (divY + 1) * (divZ + 1) }, () => [0, 0, 0]);
}

const DEFAULTS = {
  surfaceKey: "gyroid",
  resolution: 34,
  adaptiveQuality: true,
  arrayX: 1,
  arrayY: 1,
  arrayZ: 1,
  frequency: 1,
  isovalue: 0,
  thickness: 0,
  subdivision: 0,
  scale: 1,
  cropX: 6,
  cropY: 6,
  cropZ: 6,
  cornerOffsets: DEFAULT_CORNERS,
  latticeDivX: 1,
  latticeDivY: 1,
  latticeDivZ: 1,
  latticeOffsets: makeLatticeOffsets(1, 1, 1),
  gumballMode: "translate",
  material: "dichroic",
  dichroicA: "#9de9ff",
  dichroicB: "#6f8cff",
  dichroicC: "#ffe8bf",
  dichroicPower: 2.1,
  showGrid: true,
  showBoundingBox: true,
  showLatticeControls: true,
  showMeshWires: false,
  foilMaterial: true,
  showBackFaces: false,
  displayMode: "solid",
  sectionAxis: "none",
  sectionOffset: 0
};

function downloadText(name, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function num(v, digits = 2) {
  return Number(v.toFixed(digits));
}

function ControlNumberSlider({ label, value, min, max, step = 0.01, digits = 2, onChange }) {
  const apply = (v) => onChange(clamp(num(Number(v), digits), min, max));
  return (
    <div className="controlRow">
      <label>{label}</label>
      <div className="valueRow">
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => apply(e.target.value)} />
        <input className="valueInput" type="number" min={min} max={max} step={step} value={value.toFixed(digits)} onChange={(e) => apply(e.target.value)} />
      </div>
    </div>
  );
}

function IntSlider({ label, value, min, max, onChange }) {
  const apply = (v) => onChange(clamp(Math.round(Number(v)), min, max));
  return (
    <div className="controlRow">
      <label>{label}</label>
      <div className="valueRow">
        <input type="range" min={min} max={max} step={1} value={value} onChange={(e) => apply(e.target.value)} />
        <input className="valueInput" type="number" min={min} max={max} step={1} value={value} onChange={(e) => apply(e.target.value)} />
      </div>
    </div>
  );
}

function weldGeometry(geometry, eps = 1e-6) {
  const src = geometry.toNonIndexed();
  const pos = src.getAttribute("position");
  const keyFor = (x, y, z) => `${Math.round(x / eps)}|${Math.round(y / eps)}|${Math.round(z / eps)}`;
  const map = new Map();
  const unique = [];
  const indices = [];

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = keyFor(x, y, z);
    let id = map.get(k);
    if (id === undefined) {
      id = unique.length / 3;
      unique.push(x, y, z);
      map.set(k, id);
    }
    indices.push(id);
  }
  src.dispose();

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(unique, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function smoothIndexedGeometry(geometry, level) {
  const g = geometry.clone();
  if (!g.getIndex()) return g;
  const idx = g.getIndex().array;
  const pos = g.getAttribute("position");
  const vCount = pos.count;
  const adj = Array.from({ length: vCount }, () => new Set());
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i];
    const b = idx[i + 1];
    const c = idx[i + 2];
    adj[a].add(b); adj[a].add(c);
    adj[b].add(a); adj[b].add(c);
    adj[c].add(a); adj[c].add(b);
  }

  const applyLaplacian = (lambda) => {
    const src = g.getAttribute("position").array;
    const next = new Float32Array(src.length);
    for (let i = 0; i < vCount; i++) {
      const nbs = adj[i];
      const base = i * 3;
      if (!nbs.size) {
        next[base] = src[base];
        next[base + 1] = src[base + 1];
        next[base + 2] = src[base + 2];
        continue;
      }
      let ax = 0; let ay = 0; let az = 0;
      for (const j of nbs) {
        const jb = j * 3;
        ax += src[jb];
        ay += src[jb + 1];
        az += src[jb + 2];
      }
      ax /= nbs.size; ay /= nbs.size; az /= nbs.size;
      next[base] = src[base] + lambda * (ax - src[base]);
      next[base + 1] = src[base + 1] + lambda * (ay - src[base + 1]);
      next[base + 2] = src[base + 2] + lambda * (az - src[base + 2]);
    }
    g.setAttribute("position", new THREE.BufferAttribute(next, 3));
  };

  const profile = {
    1: { passes: 3, lambda: 0.42, mu: -0.22 },
    2: { passes: 8, lambda: 0.5, mu: -0.24 },
    3: { passes: 16, lambda: 0.56, mu: -0.26 }
  }[Math.max(1, Math.min(3, level))];

  const passes = profile.passes;
  for (let p = 0; p < passes; p++) {
    applyLaplacian(profile.lambda);
    applyLaplacian(profile.mu);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function buildCappedShell(geometry, thickness) {
  const src = geometry.clone().toNonIndexed();
  src.computeVertexNormals();
  const pos = src.getAttribute("position");
  const nrm = src.getAttribute("normal");
  const triCount = Math.floor(pos.count / 3);
  const half = thickness * 0.5;

  const out = [];
  const push = (a, b, c) => out.push(...a, ...b, ...c);
  const keyFor = (x, y, z) => `${x.toFixed(5)}|${y.toFixed(5)}|${z.toFixed(5)}`;
  const boundaryEdges = new Map();

  const getV = (i) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  const getN = (i) => [nrm.getX(i), nrm.getY(i), nrm.getZ(i)];

  const addEdge = (a, b) => {
    const ka = keyFor(a[0], a[1], a[2]);
    const kb = keyFor(b[0], b[1], b[2]);
    const k = ka < kb ? `${ka}__${kb}` : `${kb}__${ka}`;
    boundaryEdges.set(k, (boundaryEdges.get(k) || 0) + 1);
  };

  for (let t = 0; t < triCount; t++) {
    const ia = t * 3;
    const ib = ia + 1;
    const ic = ia + 2;

    const a = getV(ia), b = getV(ib), c = getV(ic);
    const na = getN(ia), nb = getN(ib), nc = getN(ic);
    const ao = [a[0] + na[0] * half, a[1] + na[1] * half, a[2] + na[2] * half];
    const bo = [b[0] + nb[0] * half, b[1] + nb[1] * half, b[2] + nb[2] * half];
    const co = [c[0] + nc[0] * half, c[1] + nc[1] * half, c[2] + nc[2] * half];
    const ai = [a[0] - na[0] * half, a[1] - na[1] * half, a[2] - na[2] * half];
    const bi = [b[0] - nb[0] * half, b[1] - nb[1] * half, b[2] - nb[2] * half];
    const ci = [c[0] - nc[0] * half, c[1] - nc[1] * half, c[2] - nc[2] * half];

    // Outer
    push(ao, bo, co);
    // Inner (reverse winding)
    push(ci, bi, ai);

    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }

  const capsDone = new Set();
  const addCapQuad = (a, b, na, nb) => {
    const ao = [a[0] + na[0] * half, a[1] + na[1] * half, a[2] + na[2] * half];
    const bo = [b[0] + nb[0] * half, b[1] + nb[1] * half, b[2] + nb[2] * half];
    const ai = [a[0] - na[0] * half, a[1] - na[1] * half, a[2] - na[2] * half];
    const bi = [b[0] - nb[0] * half, b[1] - nb[1] * half, b[2] - nb[2] * half];
    push(ao, bo, bi);
    push(ao, bi, ai);
  };

  for (let t = 0; t < triCount; t++) {
    const ia = t * 3;
    const ib = ia + 1;
    const ic = ia + 2;
    const tri = [
      [getV(ia), getV(ib), getN(ia), getN(ib)],
      [getV(ib), getV(ic), getN(ib), getN(ic)],
      [getV(ic), getV(ia), getN(ic), getN(ia)]
    ];
    for (const [a, b, na, nb] of tri) {
      const ka = keyFor(a[0], a[1], a[2]);
      const kb = keyFor(b[0], b[1], b[2]);
      const k = ka < kb ? `${ka}__${kb}` : `${kb}__${ka}`;
      if ((boundaryEdges.get(k) || 0) !== 1 || capsDone.has(k)) continue;
      capsDone.add(k);
      addCapQuad(a, b, na, nb);
    }
  }

  src.dispose();
  const shell = new THREE.BufferGeometry();
  shell.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  shell.computeVertexNormals();
  shell.computeBoundingSphere();
  return shell;
}

function applyPost(geometry, thickness, subdivision) {
  const quadLinePositions = geometry.userData?.quadLinePositions || null;
  let out = geometry.clone();
  if (thickness > 0) {
    const shell = buildCappedShell(out, thickness);
    out.dispose();
    out = weldGeometry(shell);
    shell.dispose();
  }

  if (subdivision <= 0) {
    const welded = weldGeometry(out);
    out.dispose();
    welded.userData = { flatShaded: true, quadLinePositions };
    return welded;
  }

  let smoothBase = weldGeometry(out);
  out.dispose();
  const smoothed = smoothIndexedGeometry(smoothBase, subdivision);
  smoothBase.dispose();
  smoothed.userData = { flatShaded: false, quadLinePositions };
  return smoothed;
}

function toOBJ(geometry) {
  const pos = geometry.getAttribute("position");
  let out = "o tpms\n";
  for (let i = 0; i < pos.count; i++) out += `v ${pos.getX(i)} ${pos.getY(i)} ${pos.getZ(i)}\n`;
  for (let i = 0; i < pos.count; i += 3) out += `f ${i + 1} ${i + 2} ${i + 3}\n`;
  return out;
}

function toSTL(geometry) {
  const pos = geometry.getAttribute("position");
  let out = "solid tpms\n";
  for (let i = 0; i < pos.count; i += 3) {
    out += "facet normal 0 0 0\n outer loop\n";
    out += `  vertex ${pos.getX(i)} ${pos.getY(i)} ${pos.getZ(i)}\n`;
    out += `  vertex ${pos.getX(i + 1)} ${pos.getY(i + 1)} ${pos.getZ(i + 1)}\n`;
    out += `  vertex ${pos.getX(i + 2)} ${pos.getY(i + 2)} ${pos.getZ(i + 2)}\n`;
    out += " endloop\nendfacet\n";
  }
  out += "endsolid tpms\n";
  return out;
}

export default function App() {
  const [settings, setSettings] = useState(DEFAULTS);
  const [rendererState, setRendererState] = useState(null);
  const [geometry, setGeometry] = useState(null);
  const [meshPhase, setMeshPhase] = useState("ready");
  const [topology, setTopology] = useState(null);

  const workerRef = useRef(null);
  const rawGeometryRef = useRef(null);
  const jobIdRef = useRef(0);
  const debounceRef = useRef(null);

  useEffect(() => {
    document.title = "Minimal_Surface_Atlas";
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL("./tpms/meshWorker.js", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.onmessage = (event) => {
      const { jobId, phase, position, normal, quadLines, topology: topo } = event.data;
      if (jobId !== jobIdRef.current) return;
      const raw = buildGeometryFromBuffers({ position, normal, quadLines });
      setTopology(topo || null);
      if (rawGeometryRef.current) rawGeometryRef.current.dispose();
      rawGeometryRef.current = raw;
      const next = applyPost(raw, settings.thickness, settings.subdivision);
      setGeometry((prev) => {
        if (prev) prev.dispose();
        return next;
      });
      if (phase === "coarse") setMeshPhase("preview");
      if (phase === "fine") setMeshPhase("ready");
    };

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (rawGeometryRef.current) rawGeometryRef.current.dispose();
      worker.terminate();
    };
  }, [settings.thickness, settings.subdivision]);

  const effectiveResolution = useMemo(() => resolveAdaptiveResolution(settings), [settings]);

  const meshParams = useMemo(() => ({
    surfaceKey: settings.surfaceKey,
    repeats: { x: 1, y: 1, z: 1 },
    frequency: settings.frequency,
    isovalue: settings.isovalue,
    crop: { x: settings.cropX, y: settings.cropY, z: settings.cropZ },
    scale: settings.scale,
    cornerOffsets: settings.cornerOffsets,
    lattice: { divX: settings.latticeDivX, divY: settings.latticeDivY, divZ: settings.latticeDivZ, offsets: settings.latticeOffsets },
    effectiveResolution
  }), [settings, effectiveResolution]);

  useEffect(() => {
    if (!workerRef.current) return;
    const jobId = ++jobIdRef.current;
    setMeshPhase("queued");
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const coarseResolution = Math.max(18, Math.floor(meshParams.effectiveResolution * 0.6));
    workerRef.current.postMessage({ jobId, phase: "coarse", params: { ...meshParams, resolution: coarseResolution } });
    debounceRef.current = setTimeout(() => {
      setMeshPhase("refining");
      workerRef.current?.postMessage({ jobId, phase: "fine", params: { ...meshParams, resolution: meshParams.effectiveResolution } });
    }, 140);
  }, [meshParams]);

  useEffect(() => {
    if (!rawGeometryRef.current) return;
    const next = applyPost(rawGeometryRef.current, settings.thickness, settings.subdivision);
    setGeometry((prev) => {
      if (prev) prev.dispose();
      return next;
    });
  }, [settings.thickness, settings.subdivision]);

  const surface = SURFACES[settings.surfaceKey];
  const update = (key, value) => setSettings((prev) => ({ ...prev, [key]: value }));
  const updateVertPosition = (index, value) => {
    setSettings((prev) => {
      const next = prev.cornerOffsets.map((v) => [...v]);
      next[index][1] = value;
      return { ...prev, cornerOffsets: next };
    });
  };

  const setLatticeDiv = (axis, value) => {
    setSettings((prev) => {
      const next = { ...prev, [axis]: value };
      next.latticeOffsets = makeLatticeOffsets(next.latticeDivX, next.latticeDivY, next.latticeDivZ);
      return next;
    });
  };

  const resetLattice = () => {
    setSettings((prev) => ({ ...prev, latticeOffsets: makeLatticeOffsets(prev.latticeDivX, prev.latticeDivY, prev.latticeDivZ) }));
  };

  const updateLatticeOffsets = (nextOffsets) => setSettings((prev) => ({ ...prev, latticeOffsets: nextOffsets }));
  const updateCornerOffsets = (nextOffsets) => setSettings((prev) => ({ ...prev, cornerOffsets: nextOffsets }));

  const exportPreset = () => downloadText("tpms-preset.json", JSON.stringify({ ...settings, effectiveResolution }, null, 2));
  const exportOBJ = () => geometry && downloadText("tpms-surface.obj", toOBJ(geometry));
  const exportSTL = () => geometry && downloadText("tpms-surface.stl", toSTL(geometry));
  const exportPNG = () => {
    if (!rendererState?.renderer) return;
    const a = document.createElement("a");
    a.href = rendererState.renderer.domElement.toDataURL("image/png");
    a.download = "tpms-screenshot.png";
    a.click();
  };

  return (
    <div className="app">
      <aside className="panel controls">
        <h1>Minimal Surface Atlas</h1>
        <p className="tag">Wheel = Zoom, MMB = Pan, RMB = Orbit</p>

        <div className="sectionCard">
          <label>Geometry</label>
          <select value={settings.surfaceKey} onChange={(e) => update("surfaceKey", e.target.value)}>
            {SURFACE_ORDER.map((key) => <option key={key} value={key}>{SURFACES[key].label}</option>)}
          </select>

          <ControlNumberSlider label="Vert Position 1" value={settings.cornerOffsets[0]?.[1] ?? 0} min={-2} max={2} step={0.01} onChange={(v) => updateVertPosition(0, v)} />
          <ControlNumberSlider label="Vert Position 2" value={settings.cornerOffsets[1]?.[1] ?? 0} min={-2} max={2} step={0.01} onChange={(v) => updateVertPosition(1, v)} />
          <ControlNumberSlider label="Vert Position 3" value={settings.cornerOffsets[2]?.[1] ?? 0} min={-2} max={2} step={0.01} onChange={(v) => updateVertPosition(2, v)} />
          <ControlNumberSlider label="Vert Position 4" value={settings.cornerOffsets[3]?.[1] ?? 0} min={-2} max={2} step={0.01} onChange={(v) => updateVertPosition(3, v)} />
          <ControlNumberSlider label="Thickness" value={settings.thickness} min={0} max={0.8} step={0.01} onChange={(v) => update("thickness", v)} />
          <IntSlider label="Subdivision" value={settings.subdivision} min={0} max={3} onChange={(v) => update("subdivision", v)} />
        </div>

        <div className="sectionCard">
          <h3>Array</h3>
        <IntSlider label="Length Count" value={settings.arrayX} min={1} max={20} onChange={(v) => update("arrayX", v)} />
        <IntSlider label="Width Count" value={settings.arrayY} min={1} max={20} onChange={(v) => update("arrayY", v)} />
        <IntSlider label="Height Count" value={settings.arrayZ} min={1} max={20} onChange={(v) => update("arrayZ", v)} />
        </div>

        <div className="sectionCard">
        <h3>Lattice</h3>
        <IntSlider label="Length Division" value={settings.latticeDivX} min={1} max={20} onChange={(v) => setLatticeDiv("latticeDivX", v)} />
        <IntSlider label="Width Division" value={settings.latticeDivY} min={1} max={20} onChange={(v) => setLatticeDiv("latticeDivY", v)} />
        <IntSlider label="Height Division" value={settings.latticeDivZ} min={1} max={20} onChange={(v) => setLatticeDiv("latticeDivZ", v)} />
        <button onClick={resetLattice}>Reset</button>
        </div>

        <div className="sectionCard">
        <h3>Display</h3>
        <label className="inlineCheck"><input type="checkbox" checked={settings.showGrid} onChange={(e) => update("showGrid", e.target.checked)} />Base Grid</label>
        <label className="inlineCheck"><input type="checkbox" checked={settings.showBoundingBox} onChange={(e) => update("showBoundingBox", e.target.checked)} />Bounding Boxes</label>
        <label className="inlineCheck"><input type="checkbox" checked={settings.showLatticeControls} onChange={(e) => update("showLatticeControls", e.target.checked)} />Lattice Controls</label>
        <label className="inlineCheck"><input type="checkbox" checked={settings.showMeshWires} onChange={(e) => update("showMeshWires", e.target.checked)} />Mesh Wires</label>
        <label className="inlineCheck"><input type="checkbox" checked={settings.foilMaterial} onChange={(e) => update("foilMaterial", e.target.checked)} />Foil Material</label>
        <label className="inlineCheck"><input type="checkbox" checked={settings.showBackFaces} onChange={(e) => update("showBackFaces", e.target.checked)} />Back Faces</label>
        <label>Gumball Mode</label>
        <select value={settings.gumballMode} onChange={(e) => update("gumballMode", e.target.value)}>
          <option value="translate">Move</option>
          <option value="rotate">Rotate</option>
        </select>
        {settings.foilMaterial ? <>
          <label>Dichroic Color A</label>
          <input type="color" value={settings.dichroicA} onChange={(e) => update("dichroicA", e.target.value)} />
          <label>Dichroic Color B</label>
          <input type="color" value={settings.dichroicB} onChange={(e) => update("dichroicB", e.target.value)} />
          <label>Dichroic Color C</label>
          <input type="color" value={settings.dichroicC} onChange={(e) => update("dichroicC", e.target.value)} />
          <ControlNumberSlider label="Dichroic Shift" value={settings.dichroicPower} min={0.6} max={4} step={0.01} onChange={(v) => update("dichroicPower", v)} />
        </> : null}

        <label>Display Mode</label>
        <select value={settings.displayMode} onChange={(e) => update("displayMode", e.target.value)}>
          <option value="solid">Solid</option>
          <option value="wireframe">Wireframe</option>
          <option value="points">Points</option>
        </select>
        </div>

        <div className="sectionCard">
        <h3>Export</h3>
        <div className="btnrow">
          <button onClick={exportSTL}>Export STL</button>
          <button onClick={exportOBJ}>Export OBJ</button>
          <button onClick={exportPNG}>PNG</button>
          <button onClick={exportPreset}>JSON</button>
        </div>
        <p className="tiny">Effective grid: {effectiveResolution}<br />Meshing: {meshPhase}</p>
        {settings.surfaceKey === "batwing" && topology ? (
          <p className="tiny">
            Batwing Topology: {topology.generatedVertices} verts, {topology.quadRegions} quads, {topology.triangulatedFaces} tris
          </p>
        ) : null}
        </div>
      </aside>

      <main className="stage">
        <Viewport3D
          geometry={geometry}
          settings={settings}
          onRendererReady={(renderer, scene, camera) => setRendererState({ renderer, scene, camera })}
          onCornerOffsetsChange={updateCornerOffsets}
          onLatticeOffsetsChange={updateLatticeOffsets}
        />
      </main>

      <aside className="panel info">
        <h2>{surface.label}</h2>
        <p><strong>Equation:</strong> {surface.equation}</p>
        <p><strong>Generated as:</strong> Implicit approximation + marching cubes style polygonization.</p>
        {surface.warning ? <p className="warn"><strong>Warning:</strong> {surface.warning}</p> : null}
        <p><strong>Design potential:</strong> {surface.notes.design}</p>
        <p><strong>Structural behavior:</strong> {surface.notes.structural}</p>
        <p><strong>Fabrication notes:</strong> {surface.notes.fabrication}</p>
      </aside>
    </div>
  );
}
