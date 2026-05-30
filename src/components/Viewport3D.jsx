import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

function getMaterial(name, wireframe = false) {
  const shared = { wireframe, side: THREE.DoubleSide };
  if (name === "concrete") return new THREE.MeshStandardMaterial({ color: 0xb8b3aa, roughness: 0.95, metalness: 0.05, ...shared });
  if (name === "ceramic") return new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.7, metalness: 0.1, ...shared });
  if (name === "metal") return new THREE.MeshStandardMaterial({ color: 0x9ba3a6, roughness: 0.3, metalness: 0.7, ...shared });
  return new THREE.MeshStandardMaterial({ color: 0x7da0a8, roughness: 0.55, metalness: 0.2, ...shared });
}

export function Viewport3D({ geometry, settings, onRendererReady }) {
  const mountRef = useRef(null);
  const meshRef = useRef(null);
  const rendererRef = useRef(null);
  const sceneRef = useRef(null);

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
    scene.background = new THREE.Color(0xf1f3f1);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, mount.clientWidth / mount.clientHeight, 0.1, 1000);
    camera.position.set(6, 5, 8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.localClippingEnabled = true;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    const hemi = new THREE.HemisphereLight(0xffffff, 0x76808a, 1);
    const dir = new THREE.DirectionalLight(0xffffff, 1.2);
    dir.position.set(8, 10, 6);
    scene.add(hemi, dir);

    const grid = new THREE.GridHelper(20, 20, 0x8ea49c, 0xcdd7d3);
    scene.add(grid);

    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      requestAnimationFrame(animate);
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
      window.removeEventListener("resize", onResize);
      controls.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [onRendererReady]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !geometry) return;

    if (meshRef.current) {
      meshRef.current.geometry.dispose();
      meshRef.current.material.dispose();
      scene.remove(meshRef.current);
      meshRef.current = null;
    }

    if (settings.displayMode === "points") {
      const mat = new THREE.PointsMaterial({ color: 0x2e4e57, size: 0.03 });
      const pts = new THREE.Points(geometry, mat);
      if (clipPlane) mat.clippingPlanes = [clipPlane];
      meshRef.current = pts;
      scene.add(pts);
      return;
    }

    const wire = settings.displayMode === "wireframe";
    const mat = getMaterial(settings.material, wire);
    if (clipPlane) mat.clippingPlanes = [clipPlane];
    const mesh = new THREE.Mesh(geometry, mat);
    meshRef.current = mesh;
    scene.add(mesh);
  }, [geometry, settings.displayMode, settings.material, clipPlane]);

  return <div className="viewport" ref={mountRef} />;
}
