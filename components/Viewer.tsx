'use client';

import { useEffect, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MeshPart } from '@/lib/geometry-types';
import { MARK_COLORS, type PartMarks } from '@/lib/marks';
import FocusMarker, { type Focus } from './FocusMarker';
import { FinishContext, SceneLook, useFinish } from './Showcase';
import { lookOf, type ShowcaseSettings } from '@/lib/showcase';
import { boxOf, CameraRig, DimBox, type FocusBox, type ViewRequest } from './ViewTools';
import type { ViewName } from '@/lib/views';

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
  /** A standard view or 'fit' asked for by the view cube. */
  view?: ViewRequest | null;
  /** The standard view the camera is in now (null when in between). */
  onView?: (v: ViewName | null) => void;
  /** Remember the camera while true; put it back when camRestore changes. */
  camHold?: boolean;
  camRestore?: number;
  /** Showcase mode: dress the preview up for a picture (no grid, marks or outlines unless asked). */
  show?: ShowcaseSettings | null;
  /** Outline the whole model with its lengths. */
  showDims?: boolean;
  /** A part was clicked (not dragged): its index in `parts`. */
  onPartClick?: (index: number) => void;
}

/** Model space is Z-up (like slicers); three.js is Y-up. Rotate the model group. */
export const Z_UP: [number, number, number] = [-Math.PI / 2, 0, 0];

export default function Viewer({ parts, bed, fitKey, overBed, marks, focus, view, onView, showDims, onPartClick, camHold, camRestore, show }: ViewerProps) {
  const box = useMemo(() => boxOf(parts), [parts]);
  const look = useMemo(() => lookOf(show), [show]);
  // Double-click a part: bring it into view from the current direction.
  const [focusBox, setFocusBox] = useState<FocusBox | null>(null);
  return (
    <Canvas
      camera={{ position: [180, 160, 220], fov: 40, near: 1, far: 5000 }}
      dpr={[1, 2]}
      // Keep the last frame readable so the editor can capture a thumbnail.
      gl={{ preserveDrawingBuffer: true }}
    >
      <SceneLook f="yup" show={show} />
      <FinishContext.Provider value={look}>

      <group rotation={Z_UP}>
        {parts.map((p, i) => (
          <PartMesh
            key={`${p.name}-${i}`}
            part={p}
            onClick={onPartClick && (() => onPartClick(i))}
            onDoubleClick={() => {
              const b = boxOf([p]);
              if (b) setFocusBox({ ...b, key: Date.now() });
            }}
          />
        ))}
        {showDims && !show && box && <DimBox box={box} />}
        {!show && marks?.length === parts.length &&
          parts.map((p, i) => (
            <group key={`marks-${p.name}-${i}`}>
              <MarkMesh part={p} tris={marks[i].overhang} color={MARK_COLORS.overhang} />
              <MarkMesh part={p} tris={marks[i].bridge} color={MARK_COLORS.bridge} />
              <MarkMesh part={p} tris={marks[i].thin} color={MARK_COLORS.thin} />
            </group>
          ))}
        {focus && !show && <FocusMarker focus={focus} toWorld={zUpToWorld} />}
      </group>
      </FinishContext.Provider>

      {look.grid && <Bed bed={bed} overBed={overBed} />}
      <OrbitControls makeDefault enableDamping dampingFactor={0.12} />
      <CameraRig f="yup" box={box} home={[0.75, 0.6, 1]} fitKey={fitKey} request={view} focus={focusBox} onView={onView} hold={camHold} restoreKey={camRestore} />
    </Canvas>
  );
}

function PartMesh({ part, onClick, onDoubleClick }: { part: MeshPart; onClick?: () => void; onDoubleClick?: () => void }) {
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

  const finish = useFinish();
  return (
    <mesh
      geometry={geometry}
      onClick={(e) => {
        // A drag that orbits the camera also ends in a click: only a still pointer counts.
        if (!onClick || e.delta > 3) return;
        e.stopPropagation();
        onClick();
      }}
      onDoubleClick={(e) => { e.stopPropagation(); onDoubleClick?.(); }}>
      <meshStandardMaterial color={part.color} roughness={finish.roughness} metalness={finish.metalness} />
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
