'use client';

import { useEffect, useMemo } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MeshPart } from '@/lib/geometry-types';
import { MARK_COLORS, type PartMarks } from '@/lib/marks';
import FocusMarker, { type Focus } from './FocusMarker';

/** Model (Z-up) to world (Y-up): the model group's rotation. */
const zUpToWorld = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.z, -v.y);

interface ViewerProps {
  parts: MeshPart[];
  /** Printer build volume in mm: [x, y, z]. */
  bed: [number, number, number];
  /** Model bounding box size in mm, used to frame the camera. */
  size: [number, number, number] | null;
  /** Change this to re-frame the camera. */
  fitKey: number;
  overBed: boolean;
  /** Problem areas to paint over the model; omit to hide. */
  marks?: PartMarks[] | null;
  /** A print problem to go to and outline. */
  focus?: Focus | null;
}

/** Model space is Z-up (like slicers); three.js is Y-up. Rotate the model group. */
export const Z_UP: [number, number, number] = [-Math.PI / 2, 0, 0];

export default function Viewer({ parts, bed, size, fitKey, overBed, marks, focus }: ViewerProps) {
  return (
    <Canvas
      camera={{ position: [180, 160, 220], fov: 40, near: 1, far: 5000 }}
      dpr={[1, 2]}
      // Keep the last frame readable so the editor can capture a thumbnail.
      gl={{ preserveDrawingBuffer: true }}
    >
      <color attach="background" args={['#1b1d22']} />
      <hemisphereLight args={['#ffffff', '#3a3f48', 1.1]} />
      <directionalLight position={[200, 400, 250]} intensity={1.6} />
      <directionalLight position={[-300, 150, -200]} intensity={0.5} />

      <group rotation={Z_UP}>
        {parts.map((p, i) => (
          <PartMesh key={`${p.name}-${i}`} part={p} />
        ))}
        {marks?.length === parts.length &&
          parts.map((p, i) => (
            <group key={`marks-${p.name}-${i}`}>
              <MarkMesh part={p} tris={marks[i].overhang} color={MARK_COLORS.overhang} />
              <MarkMesh part={p} tris={marks[i].bridge} color={MARK_COLORS.bridge} />
              <MarkMesh part={p} tris={marks[i].thin} color={MARK_COLORS.thin} />
            </group>
          ))}
        {focus && <FocusMarker focus={focus} toWorld={zUpToWorld} />}
      </group>

      <Bed bed={bed} overBed={overBed} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.12} />
      <CameraFit size={size} fitKey={fitKey} />
    </Canvas>
  );
}

function PartMesh({ part }: { part: MeshPart }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
    g.setIndex(new THREE.BufferAttribute(part.indices, 1));
    // Smooth across shallow angles (round corners, twisted walls), crisp at
    // real edges sharper than 30°.
    const creased = toCreasedNormals(g, (30 * Math.PI) / 180);
    g.dispose();
    return creased;
  }, [part]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial color={part.color} roughness={0.55} metalness={0.05} />
    </mesh>
  );
}

/** Selected triangles of a part, drawn just in front of the model surface. */
export function MarkMesh({ part, tris, color }: { part: MeshPart; tris: Uint32Array; color: string }) {
  const geometry = useMemo(() => {
    if (tris.length === 0) return null;
    const { positions: P, indices: I } = part;
    const out = new Float32Array(tris.length * 9);
    tris.forEach((t, k) => {
      for (let v = 0; v < 3; v++) {
        const src = I[t * 3 + v] * 3;
        out.set(P.subarray(src, src + 3), k * 9 + v * 3);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(out, 3));
    return g;
  }, [part, tris]);

  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;

  return (
    <mesh geometry={geometry} renderOrder={1}>
      <meshBasicMaterial color={color} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-4} />
    </mesh>
  );
}

export function Bed({ bed, overBed }: { bed: [number, number, number]; overBed: boolean }) {
  const [x, y] = bed;
  const outline = useMemo(() => {
    const hx = x / 2, hz = y / 2;
    const pts = [
      [-hx, 0, -hz], [hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz],
      [hx, 0, hz], [-hx, 0, hz], [-hx, 0, hz], [-hx, 0, -hz],
    ].flat();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [x, y]);

  useEffect(() => () => outline.dispose(), [outline]);

  return (
    <group>
      <Grid
        args={[x, y]}
        position={[0, -0.01, 0]}
        cellSize={10}
        cellThickness={0.6}
        cellColor="#3a3f48"
        sectionSize={50}
        sectionThickness={1}
        sectionColor="#566070"
        fadeDistance={4000}
      />
      <lineSegments geometry={outline}>
        <lineBasicMaterial color={overBed ? '#ff5d5d' : '#8a94a6'} />
      </lineSegments>
    </group>
  );
}

function CameraFit({ size, fitKey }: { size: ViewerProps['size']; fitKey: number }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update(): void } | null;

  useEffect(() => {
    if (!size) return;
    const [sx, sy, sz] = size;
    const radius = Math.hypot(sx, sy, sz) / 2;
    // Distance at which a sphere of this radius fits the 40° field of view, plus margin.
    const dist = Math.max((radius / Math.sin((20 * Math.PI) / 180)) * 1.25, 80);
    const target = new THREE.Vector3(0, sz / 2, 0);
    const dir = new THREE.Vector3(0.75, 0.6, 1).normalize();
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
    // Only re-frame when asked (fitKey), not on every parameter change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, controls]);

  return null;
}
