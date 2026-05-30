import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";

const BOX_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7]
];
const BASE_CORNERS = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]
];

function latticeIndex(ix, iy, iz, nx, ny) {
  return ix + nx * (iy + ny * iz);
}

function hexToColor(hex) {
  return new THREE.Color(hex);
}

function getMaterial(settings, wireframe = false, flatShading = false) {
  const shared = { wireframe, flatShading, side: settings.showBackFaces ? THREE.DoubleSide : THREE.FrontSide };
  if (settings.foilMaterial) {
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0.85, clearcoat: 1, clearcoatRoughness: 0.08, reflectivity: 1, ...shared });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uColorA = { value: hexToColor(settings.dichroicA) };
      shader.uniforms.uColorB = { value: hexToColor(settings.dichroicB) };
      shader.uniforms.uColorC = { value: hexToColor(settings.dichroicC) };
      shader.uniforms.uFresnelPow = { value: settings.dichroicPower };
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uColorA; uniform vec3 uColorB; uniform vec3 uColorC; uniform float uFresnelPow;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <dithering_fragment>", `
        float ndv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float fres = pow(1.0 - clamp(ndv, 0.0, 1.0), uFresnelPow);
        float stripe = 0.5 + 0.5 * sin((vViewPosition.y + vViewPosition.x) * 5.0);
        vec3 cAB = mix(uColorA, uColorB, fres);
        vec3 cMix = mix(cAB, uColorC, stripe * (0.35 + fres * 0.65));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, cMix, 0.72);
        #include <dithering_fragment>
      `);
    };
    mat.needsUpdate = true;
    return mat;
  }
  return new THREE.MeshStandardMaterial({ color: 0x7da0a8, roughness: 0.55, metalness: 0.2, ...shared });
}

function cornerPosition(cornerIndex, crop, offset, scale) {
  const b = BASE_CORNERS[cornerIndex];
  return new THREE.Vector3(((b[0] * crop.x * 0.5) + offset[0]) * scale, ((b[1] * crop.y * 0.5) + offset[1]) * scale, ((b[2] * crop.z * 0.5) + offset[2]) * scale);
}

function baseLatticePoint(ix, iy, iz, divX, divY, divZ, crop, scale) {
  const tx = ix / divX;
  const ty = iy / divY;
  const tz = iz / divZ;
  return new THREE.Vector3(((tx - 0.5) * crop.x) * scale, ((ty - 0.5) * crop.y) * scale, ((tz - 0.5) * crop.z) * scale);
}

export function Viewport3D({ geometry, settings, onRendererReady, onCornerOffsetsChange, onLatticeOffsetsChange }) {
  const mountRef = useRef(null);
  const sceneRef = useRef(null);
  const meshGroupRef = useRef(null);
  const controlsRef = useRef(null);
  const cameraRef = useRef(null);
  const rendererRef = useRef(null);
  const settingsRef = useRef(settings);

  const cornerHandlesRef = useRef([]);
  const latticeHandlesRef = useRef([]);
  const boxLinesRef = useRef(null);
  const latticeLinesRef = useRef(null);
  const gridRef = useRef(null);
  const transformRef = useRef(null);
  const activeHandleRef = useRef(null);

  useEffect(() => { settingsRef.current = settings; }, [settings]);

  const clipPlane = useMemo(() => {
    const axis = settings.sectionAxis;
    const d = settings.sectionOffset;
    if (axis === "none") return null;
    if (axis === "x") return new THREE.Plane(new THREE.Vector3(-1, 0, 0), d);
    if (axis === "y") return new THREE.Plane(new THREE.Vector3(0, -1, 0), d);
    return new THREE.Plane(new THREE.Vector3(0, 0, -1), d);
  }, [settings.sectionAxis, settings.sectionOffset]);

  useEffect(() => {
    const mount = mountRef.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05080d);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, mount.clientWidth / mount.clientHeight, 0.1, 1000);
    camera.position.set(6, 5, 8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.localClippingEnabled = true;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controlsRef.current = controls;

    const transform = new TransformControls(camera, renderer.domElement);
    transform.setMode(settingsRef.current.gumballMode || "translate");
    transform.setSize(0.8);
    transform.addEventListener("dragging-changed", (e) => { controls.enabled = !e.value; });
    transform.addEventListener("objectChange", () => {
      const handle = activeHandleRef.current;
      if (!handle) return;
      const s = settingsRef.current;
      if (handle.kind === "corner") {
        const base = cornerPosition(handle.index, { x: s.cropX, y: s.cropY, z: s.cropZ }, [0, 0, 0], s.scale);
        const d = handle.object.position.clone().sub(base);
        const next = s.cornerOffsets.map((v) => [...v]);
        next[handle.index] = [d.x / s.scale, d.y / s.scale, d.z / s.scale];
        onCornerOffsetsChange(next);
      } else if (handle.kind === "lattice") {
        const { ix, iy, iz } = handle;
        const base = baseLatticePoint(ix, iy, iz, s.latticeDivX, s.latticeDivY, s.latticeDivZ, { x: s.cropX, y: s.cropY, z: s.cropZ }, s.scale);
        const d = handle.object.position.clone().sub(base);
        const nx = s.latticeDivX + 1;
        const ny = s.latticeDivY + 1;
        const id = latticeIndex(ix, iy, iz, nx, ny);
        const next = s.latticeOffsets.map((v) => [...v]);
        next[id] = [d.x / s.scale, d.y / s.scale, d.z / s.scale];
        onLatticeOffsetsChange(next);
      }
    });
    scene.add(transform);
    transformRef.current = transform;

    const hemi = new THREE.HemisphereLight(0xdde8ff, 0x07090f, 0.9);
    const dir = new THREE.DirectionalLight(0xffffff, 1.3);
    dir.position.set(8, 10, 6);
    const rim = new THREE.DirectionalLight(0x6fc0ff, 0.55);
    rim.position.set(-7, 3, -5);
    scene.add(hemi, dir, rim);

    const grid = new THREE.GridHelper(40, 40, 0x3d5872, 0x1a2a3a);
    grid.position.y = -4;
    scene.add(grid);
    grid.visible = !!settingsRef.current.showGrid;
    gridRef.current = grid;

    meshGroupRef.current = new THREE.Group();
    scene.add(meshGroupRef.current);

    const boxGeom = new THREE.BufferGeometry();
    boxGeom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(BOX_EDGES.length * 2 * 3), 3));
    boxLinesRef.current = new THREE.LineSegments(boxGeom, new THREE.LineBasicMaterial({ color: 0xb58f50 }));
    scene.add(boxLinesRef.current);
    boxLinesRef.current.visible = !!settingsRef.current.showBoundingBox;

    latticeLinesRef.current = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x8ea1b3, transparent: true, opacity: 0.45 }));
    scene.add(latticeLinesRef.current);
    latticeLinesRef.current.visible = !!settingsRef.current.showLatticeControls;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (ev) => {
      if (transform.dragging) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const picks = [...cornerHandlesRef.current, ...latticeHandlesRef.current];
      const hit = raycaster.intersectObjects(picks, false)[0];
      if (!hit) return;
      activeHandleRef.current = hit.object.userData;
      transform.attach(hit.object);
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);

    let frameId = null;
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };
    animate();

    const onResize = () => {
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    };
    window.addEventListener("resize", onResize);

    if (onRendererReady) onRendererReady(renderer, scene, camera);

    return () => {
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResize);
      controls.dispose();
      transform.dispose();
      if (frameId) cancelAnimationFrame(frameId);
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    if (!transformRef.current) return;
    transformRef.current.setMode(settings.gumballMode === "rotate" ? "rotate" : "translate");
  }, [settings.gumballMode]);

  useEffect(() => {
    if (!gridRef.current) return;
    gridRef.current.visible = !!settings.showGrid;
  }, [settings.showGrid]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !boxLinesRef.current || !latticeLinesRef.current) return;

    for (const h of cornerHandlesRef.current) scene.remove(h);
    for (const h of latticeHandlesRef.current) scene.remove(h);
    cornerHandlesRef.current = [];
    latticeHandlesRef.current = [];

    const corners = settings.cornerOffsets.map((off, i) => cornerPosition(i, { x: settings.cropX, y: settings.cropY, z: settings.cropZ }, off, settings.scale));
    const boxPos = boxLinesRef.current.geometry.getAttribute("position");
    let p = 0;
    for (const [a, b] of BOX_EDGES) {
      boxPos.setXYZ(p++, corners[a].x, corners[a].y, corners[a].z);
      boxPos.setXYZ(p++, corners[b].x, corners[b].y, corners[b].z);
    }
    boxPos.needsUpdate = true;

    for (let i = 0; i < corners.length; i++) {
      const handle = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 14), new THREE.MeshBasicMaterial({ color: 0xc500ff }));
      handle.position.copy(corners[i]);
      handle.userData = { kind: "corner", index: i, object: handle };
      cornerHandlesRef.current.push(handle);
      scene.add(handle);
    }

    const divX = settings.latticeDivX;
    const divY = settings.latticeDivY;
    const divZ = settings.latticeDivZ;
    const nx = divX + 1;
    const ny = divY + 1;
    const nz = divZ + 1;

    const lpoints = [];
    for (let iz = 0; iz < nz; iz++) {
      for (let iy = 0; iy < ny; iy++) {
        for (let ix = 0; ix < nx; ix++) {
          const base = baseLatticePoint(ix, iy, iz, divX, divY, divZ, { x: settings.cropX, y: settings.cropY, z: settings.cropZ }, settings.scale);
          const off = settings.latticeOffsets[latticeIndex(ix, iy, iz, nx, ny)] || [0, 0, 0];
          const pos = base.add(new THREE.Vector3(off[0] * settings.scale, off[1] * settings.scale, off[2] * settings.scale));
          lpoints.push({ ix, iy, iz, pos });

          const handle = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffaa66 }));
          handle.position.copy(pos);
          handle.userData = { kind: "lattice", ix, iy, iz, object: handle };
          latticeHandlesRef.current.push(handle);
          scene.add(handle);
        }
      }
    }

    const lineVerts = [];
    const at = (ix, iy, iz) => lpoints[latticeIndex(ix, iy, iz, nx, ny)].pos;
    for (let iz = 0; iz < nz; iz++) for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
      if (ix < nx - 1) { const a = at(ix, iy, iz), b = at(ix + 1, iy, iz); lineVerts.push(a.x, a.y, a.z, b.x, b.y, b.z); }
      if (iy < ny - 1) { const a = at(ix, iy, iz), b = at(ix, iy + 1, iz); lineVerts.push(a.x, a.y, a.z, b.x, b.y, b.z); }
      if (iz < nz - 1) { const a = at(ix, iy, iz), b = at(ix, iy, iz + 1); lineVerts.push(a.x, a.y, a.z, b.x, b.y, b.z); }
    }
    latticeLinesRef.current.geometry.dispose();
    latticeLinesRef.current.geometry = new THREE.BufferGeometry();
    latticeLinesRef.current.geometry.setAttribute("position", new THREE.Float32BufferAttribute(lineVerts, 3));
    boxLinesRef.current.visible = !!settings.showBoundingBox;
    latticeLinesRef.current.visible = !!settings.showLatticeControls;

    for (const h of cornerHandlesRef.current) h.visible = !!settings.showBoundingBox;
    for (const h of latticeHandlesRef.current) h.visible = !!settings.showLatticeControls;
  }, [settings.cornerOffsets, settings.latticeOffsets, settings.latticeDivX, settings.latticeDivY, settings.latticeDivZ, settings.cropX, settings.cropY, settings.cropZ, settings.scale, settings.showBoundingBox, settings.showLatticeControls]);

  useEffect(() => {
    const group = meshGroupRef.current;
    if (!group || !geometry) return;
    while (group.children.length) {
      const c = group.children.pop();
      // Geometry is owned by App state and shared across instances.
      if (c.type === "LineSegments") c.geometry?.dispose?.();
      c.material?.dispose?.();
      group.remove(c);
    }

    const wire = settings.displayMode === "wireframe";
    const flatShading = !!geometry.userData?.flatShaded;
    const mat = settings.displayMode === "points" ? new THREE.PointsMaterial({ color: 0x8ad8ff, size: 0.03 }) : getMaterial(settings, wire, flatShading);
    if (clipPlane) mat.clippingPlanes = [clipPlane];

    const stepX = settings.cropX * settings.scale;
    const stepY = settings.cropY * settings.scale;
    const stepZ = settings.cropZ * settings.scale;
    const quadLinePositions = geometry.userData?.quadLinePositions || null;

    for (let iz = 0; iz < settings.arrayZ; iz++) {
      for (let iy = 0; iy < settings.arrayY; iy++) {
        for (let ix = 0; ix < settings.arrayX; ix++) {
          const obj = settings.displayMode === "points" ? new THREE.Points(geometry, mat.clone()) : new THREE.Mesh(geometry, mat.clone());
          obj.position.set((ix - (settings.arrayX - 1) * 0.5) * stepX, (iy - (settings.arrayY - 1) * 0.5) * stepY, (iz - (settings.arrayZ - 1) * 0.5) * stepZ);
          group.add(obj);
          if (settings.showMeshWires && quadLinePositions && settings.displayMode !== "points") {
            const lineGeom = new THREE.BufferGeometry();
            lineGeom.setAttribute("position", new THREE.BufferAttribute(quadLinePositions, 3));
            const lineMat = new THREE.LineBasicMaterial({ color: 0x71829d, transparent: true, opacity: 0.7 });
            const lines = new THREE.LineSegments(lineGeom, lineMat);
            lines.position.copy(obj.position);
            group.add(lines);
          }
        }
      }
    }
  }, [geometry, settings.displayMode, settings.foilMaterial, settings.showBackFaces, settings.showMeshWires, settings.arrayX, settings.arrayY, settings.arrayZ, settings.cropX, settings.cropY, settings.cropZ, settings.scale, settings.dichroicA, settings.dichroicB, settings.dichroicC, settings.dichroicPower, clipPlane]);

  return <div className="viewport" ref={mountRef} />;
}
