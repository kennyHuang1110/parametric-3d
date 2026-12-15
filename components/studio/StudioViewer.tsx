'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ScenePart, SceneMesh } from '@/lib/geometry-types';
import { MARK_COLORS, type PartMarks } from '@/lib/marks';
import type { Body, Vec3 } from '@/lib/studio/types';
import type { GizmoMode } from '@/lib/studio/store';
import { Bed } from '../Viewer';

interface Props {
  parts: ScenePart[];
  tools: SceneMesh[];
  local: SceneMesh[];
  bodies: Body[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Gizmo released: the selected body's new placement. */
  onPlace: (id: string, place: { pos: Vec3; rot: Vec3; scale: Vec3 }) => void;
  mode: GizmoMode;
  snap: boolean;
  bed: [number, number, number];
  overBed: boolean;
  fitKey: number;
  marks: PartMarks[] | null;
  /** Waiting for a click on a face to sketch on. */
  picking: boolean;
  onPickFace: (point: Vec3, normal: Vec3) => void;
  onPickCancel: () => void;
}

const DEG = Math.PI / 180;

/**
 * World is Z-up here (camera.up = Z), so model coordinates are used as is and
 * the gizmo's blue axis really is "up", like in a slicer or CAD program.
 */
export default function StudioViewer(props: Props) {
  // The gizmo isn't an r3f event target, so a click on it also counts as a
  // click on empty space. Ignore those (while held, and just after release).
  const gizmo = useRef(0);
  return (
    <Canvas
      camera={{ position: [160, -220, 170], up: [0, 0, 1], fov: 40, near: 1, far: 5000 }}
      dpr={[1, 2]}
      gl={{ preserveDrawingBuffer: true }}
      onPointerMissed={() => {
        if (props.picking) return props.onPickCancel();
        if (gizmo.current === Infinity || Date.now() - gizmo.current < 300) return;
        props.onSelect(null);
      }}
    >
      <Scene {...props} gizmo={gizmo} />
    </Canvas>
  );
}

function Scene({ parts, tools, local, bodies, selected, onSelect, onPlace, mode, snap, bed, overBed, fitKey, marks, gizmo, picking, onPickFace }: Props & { gizmo: React.RefObject<number> }) {
  const body = bodies.find((b) => b.id === selected) ?? null;
  const proxy = useRef<THREE.Group>(null);
  const shape = local.find((l) => l.bodyId === selected) ?? null;

  const shown = !!shape && !picking;
  // Keep the proxy where the body is (after undo, numeric edits, …), and put
  // it there when it mounts (its shape arrives after the body, picking ends).
  useLayoutEffect(() => {
    const g = proxy.current;
    if (!g || !body) return;
    g.position.set(...body.pos);
    g.rotation.order = 'ZYX'; // Manifold rotates about X, then Y, then Z
    g.rotation.set(body.rot[0] * DEG, body.rot[1] * DEG, body.rot[2] * DEG);
    g.scale.set(...body.scale);
  }, [body, shown]);

  const click = (id: string) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (picking) {
      const n = e.face?.normal;
      if (n) onPickFace([e.point.x, e.point.y, e.point.z], [n.x, n.y, n.z]);
      return;
    }
    onSelect(id);
  };
  const ghostClick = (id: string) => (e: ThreeEvent<MouseEvent>) => {
    if (picking) return; // let the click reach the face behind the ghost
    e.stopPropagation();
    onSelect(id);
  };

  const release = () => {
    const g = proxy.current;
    if (!g || !body) return;
    const r = (x: number, k = 1000) => Math.round(x * k) / k;
    onPlace(body.id, {
      pos: [r(g.position.x), r(g.position.y), r(g.position.z)],
      rot: [r(g.rotation.x / DEG, 100), r(g.rotation.y / DEG, 100), r(g.rotation.z / DEG, 100)],
      scale: [r(g.scale.x, 10000), r(g.scale.y, 10000), r(g.scale.z, 10000)],
    });
  };

