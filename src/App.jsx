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
  mode: "unit",
  resolution: 34,
  adaptiveQuality: true,
  arrayX: 1,
  arrayY: 1,
  arrayZ: 1,
  frequency: 1,
  isovalue: 0,
  thickness: 0.22,
  meshThickness: 0,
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

function subdivideOnce(geometry) {
  const src = geometry.toNonIndexed();
  const pos = src.getAttribute("position");
  const out = [];
  const v = (i) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  const mid = (a, b) => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  const pushTri = (a, b, c) => out.push(...a, ...b, ...c);
  for (let i = 0; i < pos.count; i += 3) {
    const a = v(i), b = v(i + 1), c = v(i + 2);
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    pushTri(a, ab, ca);
    pushTri(ab, b, bc);
    pushTri(ca, bc, c);
    pushTri(ab, bc, ca);
  }
  src.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function applyPost(geometry, meshThickness, subdivision) {
  const out = geometry.clone().toNonIndexed();
  if (meshThickness > 0) {
    const pos = out.getAttribute("position");
    const nrm = out.getAttribute("normal");
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, pos.getX(i) + nrm.getX(i) * meshThickness, pos.getY(i) + nrm.getY(i) * meshThickness, pos.getZ(i) + nrm.getZ(i) * meshThickness);
    }
    pos.needsUpdate = true;
  }
  if (subdivision > 0) {
    let smooth = out;
    for (let i = 0; i < subdivision; i++) {
      const next = subdivideOnce(smooth);
      smooth.dispose();
      smooth = next;
    }
    return smooth;
  }
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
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
      const { jobId, phase, position, normal } = event.data;
      if (jobId !== jobIdRef.current) return;
      const raw = buildGeometryFromBuffers({ position, normal });
      if (rawGeometryRef.current) rawGeometryRef.current.dispose();
      rawGeometryRef.current = raw;
      const next = applyPost(raw, settings.meshThickness, settings.subdivision);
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
  }, [settings.meshThickness, settings.subdivision]);

  const effectiveResolution = useMemo(() => resolveAdaptiveResolution(settings), [settings]);

  const meshParams = useMemo(() => ({
    surfaceKey: settings.surfaceKey,
    repeats: { x: 1, y: 1, z: 1 },
    frequency: settings.frequency,
    isovalue: settings.isovalue,
    thickness: settings.thickness,
    mode: settings.mode,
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
    const next = applyPost(rawGeometryRef.current, settings.meshThickness, settings.subdivision);
    setGeometry((prev) => {
      if (prev) prev.dispose();
      return next;
    });
  }, [settings.meshThickness, settings.subdivision]);

  const surface = SURFACES[settings.surfaceKey];
  const update = (key, value) => setSettings((prev) => ({ ...prev, [key]: value }));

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
        <h1>TPMS Surface Lab</h1>
        <p className="tag">Implicit approximation workflow for architectural computational design.</p>

        <label>Surface</label>
        <select value={settings.surfaceKey} onChange={(e) => update("surfaceKey", e.target.value)}>
          {SURFACE_ORDER.map((key) => <option key={key} value={key}>{SURFACES[key].label}</option>)}
        </select>

        <label>Architectural Mode</label>
        <select value={settings.mode} onChange={(e) => update("mode", e.target.value)}>
          <option value="unit">Unit Cell Mode</option>
          <option value="wall">Wall Mode</option>
          <option value="block">Block Mode</option>
        </select>

        <ControlNumberSlider label="Frequency" value={settings.frequency} min={0.4} max={2.5} step={0.01} onChange={(v) => update("frequency", v)} />
        <ControlNumberSlider label="Isovalue" value={settings.isovalue} min={-1.5} max={1.5} step={0.01} onChange={(v) => update("isovalue", v)} />
        <ControlNumberSlider label="Field Thickness" value={settings.thickness} min={0.05} max={0.8} step={0.01} onChange={(v) => update("thickness", v)} />
        <ControlNumberSlider label="Mesh Thickness" value={settings.meshThickness} min={0} max={0.35} step={0.01} onChange={(v) => update("meshThickness", v)} />
        <IntSlider label="Subdivisions" value={settings.subdivision} min={0} max={3} onChange={(v) => update("subdivision", v)} />

        <ControlNumberSlider label="Crop X" value={settings.cropX} min={2} max={12} step={0.01} onChange={(v) => update("cropX", v)} />
        <ControlNumberSlider label="Crop Y" value={settings.cropY} min={2} max={12} step={0.01} onChange={(v) => update("cropY", v)} />
        <ControlNumberSlider label="Crop Z" value={settings.cropZ} min={2} max={12} step={0.01} onChange={(v) => update("cropZ", v)} />

        <IntSlider label="Resolution" value={settings.resolution} min={18} max={54} onChange={(v) => update("resolution", v)} />
        <label className="inlineCheck"><input type="checkbox" checked={settings.adaptiveQuality} onChange={(e) => update("adaptiveQuality", e.target.checked)} />Adaptive quality</label>
        <p className="tiny">Effective grid: {effectiveResolution}<br />Meshing: {meshPhase}</p>

        <h3>Array</h3>
        <IntSlider label="Length Count" value={settings.arrayX} min={1} max={20} onChange={(v) => update("arrayX", v)} />
        <IntSlider label="Width Count" value={settings.arrayY} min={1} max={20} onChange={(v) => update("arrayY", v)} />
        <IntSlider label="Height Count" value={settings.arrayZ} min={1} max={20} onChange={(v) => update("arrayZ", v)} />

        <h3>Lattice</h3>
        <IntSlider label="Length Division" value={settings.latticeDivX} min={1} max={20} onChange={(v) => setLatticeDiv("latticeDivX", v)} />
        <IntSlider label="Width Division" value={settings.latticeDivY} min={1} max={20} onChange={(v) => setLatticeDiv("latticeDivY", v)} />
        <IntSlider label="Height Division" value={settings.latticeDivZ} min={1} max={20} onChange={(v) => setLatticeDiv("latticeDivZ", v)} />
        <button onClick={resetLattice}>Reset</button>

        <label>Gumball Mode</label>
        <select value={settings.gumballMode} onChange={(e) => update("gumballMode", e.target.value)}>
          <option value="translate">Move</option>
          <option value="rotate">Rotate</option>
        </select>

        <label>Material</label>
        <select value={settings.material} onChange={(e) => update("material", e.target.value)}>
          <option value="dichroic">Dichroic Metal</option>
          <option value="stone">Stone Composite</option>
          <option value="concrete">Concrete</option>
          <option value="ceramic">Ceramic</option>
          <option value="metal">Metal</option>
        </select>

        {settings.material === "dichroic" ? <>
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

        <div className="btnrow">
          <button onClick={exportSTL}>Export STL</button>
          <button onClick={exportOBJ}>Export OBJ</button>
          <button onClick={exportPNG}>PNG</button>
          <button onClick={exportPreset}>JSON</button>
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
