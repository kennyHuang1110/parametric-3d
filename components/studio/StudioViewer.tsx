'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls, TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ScenePart, SceneMesh } from '@/lib/geometry-types';
import { MARK_COLORS, type PartMarks } from '@/lib/marks';
import type { Body, Vec3 } from '@/lib/studio/types';
import type { GizmoMode } from '@/lib/studio/store';
import { measureText, type Section } from '@/lib/studio/section';
import { Bed } from '../Viewer';
import FocusMarker, { type Focus } from '../FocusMarker';
import { FinishContext, SceneLook, useFinish } from '../Showcase';
import { lookOf, type ShowcaseSettings } from '@/lib/showcase';
import { boxOf, CameraRig, DimBox, type FocusBox, type ViewRequest } from '../ViewTools';
import type { ViewName } from '@/lib/views';
import type { Band } from '@/lib/studio/colors';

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
  /** Cut the view open along a plane. */
  section: Section;
  /** Clicks on the model add measuring points instead of selecting. */
  measuring: boolean;
  measurePts: Vec3[];
  onMeasurePt: (p: Vec3) => void;
  /** A print problem to go to and outline. */
  focus?: Focus | null;
  /** Colour by height: bands to paint the model with. */
  bands?: Band[] | null;
  /** Layer number where each band starts (same order), for the change lines' labels. */
  bandLayers?: number[];
  /** A standard view or 'fit' asked for by the view cube. */
  view?: ViewRequest | null;
  /** The standard view the camera is in now (null when in between). */
  onView?: (v: ViewName | null) => void;
  /** Remember the camera while true; put it back when camRestore changes. */
  camHold?: boolean;
  camRestore?: number;
  /** Showcase mode: the look for a picture. The caller also passes no selection, marks or focus. */
  show?: ShowcaseSettings | null;
}


/** The clipping plane: three keeps points where normal · p + constant ≥ 0. */
export function sectionPlane(sec: Section): THREE.Plane | null {
  if (!sec.on) return null;
  // Keep the half away from the default camera (at +X, −Y, +Z), so the cut face looks at it:
  // x ≤ pos, y ≥ pos, z ≤ pos; flip keeps the other half.
  const k = (sec.axis === 'y' ? 1 : -1) * (sec.flip ? -1 : 1);
  const n = new THREE.Vector3(sec.axis === 'x' ? k : 0, sec.axis === 'y' ? k : 0, sec.axis === 'z' ? k : 0);
  return new THREE.Plane(n, -k * sec.pos);
}

/** Colour of the faces where the section cuts through material. */
const CAP = '#e8505b';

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
      gl={{ preserveDrawingBuffer: true, localClippingEnabled: true } as never}
      onCreated={({ gl }) => {
        gl.localClippingEnabled = true;
      }}
      onPointerMissed={() => {
        if (props.picking) return props.onPickCancel();
        if (props.measuring) return;
        if (gizmo.current === Infinity || Date.now() - gizmo.current < 300) return;
        props.onSelect(null);
      }}
    >
      <FinishContext.Provider value={lookOf(props.show)}>
        <Scene {...props} gizmo={gizmo} />
      </FinishContext.Provider>
    </Canvas>
  );
}

