import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

const BOX_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7]
];
const BASE_CORNERS = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]
];

function hexToColor(hex) {
  return new THREE.Color(hex);
}

function getMaterial(settings, wireframe = false) {
  const shared = { wireframe, side: THREE.DoubleSide };

  if (settings.material === "dichroic") {
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.18,
      metalness: 0.85,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      reflectivity: 1,
      ...shared
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uColorA = { value: hexToColor(settings.dichroicA) };
      shader.uniforms.uColorB = { value: hexToColor(settings.dichroicB) };
      shader.uniforms.uColorC = { value: hexToColor(settings.dichroicC) };
      shader.uniforms.uFresnelPow = { value: settings.dichroicPower };

      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `#include <common>\nuniform vec3 uColorA; uniform vec3 uColorB; uniform vec3 uColorC; uniform float uFresnelPow;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <dithering_fragment>",
        `
          float ndv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
          float fres = pow(1.0 - clamp(ndv, 0.0, 1.0), uFresnelPow);
          float stripe = 0.5 + 0.5 * sin((vViewPosition.y + vViewPosition.x) * 5.0);
          vec3 cAB = mix(uColorA, uColorB, fres);
          vec3 cMix = mix(cAB, uColorC, stripe * (0.35 + fres * 0.65));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, cMix, 0.72);
          #include <dithering_fragment>
        `
      );
    };

    mat.needsUpdate = true;
    return mat;
  }

  if (settings.material === "concrete") return new THREE.MeshStandardMaterial({ color: 0xb8b3aa, roughness: 0.95, metalness: 0.05, ...shared });
  if (settings.material === "ceramic") return new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.7, metalness: 0.1, ...shared });
  if (settings.material === "metal") return new THREE.MeshStandardMaterial({ color: 0x9ba3a6, roughness: 0.3, metalness: 0.7, ...shared });
  return new THREE.MeshStandardMaterial({ color: 0x7da0a8, roughness: 0.55, metalness: 0.2, ...shared });
}

function cornerPosition(cornerIndex, crop, offset, scale) {
  const b = BASE_CORNERS[cornerIndex];
  return new THREE.Vector3(
    ((b[0] * crop.x * 0.5) + offset[0]) * scale,
    ((b[1] * crop.y * 0.5) + offset[1]) * scale,
    ((b[2] * crop.z * 0.5) + offset[2]) * scale
  );
}

export function Viewport3D({ geometry, settings, onRendererReady, onCornerOffsetsChange }) {
  const mountRef = useRef(null);
  const meshRef = useRef(null);
  const sceneRef = useRef(null);
  const controlsRef = useRef(null);
  const cameraRef = useRef(null);
  const rendererRef = useRef(null);
  const handlesRef = useRef([]);
  const boxLinesRef = useRef(null);
  const settingsRef = useRef(settings);

  const dragStateRef = useRef({ active: false, index: -1, plane: new THREE.Plane(), offset: new THREE.Vector3() });

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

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

    const hemi = new THREE.HemisphereLight(0xdde8ff, 0x07090f, 0.9);
    const dir = new THREE.DirectionalLight(0xffffff, 1.3);
    dir.position.set(8, 10, 6);
    const rim = new THREE.DirectionalLight(0x6fc0ff, 0.55);
    rim.position.set(-7, 3, -5);
    scene.add(hemi, dir, rim);

    const grid = new THREE.GridHelper(40, 40, 0x3d5872, 0x1a2a3a);
    grid.position.y = -4;
    scene.add(grid);

    const lineGeom = new THREE.BufferGeometry();
    lineGeom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(BOX_EDGES.length * 2 * 3), 3));
    const lineMat = new THREE.LineBasicMaterial({ color: 0xb58f50, transparent: true, opacity: 0.9 });
    const lines = new THREE.LineSegments(lineGeom, lineMat);
    boxLinesRef.current = lines;
    scene.add(lines);

    handlesRef.current = BASE_CORNERS.map(() => {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xc500ff })
      );
      scene.add(m);
      return m;
    });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const getPointer = (ev) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (ev) => {
      getPointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(handlesRef.current, false);
      if (!hits.length) return;
      const hit = hits[0];
      const index = handlesRef.current.indexOf(hit.object);
      if (index < 0) return;

      dragStateRef.current.active = true;
      dragStateRef.current.index = index;
      dragStateRef.current.plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), hit.point);
      dragStateRef.current.offset.copy(hit.point).sub(hit.object.position);
      controls.enabled = false;
    };

    const onPointerMove = (ev) => {
      if (!dragStateRef.current.active) return;
      getPointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const point = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(dragStateRef.current.plane, point)) return;

      const live = settingsRef.current;
      const idx = dragStateRef.current.index;
      const base = cornerPosition(idx, { x: live.cropX, y: live.cropY, z: live.cropZ }, [0, 0, 0], live.scale);
      const local = point.clone().sub(dragStateRef.current.offset);
      const nextOffset = local.sub(base);
      const clamped = [
        THREE.MathUtils.clamp(nextOffset.x / live.scale, -live.cropX * 0.45, live.cropX * 0.45),
        THREE.MathUtils.clamp(nextOffset.y / live.scale, -live.cropY * 0.45, live.cropY * 0.45),
        THREE.MathUtils.clamp(nextOffset.z / live.scale, -live.cropZ * 0.45, live.cropZ * 0.45)
      ];
      const updated = live.cornerOffsets.map((v) => [...v]);
      updated[idx] = clamped;
      onCornerOffsetsChange(updated);
    };

    const onPointerUp = () => {
      dragStateRef.current.active = false;
      dragStateRef.current.index = -1;
      controls.enabled = true;
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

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
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("resize", onResize);
      controls.dispose();
      if (frameId) cancelAnimationFrame(frameId);
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    if (!boxLinesRef.current || !handlesRef.current.length) return;
    const points = settings.cornerOffsets.map((off, i) => cornerPosition(i, { x: settings.cropX, y: settings.cropY, z: settings.cropZ }, off, settings.scale));
    const pos = boxLinesRef.current.geometry.getAttribute("position");
    let p = 0;
    for (const [a, b] of BOX_EDGES) {
      pos.setXYZ(p++, points[a].x, points[a].y, points[a].z);
      pos.setXYZ(p++, points[b].x, points[b].y, points[b].z);
    }
    pos.needsUpdate = true;

    for (let i = 0; i < handlesRef.current.length; i++) {
      handlesRef.current[i].position.copy(points[i]);
      handlesRef.current[i].scale.setScalar(settings.scale);
    }
  }, [settings.cornerOffsets, settings.cropX, settings.cropY, settings.cropZ, settings.scale]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !geometry) return;

    if (meshRef.current) {
      if (meshRef.current.geometry) meshRef.current.geometry.dispose();
      meshRef.current.material.dispose();
      scene.remove(meshRef.current);
      meshRef.current = null;
    }

    if (settings.displayMode === "points") {
      const mat = new THREE.PointsMaterial({ color: 0x8ad8ff, size: 0.03 });
      const pts = new THREE.Points(geometry, mat);
      if (clipPlane) mat.clippingPlanes = [clipPlane];
      meshRef.current = pts;
      scene.add(pts);
      return;
    }

    const wire = settings.displayMode === "wireframe";
    const mat = getMaterial(settings, wire);
    if (clipPlane) mat.clippingPlanes = [clipPlane];
    const mesh = new THREE.Mesh(geometry, mat);
    meshRef.current = mesh;
    scene.add(mesh);
  }, [geometry, settings, clipPlane]);

  return <div className="viewport" ref={mountRef} />;
}
