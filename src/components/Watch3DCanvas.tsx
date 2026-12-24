import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface Watch3DCanvasProps {
  sourceCanvas: HTMLCanvasElement | null;
  frameVersion?: number;
  frameVersionRef?: React.MutableRefObject<number>;
  crownAngleRad: number;
  crownPressed: boolean;
  reflectionsEnabled: boolean;
  width?: number;
  height?: number;
}

/**
 * Interactive Three.js 3D inspection view of the CMF Watch 3 Pro (Silver metallic case,
 * rounded aluminum bezel, light-grey silicone strap, ridged crown at 2 o'clock).
 * Maps the live 466x466 emulator framebuffer directly onto the circular OLED screen.
 */
export const Watch3DCanvas: React.FC<Watch3DCanvasProps> = ({
  sourceCanvas,
  frameVersion = 0,
  frameVersionRef,
  crownAngleRad,
  crownPressed,
  reflectionsEnabled,
  width = 480,
  height = 480,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(sourceCanvas);
  sourceCanvasRef.current = sourceCanvas;
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  const lastSyncedVersionRef = useRef<number>(-1);
  const crownGroupRef = useRef<THREE.Group | null>(null);
  const watchGroupRef = useRef<THREE.Group | null>(null);
  const glassMeshRef = useRef<THREE.Mesh | null>(null);
  const rotRef = useRef({ rx: 0.28, ry: -0.36, zoom: 5.5 });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
    camera.position.set(0, 0, rotRef.current.zoom);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio 3-point lighting for realistic silver brushed aluminum reflections
    const amb = new THREE.AmbientLight(0xffffff, 0.55);
    scene.add(amb);
    const keyLight = new THREE.DirectionalLight(0xfffaf4, 2.2);
    keyLight.position.set(4, 6, 7);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xc8d8ff, 1.3);
    rimLight.position.set(-5, -3, 4);
    scene.add(rimLight);
    const accentLight = new THREE.PointLight(0xff542e, 0.65, 16);
    accentLight.position.set(3.2, -2.5, 3.0);
    scene.add(accentLight);

    const watchGroup = new THREE.Group();
    watchGroupRef.current = watchGroup;
    scene.add(watchGroup);

    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xd9dde2,
      metalness: 0.86,
      roughness: 0.24,
    });
    const darkSilverMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a8,
      metalness: 0.82,
      roughness: 0.34,
    });
    const strapMat = new THREE.MeshStandardMaterial({
      color: 0xc9ccd1, // Light-grey silicone strap
      metalness: 0.04,
      roughness: 0.78,
    });
    const gasketMat = new THREE.MeshStandardMaterial({
      color: 0x0c0d0f,
      metalness: 0.15,
      roughness: 0.55,
    });

    // Main circular silver aluminum case body (cylinder rotated so face points +Z)
    const bodyGeo = new THREE.CylinderGeometry(1.16, 1.11, 0.36, 72);
    bodyGeo.rotateX(Math.PI / 2);
    const bodyMesh = new THREE.Mesh(bodyGeo, silverMat);
    watchGroup.add(bodyMesh);

    // Rounded aluminum bezel ring on front face
    const bezelGeo = new THREE.TorusGeometry(1.095, 0.078, 28, 72);
    const bezelMesh = new THREE.Mesh(bezelGeo, silverMat);
    bezelMesh.position.z = 0.175;
    watchGroup.add(bezelMesh);

    // Inner matte black screen bezel
    const innerRimGeo = new THREE.CylinderGeometry(1.055, 1.055, 0.03, 72);
    innerRimGeo.rotateX(Math.PI / 2);
    const innerRim = new THREE.Mesh(innerRimGeo, gasketMat);
    innerRim.position.z = 0.175;
    watchGroup.add(innerRim);

    // Sensor dome backplate
    const backGeo = new THREE.CylinderGeometry(0.95, 0.78, 0.08, 48);
    backGeo.rotateX(Math.PI / 2);
    const backMesh = new THREE.Mesh(backGeo, gasketMat);
    backMesh.position.z = -0.21;
    watchGroup.add(backMesh);

    // Live 466x466 circular OLED display texture
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = 466;
    fallbackCanvas.height = 466;
    const fctx = fallbackCanvas.getContext('2d');
    if (fctx) {
      fctx.fillStyle = '#000000';
      fctx.fillRect(0, 0, 466, 466);
    }
    const screenTex = new THREE.CanvasTexture(sourceCanvas || fallbackCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenTex.minFilter = THREE.LinearFilter;
    screenTex.magFilter = THREE.LinearFilter;
    textureRef.current = screenTex;

    const screenGeo = new THREE.CircleGeometry(1.015, 72);
    const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.z = 0.194;
    watchGroup.add(screenMesh);

    // Subtle domed glass cover highlight (toggleable for pixel-accurate mode)
    const glassGeo = new THREE.CircleGeometry(1.045, 72);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: reflectionsEnabled ? 0.09 : 0,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false,
    });
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.position.z = 0.205;
    glassMeshRef.current = glassMesh;
    watchGroup.add(glassMesh);

    // Lugs & light-grey silicone strap segments (top and bottom)
    for (const sign of [1, -1]) {
      for (const side of [-0.52, 0.52]) {
        const lugGeo = new THREE.BoxGeometry(0.18, 0.42, 0.22);
        const lug = new THREE.Mesh(lugGeo, darkSilverMat);
        lug.position.set(side, sign * 1.15, -0.02);
        watchGroup.add(lug);
      }
      // Sculpted slightly curved strap segments
      for (let seg = 0; seg < 4; seg++) {
        const strapGeo = new THREE.BoxGeometry(0.94 - seg * 0.025, 0.42, 0.11);
        const strap = new THREE.Mesh(strapGeo, strapMat);
        const yOff = sign * (1.36 + seg * 0.37);
        const zOff = -0.05 - seg * seg * 0.075;
        strap.position.set(0, yOff, zOff);
        strap.rotation.x = sign * (0.14 + seg * 0.15);
        watchGroup.add(strap);
      }
    }

    // Textured rotating crown at authentic 2 o'clock (~29 degrees)
    const crownAnchor = new THREE.Group();
    const angle = (29 * Math.PI) / 180;
    crownAnchor.position.set(Math.cos(angle) * 1.24, Math.sin(angle) * 1.24, 0.02);
    crownAnchor.rotation.z = angle - Math.PI / 2;
    watchGroup.add(crownAnchor);

    const crownGroup = new THREE.Group();
    crownGroupRef.current = crownGroup;
    crownAnchor.add(crownGroup);

    const stemGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.14, 24);
    crownGroup.add(new THREE.Mesh(stemGeo, darkSilverMat));

    const capGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.19, 32);
    const capMesh = new THREE.Mesh(capGeo, silverMat);
    capMesh.position.y = 0.08;
    crownGroup.add(capMesh);

    // Knurled crown ridges
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x7b8088, metalness: 0.9, roughness: 0.35 });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.16, 0.022), ridgeMat);
      ridge.position.set(Math.cos(a) * 0.192, 0.08, Math.sin(a) * 0.192);
      ridge.rotation.y = -a;
      crownGroup.add(ridge);
    }

    // Orange-red center dot on crown cap
    const dotMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.01, 20),
      new THREE.MeshStandardMaterial({ color: 0xff542e, roughness: 0.4, metalness: 0.1 })
    );
    dotMesh.position.y = 0.178;
    crownGroup.add(dotMesh);

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const dom = renderer.domElement;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      rotRef.current.ry += (e.clientX - lastX) * 0.01;
      rotRef.current.rx = Math.max(-1.2, Math.min(1.2, rotRef.current.rx + (e.clientY - lastY) * 0.01));
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      rotRef.current.zoom = Math.max(3.6, Math.min(8.2, rotRef.current.zoom + e.deltaY * 0.003));
      camera.position.z = rotRef.current.zoom;
    };

    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointercancel', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const currentVer = frameVersionRef ? frameVersionRef.current : -1;
      const liveSource = sourceCanvasRef.current;
      if (liveSource && textureRef.current && currentVer !== lastSyncedVersionRef.current) {
        lastSyncedVersionRef.current = currentVer;
        textureRef.current.image = liveSource;
        textureRef.current.needsUpdate = true;
      }
      watchGroup.rotation.x += (rotRef.current.rx - watchGroup.rotation.x) * 0.18;
      watchGroup.rotation.y += (rotRef.current.ry - watchGroup.rotation.y) * 0.18;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('wheel', onWheel);
      screenTex.dispose();
      renderer.dispose();
    };
  }, [width, height]);

  // Sync live emulator canvas texture on mount or explicit prop changes
  useEffect(() => {
    if (!textureRef.current || !sourceCanvas) return;
    textureRef.current.image = sourceCanvas;
    textureRef.current.needsUpdate = true;
    if (frameVersionRef) {
      lastSyncedVersionRef.current = frameVersionRef.current;
    }
  }, [sourceCanvas, frameVersion, frameVersionRef]);

  // Sync crown spin & press animations
  useEffect(() => {
    if (!crownGroupRef.current) return;
    crownGroupRef.current.rotation.y = crownAngleRad;
    crownGroupRef.current.position.y = crownPressed ? -0.045 : 0;
  }, [crownAngleRad, crownPressed]);

  // Sync glass reflection toggle
  useEffect(() => {
    if (!glassMeshRef.current) return;
    const mat = glassMeshRef.current.material as THREE.MeshPhysicalMaterial;
    mat.opacity = reflectionsEnabled ? 0.09 : 0;
    mat.needsUpdate = true;
  }, [reflectionsEnabled]);

  return (
    <div className="relative flex flex-col items-center justify-center">
      <div
        ref={mountRef}
        className="cursor-grab active:cursor-grabbing select-none rounded-2xl"
        style={{ width, height }}
        title="Drag to orbit 3D CMF Watch 3 Pro · Scroll to zoom"
      />
      <div className="pointer-events-none absolute bottom-1 rounded-full border border-lab-border/70 bg-lab-bg/85 px-2.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-lab-muted backdrop-blur-sm">
        3D Inspection · Drag to Orbit · Scroll to Zoom
      </div>
    </div>
  );
};