function Scene({ parts, tools, local, bodies, selected, onSelect, onPlace, mode, snap, bed, overBed, fitKey, marks, gizmo, picking, onPickFace, section, measuring, measurePts, onMeasurePt, focus, bands, bandLayers, view, onView, camHold, camRestore, show }: Props & { gizmo: React.RefObject<number> }) {
  const look = useMemo(() => lookOf(show), [show]);
  // Double-click a body: bring it into view from the current direction. The selection gets an outline with its lengths.
  const [focusBox, setFocusBox] = useState<FocusBox | null>(null);
  const bodyBox = (id: string) => boxOf(parts.some((p) => p.bodyId === id) ? parts.filter((p) => p.bodyId === id) : tools.filter((t) => t.bodyId === id));
  const focusOn = (id: string) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const b = bodyBox(id);
    if (b) setFocusBox({ ...b, key: Date.now() });
  };
  const selBox = useMemo(() => (selected ? bodyBox(selected) : null), [selected, parts, tools]); // eslint-disable-line react-hooks/exhaustive-deps
  const body = bodies.find((b) => b.id === selected) ?? null;
  const plane = useMemo(() => sectionPlane(section), [section]);
  const clip = useMemo(() => (plane ? [plane] : []), [plane]);
  const size = useThree((st) => st.size);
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

  /**
   * Where a click lands on what's visible: hits in the cut-away half don't
   * count; a back face seen through the cut means the click is on the cut
   * face itself (where the ray meets the plane). Near a corner of the hit
   * triangle (12 px), the corner.
   */
  const visibleHit = (e: ThreeEvent<MouseEvent>): { point: THREE.Vector3; normal: THREE.Vector3 | null } | null => {
    for (const h of e.intersections) {
      if (plane && plane.distanceToPoint(h.point) < -1e-6) continue;
      const kind = h.object.userData.kind;
      if (!(h.object as THREE.Mesh).isMesh || !h.face || (kind !== 'part' && kind !== 'cap')) continue;
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      // The cap mesh only reports back faces (it draws BackSide): those are what shows on the cut.
      if (plane && (kind === 'cap' || n.dot(e.ray.direction) > 0)) {
        const p = e.ray.intersectPlane(plane, new THREE.Vector3());
        return p ? { point: p, normal: plane.normal.clone() } : null;
      }
      const geo = (h.object as THREE.Mesh).geometry;
      const pos = geo.getAttribute('position');
      let best = h.point.clone(), bd = 12;
      for (const vi of [h.face.a, h.face.b, h.face.c]) {
        const v = new THREE.Vector3().fromBufferAttribute(pos, vi).applyMatrix4(h.object.matrixWorld);
        const a = v.clone().project(e.camera), b = h.point.clone().project(e.camera);
        const d = Math.hypot(((a.x - b.x) * size.width) / 2, ((a.y - b.y) * size.height) / 2);
        if (d < bd && (!plane || plane.distanceToPoint(v) >= -1e-6)) (bd = d), (best = v);
      }
      return { point: best, normal: n };
    }
    return null;
  };

  const click = (id: string) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (measuring) {
      const h = visibleHit(e);
      if (h) onMeasurePt([h.point.x, h.point.y, h.point.z]);
      return;
    }
    if (plane && !visibleHit(e)) return; // only the cut-away half was hit
    if (picking) {
      const n = e.face?.normal;
      if (n) onPickFace([e.point.x, e.point.y, e.point.z], [n.x, n.y, n.z]);
      return;
    }
    onSelect(id);
  };
  const ghostClick = (id: string) => (e: ThreeEvent<MouseEvent>) => {
    if (picking || measuring) return; // let the click reach the face behind the ghost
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
      <SceneLook f="zup" show={show} />

      {parts.map((p, i) => (
        <PartMesh key={`${p.bodyId}-${i}`} part={p} selected={p.bodyId === selected} onClick={click(p.bodyId)} onDoubleClick={focusOn(p.bodyId)} clip={clip} bands={bands ?? null} />
      ))}
      {marks?.length === parts.length &&
        parts.map((p, i) => (
          <group key={`marks-${i}`}>
            <Marks part={p} tris={marks[i].overhang} color={MARK_COLORS.overhang} clip={clip} />
            <Marks part={p} tris={marks[i].bridge} color={MARK_COLORS.bridge} clip={clip} />
            <Marks part={p} tris={marks[i].thin} color={MARK_COLORS.thin} clip={clip} />
          </group>
        ))}
      {!show && tools.map((t, i) => (
        <Ghost key={`${t.bodyId}-${i}`} mesh={t} selected={t.bodyId === selected} onClick={ghostClick(t.bodyId)} onDoubleClick={focusOn(t.bodyId)} clip={clip} />
      ))}
      {selBox && !measuring && !picking && <DimBox box={selBox} />}

      {plane && !show && <SectionFrame parts={parts} section={section} />}
      {measurePts.length > 0 && <Measure pts={measurePts} />}
      {focus && <FocusMarker focus={focus} />}
      {bands && !show && <ChangeLines parts={parts} bands={bands} layers={bandLayers ?? []} />}

      {body && shape && !picking && !measuring && (
        <>
          <group ref={proxy}>
            <ProxyMesh mesh={shape} clip={clip} />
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
      {look.grid && (
        <group rotation={[Math.PI / 2, 0, 0]}>
          <Bed bed={bed} overBed={overBed} />
        </group>
      )}
      <OrbitControls makeDefault enableDamping dampingFactor={0.12} />
      <CameraRig f="zup" box={boxOf(parts)} home={[0.55, -0.75, 0.6]} fitKey={fitKey} request={view} focus={focusBox} onView={onView} hold={camHold} restoreKey={camRestore} />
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

function PartMesh({ part, selected, onClick, onDoubleClick, clip, bands }: { part: ScenePart; selected: boolean; onClick: (e: ThreeEvent<MouseEvent>) => void; onDoubleClick?: (e: ThreeEvent<MouseEvent>) => void; clip: THREE.Plane[]; bands: Band[] | null }) {
  const geometry = useGeometry(part);
  // Colour by height: the part drawn once per band, clipped to it.
  const layers = useMemo(
    () =>
      (bands ?? [{ z0: -Infinity, z1: Infinity, color: part.color }]).map((b) => ({
        color: b.color,
        planes: [
          ...clip,
          // A face lying exactly on a change height is the top of the lower band's last layer.
          ...(Number.isFinite(b.z0) ? [new THREE.Plane(new THREE.Vector3(0, 0, 1), -(b.z0 + 0.002))] : []),
          ...(Number.isFinite(b.z1) ? [new THREE.Plane(new THREE.Vector3(0, 0, -1), b.z1 + 0.002)] : []),
        ],
      })),
    [bands, clip, part.color],
  );
  const finish = useFinish();
  return (
    <>
      {layers.map((l, i) => (
        <mesh key={i} geometry={geometry} onClick={onClick} onDoubleClick={onDoubleClick} userData={{ kind: 'part' }}>
          <meshStandardMaterial color={l.color} roughness={finish.roughness} metalness={finish.metalness} emissive={selected ? '#3d5a8a' : '#000000'} clippingPlanes={l.planes} />
        </mesh>
      ))}
      {/* Cut open, the inside faces show through the cut: drawn flat in the cap colour they read as the cut face. */}
      {clip.length > 0 && (
        <mesh geometry={geometry} onClick={onClick} userData={{ kind: 'cap' }}>
          <meshBasicMaterial color={CAP} side={THREE.BackSide} clippingPlanes={clip} />
        </mesh>
      )}
    </>
  );
}

/** The section plane's outline over the model's extent, so it's clear where the cut is. */
function SectionFrame({ parts, section }: { parts: ScenePart[]; section: Section }) {
  const geometry = useMemo(() => {
    const box = new THREE.Box3();
    for (const p of parts) for (let i = 0; i < p.positions.length; i += 3) box.expandByPoint(new THREE.Vector3(p.positions[i], p.positions[i + 1], p.positions[i + 2]));
    if (box.isEmpty()) return null;
    box.expandByScalar(2);
    const ax = { x: 0, y: 1, z: 2 }[section.axis];
    const [u, v] = [0, 1, 2].filter((k) => k !== ax);
    const lo = box.min.toArray(), hi = box.max.toArray();
    const corner = (a: number, b: number) => {
      const c = [0, 0, 0];
      c[ax] = section.pos;
      c[u] = a ? hi[u] : lo[u];
      c[v] = b ? hi[v] : lo[v];
      return c;
    };
    const pts = [corner(0, 0), corner(1, 0), corner(1, 0), corner(1, 1), corner(1, 1), corner(0, 1), corner(0, 1), corner(0, 0)].flat();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [parts, section]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return (
    <lineSegments geometry={geometry} renderOrder={5}>
      <lineBasicMaterial color={CAP} transparent opacity={0.7} />
    </lineSegments>
  );
}

/** A ring around the model at each colour change, labelled with its layer. */
function ChangeLines({ parts, bands, layers }: { parts: ScenePart[]; bands: Band[]; layers: number[] }) {
  const box = useMemo(() => {
    const b = new THREE.Box3();
    for (const p of parts) for (let i = 0; i < p.positions.length; i += 3) b.expandByPoint(new THREE.Vector3(p.positions[i], p.positions[i + 1], p.positions[i + 2]));
    return b.isEmpty() ? null : b.expandByScalar(1.5);
  }, [parts]);
  const geometry = useMemo(() => {
    if (!box) return null;
    const pts: number[] = [];
    for (const b of bands.slice(1)) {
      const z = b.z0;
      if (z > box.max.z) continue;
      const c = [[box.min.x, box.min.y], [box.max.x, box.min.y], [box.max.x, box.max.y], [box.min.x, box.max.y]];
      for (let k = 0; k < 4; k++) pts.push(c[k][0], c[k][1], z, c[(k + 1) % 4][0], c[(k + 1) % 4][1], z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [box, bands]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry || !box) return null;
  return (
    <>
      <lineSegments geometry={geometry} renderOrder={6}>
        <lineBasicMaterial color="#ffd43b" transparent opacity={0.8} depthTest={false} />
      </lineSegments>
      {bands.slice(1).map((b, i) =>
        b.z0 <= box.max.z ? (
          <Html key={i} position={[box.max.x, box.min.y, b.z0]} className="change-label" zIndexRange={[20, 10]}>
            第 {layers[i + 1]} 層換色・Z {b.z0.toFixed(2)}
          </Html>
        ) : null,
      )}
    </>
  );
}

/** Measuring points, the line between them and its length. */
function Measure({ pts }: { pts: Vec3[] }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    return g;
  }, [pts]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const [a, b] = pts;
  const mid: Vec3 | null = b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : null;
  return (
    <>
      <points geometry={geometry} renderOrder={10}>
        <pointsMaterial color="#ffd43b" size={9} sizeAttenuation={false} depthTest={false} />
      </points>
      {b && (
        <line>
          <primitive object={geometry} attach="geometry" />
          <lineBasicMaterial color="#ffd43b" depthTest={false} />
        </line>
      )}
      {mid && (
        <Html position={mid} center className="measure-label" zIndexRange={[20, 10]}>
          {measureText(a, b!)}
        </Html>
      )}
    </>
  );
}



/** Cut / intersect bodies: see-through, red for cut and blue for intersect. */
function Ghost({ mesh, selected, onClick, onDoubleClick, clip }: { mesh: SceneMesh; selected: boolean; onClick: (e: ThreeEvent<MouseEvent>) => void; onDoubleClick?: (e: ThreeEvent<MouseEvent>) => void; clip: THREE.Plane[] }) {
  const geometry = useGeometry(mesh, false);
  return (
    <mesh geometry={geometry} onClick={onClick} onDoubleClick={onDoubleClick} renderOrder={2}>
      <meshBasicMaterial
        color={mesh.op === 'cut' ? '#ff6b6b' : '#6ea8fe'}
        transparent
        opacity={selected ? 0.35 : 0.14}
        depthWrite={false}
        side={THREE.DoubleSide}
        clippingPlanes={clip}
      />
    </mesh>
  );
}

/** The selected body's own shape, moved by the gizmo; drawn as a light outline. */
function ProxyMesh({ mesh, clip }: { mesh: SceneMesh; clip: THREE.Plane[] }) {
  const geometry = useGeometry(mesh, false);
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry, 25), [geometry]);
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <>
      <mesh geometry={geometry} renderOrder={3}>
        <meshBasicMaterial color="#9cc2ff" transparent opacity={0.12} depthWrite={false} clippingPlanes={clip} />
      </mesh>
      <lineSegments geometry={edges} renderOrder={4}>
        <lineBasicMaterial color="#9cc2ff" transparent opacity={0.8} clippingPlanes={clip} />
      </lineSegments>
    </>
  );
}

function Marks({ part, tris, color, clip }: { part: ScenePart; tris: Uint32Array; color: string; clip: THREE.Plane[] }) {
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
      <meshBasicMaterial color={color} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-4} clippingPlanes={clip} />
    </mesh>
  );
}