  return (
    <>
      <color attach="background" args={['#1b1d22']} />
      <hemisphereLight args={['#ffffff', '#3a3f48', 1.1]} position={[0, 0, 1]} />
      <directionalLight position={[200, -250, 400]} intensity={1.6} />
      <directionalLight position={[-300, 200, 150]} intensity={0.5} />

      {parts.map((p, i) => (
        <PartMesh key={`${p.bodyId}-${i}`} part={p} selected={p.bodyId === selected} onClick={click(p.bodyId)} />
      ))}
      {marks?.length === parts.length &&
        parts.map((p, i) => (
          <group key={`marks-${i}`}>
            <Marks part={p} tris={marks[i].overhang} color={MARK_COLORS.overhang} />
            <Marks part={p} tris={marks[i].bridge} color={MARK_COLORS.bridge} />
            <Marks part={p} tris={marks[i].thin} color={MARK_COLORS.thin} />
          </group>
        ))}
      {tools.map((t, i) => (
        <Ghost key={`${t.bodyId}-${i}`} mesh={t} selected={t.bodyId === selected} onClick={ghostClick(t.bodyId)} />
      ))}

      {body && shape && !picking && (
        <>
          <group ref={proxy}>
            <ProxyMesh mesh={shape} />
          </group>
          <TransformControls
            object={proxy as React.RefObject<THREE.Object3D>}
            mode={mode}
            translationSnap={snap ? 1 : null}
            rotationSnap={snap ? 15 * DEG : null}
            scaleSnap={snap ? 0.05 : null}
            size={0.8}
            onMouseDown={() => {
              gizmo.current = Infinity;
            }}
            onMouseUp={() => {
              gizmo.current = Date.now();
              release();
            }}
          />
        </>
      )}

      {/* Bed is drawn in three's XZ plane; turn it into XY. */}
      <group rotation={[Math.PI / 2, 0, 0]}>
        <Bed bed={bed} overBed={overBed} />
      </group>
      <OrbitControls makeDefault enableDamping dampingFactor={0.12} />
      <Fit parts={parts} fitKey={fitKey} />
    </>
  );
}

function useGeometry(m: { positions: Float32Array; indices: Uint32Array }, creased = true) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    if (!creased) {
      g.computeVertexNormals();
      return g;
    }
    const c = toCreasedNormals(g, 30 * DEG);
    g.dispose();
    return c;
  }, [m, creased]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

function PartMesh({ part, selected, onClick }: { part: ScenePart; selected: boolean; onClick: (e: ThreeEvent<MouseEvent>) => void }) {
  const geometry = useGeometry(part);
  return (
    <mesh geometry={geometry} onClick={onClick}>
      <meshStandardMaterial color={part.color} roughness={0.55} metalness={0.05} emissive={selected ? '#3d5a8a' : '#000000'} />
    </mesh>
  );
}

/** Cut / intersect bodies: see-through, red for cut and blue for intersect. */
function Ghost({ mesh, selected, onClick }: { mesh: SceneMesh; selected: boolean; onClick: (e: ThreeEvent<MouseEvent>) => void }) {
  const geometry = useGeometry(mesh, false);
  return (
    <mesh geometry={geometry} onClick={onClick} renderOrder={2}>
      <meshBasicMaterial
        color={mesh.op === 'cut' ? '#ff6b6b' : '#6ea8fe'}
        transparent
        opacity={selected ? 0.35 : 0.14}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/** The selected body's own shape, moved by the gizmo; drawn as a light outline. */
function ProxyMesh({ mesh }: { mesh: SceneMesh }) {
  const geometry = useGeometry(mesh, false);
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry, 25), [geometry]);
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <>
      <mesh geometry={geometry} renderOrder={3}>
        <meshBasicMaterial color="#9cc2ff" transparent opacity={0.12} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges} renderOrder={4}>
        <lineBasicMaterial color="#9cc2ff" transparent opacity={0.8} />
      </lineSegments>
    </>
  );
}

function Marks({ part, tris, color }: { part: ScenePart; tris: Uint32Array; color: string }) {
  const geometry = useMemo(() => {
    if (!tris.length) return null;
    const { positions: P, indices: I } = part;
    const out = new Float32Array(tris.length * 9);
    tris.forEach((t, k) => {
      for (let v = 0; v < 3; v++) out.set(P.subarray(I[t * 3 + v] * 3, I[t * 3 + v] * 3 + 3), k * 9 + v * 3);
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

function Fit({ parts, fitKey }: { parts: ScenePart[]; fitKey: number }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update(): void } | null;
  const latest = useRef(parts);
  latest.current = parts;
  useEffect(() => {
    const box = new THREE.Box3();
    for (const p of latest.current) {
      for (let i = 0; i < p.positions.length; i += 3) box.expandByPoint(new THREE.Vector3(p.positions[i], p.positions[i + 1], p.positions[i + 2]));
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-40, -40, 0), new THREE.Vector3(40, 40, 40));
    const target = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    // Fit the narrower of the two fields of view (the view is narrow while sketching).
    const aspect = (camera as THREE.PerspectiveCamera).aspect || 1;
    const half = Math.min(20 * DEG, Math.atan(Math.tan(20 * DEG) * aspect));
    const dist = Math.max((radius / Math.sin(half)) * 1.25, 80);
    camera.position.copy(target).addScaledVector(new THREE.Vector3(0.55, -0.75, 0.6).normalize(), dist);
    camera.lookAt(target);
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
    // Only when asked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, controls]);
  return null;
}
