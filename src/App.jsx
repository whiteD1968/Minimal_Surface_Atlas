import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Viewport3D } from "./components/Viewport3D";
import { buildGeometryFromBuffers, resolveAdaptiveResolution } from "./tpms/marching";
import { SURFACES, SURFACE_ORDER } from "./tpms/surfaces";

const DEFAULT_CORNERS = Array.from({ length: 8 }, () => [0, 0, 0]);
const TOP_CORNERS = [4, 5, 6, 7];

const DEFAULTS = {
  surfaceKey: "gyroid",
  mode: "unit",
  resolution: 34,
  adaptiveQuality: true,
  repeatsX: 2,
  repeatsY: 2,
  repeatsZ: 2,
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

function subdivideOnce(geometry) {
  const src = geometry.toNonIndexed();
  const pos = src.getAttribute("position");
  const out = [];

  const v = (i) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  const mid = (a, b) => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  const pushTri = (a, b, c) => out.push(...a, ...b, ...c);

  for (let i = 0; i < pos.count; i += 3) {
    const a = v(i);
    const b = v(i + 1);
    const c = v(i + 2);
    const ab = mid(a, b);
    const bc = mid(b, c);
    const ca = mid(c, a);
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
      pos.setXYZ(
        i,
        pos.getX(i) + nrm.getX(i) * meshThickness,
        pos.getY(i) + nrm.getY(i) * meshThickness,
        pos.getZ(i) + nrm.getZ(i) * meshThickness
      );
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
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    const bx = pos.getX(i + 1), by = pos.getY(i + 1), bz = pos.getZ(i + 1);
    const cx = pos.getX(i + 2), cy = pos.getY(i + 2), cz = pos.getZ(i + 2);
    out += "facet normal 0 0 0\n outer loop\n";
    out += `  vertex ${ax} ${ay} ${az}\n`;
    out += `  vertex ${bx} ${by} ${bz}\n`;
    out += `  vertex ${cx} ${cy} ${cz}\n`;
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
  const jobIdRef = useRef(0);
  const debounceRef = useRef(null);
  const rawGeometryRef = useRef(null);
  const meshThicknessRef = useRef(settings.meshThickness);
  const subdivisionRef = useRef(settings.subdivision);

  useEffect(() => {
    document.title = "Minimal_Surface_Atlas";
  }, []);

  useEffect(() => {
    meshThicknessRef.current = settings.meshThickness;
    subdivisionRef.current = settings.subdivision;
  }, [settings.meshThickness, settings.subdivision]);

  useEffect(() => {
    const worker = new Worker(new URL("./tpms/meshWorker.js", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.onmessage = (event) => {
      const { jobId, phase, position, normal } = event.data;
      if (jobId !== jobIdRef.current) return;

      const raw = buildGeometryFromBuffers({ position, normal });
      if (rawGeometryRef.current) rawGeometryRef.current.dispose();
      rawGeometryRef.current = raw;
      const next = applyPost(raw, meshThicknessRef.current, subdivisionRef.current);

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
  }, []);

  useEffect(() => {
    if (!rawGeometryRef.current) return;
    const next = applyPost(rawGeometryRef.current, settings.meshThickness, settings.subdivision);
    setGeometry((prev) => {
      if (prev) prev.dispose();
      return next;
    });
  }, [settings.meshThickness, settings.subdivision]);

  const effectiveResolution = useMemo(() => resolveAdaptiveResolution(settings), [settings]);

  const meshParams = useMemo(() => ({
    surfaceKey: settings.surfaceKey,
    repeats: { x: settings.repeatsX, y: settings.repeatsY, z: settings.repeatsZ },
    frequency: settings.frequency,
    isovalue: settings.isovalue,
    thickness: settings.thickness,
    mode: settings.mode,
    crop: { x: settings.cropX, y: settings.cropY, z: settings.cropZ },
    scale: settings.scale,
    cornerOffsets: settings.cornerOffsets,
    effectiveResolution
  }), [
    settings.surfaceKey, settings.repeatsX, settings.repeatsY, settings.repeatsZ, settings.frequency,
    settings.isovalue, settings.thickness, settings.mode, settings.cropX, settings.cropY, settings.cropZ,
    settings.scale, settings.cornerOffsets, effectiveResolution
  ]);

  useEffect(() => {
    if (!workerRef.current) return;
    const jobId = ++jobIdRef.current;
    setMeshPhase("queued");
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const coarseResolution = Math.max(18, Math.floor(meshParams.effectiveResolution * 0.6));
    workerRef.current.postMessage({
      jobId,
      phase: "coarse",
      params: { ...meshParams, resolution: coarseResolution }
    });

    debounceRef.current = setTimeout(() => {
      setMeshPhase("refining");
      workerRef.current?.postMessage({
        jobId,
        phase: "fine",
        params: { ...meshParams, resolution: meshParams.effectiveResolution }
      });
    }, 140);
  }, [meshParams]);

  const surface = SURFACES[settings.surfaceKey];
  const update = (key, value) => setSettings((prev) => ({ ...prev, [key]: value }));

  const updateCornerOffsets = (nextOffsets) => setSettings((prev) => ({ ...prev, cornerOffsets: nextOffsets }));

  const setVertSlider = (sliderIndex, value) => {
    const cornerIndex = TOP_CORNERS[sliderIndex];
    const next = settings.cornerOffsets.map((c) => [...c]);
    next[cornerIndex][2] = value;
    updateCornerOffsets(next);
  };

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
          <option value="wall">Wall Mode (Breeze-Block / Acoustic)</option>
          <option value="block">Block Mode (Stereotomic)</option>
        </select>

        {[0, 1, 2, 3].map((i) => (
          <div key={i}>
            <label>Vert Position {i + 1}</label>
            <input type="range" min="-1.5" max="1.5" step="0.01" value={settings.cornerOffsets[TOP_CORNERS[i]][2]} onChange={(e) => setVertSlider(i, Number(e.target.value))} />
          </div>
        ))}

        <label>Field Thickness</label>
        <input type="range" min="0.05" max="0.8" step="0.01" value={settings.thickness} onChange={(e) => update("thickness", Number(e.target.value))} />

        <label>Mesh Thickness</label>
        <input type="range" min="0" max="0.35" step="0.005" value={settings.meshThickness} onChange={(e) => update("meshThickness", Number(e.target.value))} />

        <label>Subdivisions</label>
        <input type="range" min="0" max="3" step="1" value={settings.subdivision} onChange={(e) => update("subdivision", Number(e.target.value))} />

        <label>Resolution</label>
        <input type="range" min="18" max="54" value={settings.resolution} onChange={(e) => update("resolution", Number(e.target.value))} />
        <label className="inlineCheck"><input type="checkbox" checked={settings.adaptiveQuality} onChange={(e) => update("adaptiveQuality", e.target.checked)} />Adaptive quality</label>
        <p className="tiny">Effective grid: {effectiveResolution}<br />Meshing: {meshPhase}</p>

        <label>Unit Cell Repetition XYZ</label>
        <div className="triplet">
          <input type="number" min="1" max="6" value={settings.repeatsX} onChange={(e) => update("repeatsX", Number(e.target.value))} />
          <input type="number" min="1" max="6" value={settings.repeatsY} onChange={(e) => update("repeatsY", Number(e.target.value))} />
          <input type="number" min="1" max="6" value={settings.repeatsZ} onChange={(e) => update("repeatsZ", Number(e.target.value))} />
        </div>

        <label>Frequency</label>
        <input type="range" min="0.4" max="2.5" step="0.05" value={settings.frequency} onChange={(e) => update("frequency", Number(e.target.value))} />
        <label>Isovalue</label>
        <input type="range" min="-1.5" max="1.5" step="0.01" value={settings.isovalue} onChange={(e) => update("isovalue", Number(e.target.value))} />

        <label>Crop XYZ</label>
        <div className="triplet">
          <input type="number" min="2" max="12" step="0.2" value={settings.cropX} onChange={(e) => update("cropX", Number(e.target.value))} />
          <input type="number" min="2" max="12" step="0.2" value={settings.cropY} onChange={(e) => update("cropY", Number(e.target.value))} />
          <input type="number" min="2" max="12" step="0.2" value={settings.cropZ} onChange={(e) => update("cropZ", Number(e.target.value))} />
        </div>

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
          <label>Dichroic Shift</label>
          <input type="range" min="0.6" max="4" step="0.05" value={settings.dichroicPower} onChange={(e) => update("dichroicPower", Number(e.target.value))} />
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
