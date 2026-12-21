'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { frame, modelDir, nearestView, toWorld, viewDir, VIEW_LABELS, type Frame, type V3, type ViewName } from '@/lib/views';

/** What the camera was last asked to do. `key` changes on every request (so the same view can be asked again). */
export type ViewRequest = { kind: ViewName | 'fit'; key: number };
/** A box (model coordinates) to bring into view, keeping the current direction (double-click to focus). */
export type FocusBox = { min: V3; max: V3; key: number };

export type ModelBox = { min: V3; max: V3 } | null;

/** Model-space box of mesh positions (optionally only some meshes). */
export function boxOf(meshes: { positions: Float32Array }[]): ModelBox {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes)
    for (let i = 0; i < m.positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const v = m.positions[i + k];
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

/** World-space box of a model-space box in a frame. */
function worldBox(b: NonNullable<ModelBox>, f: Frame): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const x of [b.min[0], b.max[0]])
    for (const y of [b.min[1], b.max[1]])
      for (const z of [b.min[2], b.max[2]]) {
        const w = toWorld([x, y, z], f);
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], w[k]);
          max[k] = Math.max(max[k], w[k]);
        }
      }
  return { min, max };
}

/**
 * Moves the camera (never the model): standard views, the default framing
 * (fitKey), and focusing a box. Reports which standard view the camera is in
 * (for the view cube) and mirrors it on the canvas for tests.
 */
export function CameraRig({
  f,
  box,
  home,
  fitKey,
  request,
  focus,
  onView,
  hold,
  restoreKey,
}: {
  f: Frame;
  box: ModelBox;
  /** Direction of the default framing (world). */
  home: V3;
  /** Changes when the default framing is wanted (first build, 重設視角). */
  fitKey: number;
  request?: ViewRequest | null;
  focus?: FocusBox | null;
  onView?: (v: ViewName | null) => void;
  /** While true the camera as it was just before is remembered (a walk through the print problems moves it). */
  hold?: boolean;
  /** Change to put the remembered camera back. */
  restoreKey?: number;
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update(): void } | null;
  const latest = useRef(box);
  latest.current = box;

  const place = (dir: V3, b: ModelBox, keepDistance = false) => {
    const wb = b ? worldBox(b, f) : { min: [-40, 0, -40] as V3, max: [40, 40, 40] as V3 };
    const fr = frame(wb.min, wb.max, dir, camera.aspect || 1);
    let pos = fr.position;
    if (keepDistance && controls) {
      const d = camera.position.distanceTo(controls.target);
      const u = new THREE.Vector3(...dir).normalize();
      pos = [fr.target[0] + u.x * d, fr.target[1] + u.y * d, fr.target[2] + u.z * d];
    }
    camera.position.set(...pos);
    camera.lookAt(...fr.target);
    if (controls) {
      controls.target.set(...fr.target);
      controls.update();
    }
  };
  const currentDir = (): V3 => {
    const t = controls?.target ?? new THREE.Vector3();
    const d = camera.position.clone().sub(t);
    return [d.x, d.y, d.z];
  };

  // Default framing.
  useEffect(() => {
    place(home, latest.current);
    // Only when asked, not on every rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, controls]);
  // A standard view, or "fit everything" keeping the direction.
  useEffect(() => {
    if (!request) return;
    place(request.kind === 'fit' ? currentDir() : viewDir(request.kind, f), latest.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.key]);
  // Double-click focus: that box, from where the camera already looks.
  useEffect(() => {
    if (focus) place(currentDir(), { min: focus.min, max: focus.max });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

  // The camera to go back to: tracked every frame until `hold`, then kept.
  const saved = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const holding = useRef(false);
  holding.current = !!hold;
  useEffect(() => {
    const sv = saved.current;
    if (!restoreKey || !sv) return;
    if (controls) {
      // Drop any orbit / pan momentum left from the walk first, or it would nudge the restored view.
      const c = controls as typeof controls & { enableDamping?: boolean };
      const damping = c.enableDamping;
      c.enableDamping = false;
      c.update();
      camera.position.copy(sv.pos);
      c.target.copy(sv.target);
      c.update();
      c.enableDamping = damping;
    } else {
      camera.position.copy(sv.pos);
      camera.lookAt(sv.target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreKey]);

  // Which view are we in? Checked every frame, reported only on change.
  const last = useRef<string>('');
  useFrame(() => {
    if (!holding.current && controls) {
      if (!saved.current) saved.current = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
      saved.current.pos.copy(camera.position);
      saved.current.target.copy(controls.target);
    }
    // The orbit centre, in model coordinates, for tests and debugging.
    if (controls) {
      const t = controls.target;
      const m = f === 'zup' ? [t.x, t.y, t.z] : [t.x, -t.z, t.y];
      const s = m.map((x) => x.toFixed(1)).join(',');
      if (gl.domElement.dataset.target !== s) gl.domElement.dataset.target = s;
      const c = camera.position.toArray().map((x) => x.toFixed(1)).join(',');
      if (gl.domElement.dataset.cam !== c) gl.domElement.dataset.cam = c;
    }
    const v = nearestView(currentDir(), f);
    const key = v ?? '';
    if (key === last.current) return;
    last.current = key;
    gl.domElement.dataset.view = key;
    onView?.(v);
  });
  return null;
}

/**
 * A box outline with its three lengths, in model coordinates (put it in the
 * same group as the parts). Used for the selection in the studio and the
 * whole model on template pages.
 */
export function DimBox({ box, color = '#ffd43b', labels = true }: { box: NonNullable<ModelBox>; color?: string; labels?: boolean }) {
  const { min, max } = box;
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const [a, b, c] = min, [x, y, z] = max;
    const p = [
      [a, b, c], [x, b, c], [x, y, c], [a, y, c],
      [a, b, z], [x, b, z], [x, y, z], [a, y, z],
    ];
    const e = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(e.flatMap((i) => p[i])), 3));
    return g;
  }, [min, max]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const len = (k: number) => `${(max[k] - min[k]).toFixed(1)} mm`;
  const mid = (k: number) => (min[k] + max[k]) / 2;
  return (
    <group>
      <lineSegments geometry={geometry} renderOrder={5}>
        <lineBasicMaterial color={color} transparent opacity={0.85} depthTest={false} />
      </lineSegments>
      {labels && (
        <>
          <Html position={[mid(0), min[1], min[2]]} center className="dim-label" zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <span data-axis="x">X {len(0)}</span>
          </Html>
          <Html position={[max[0], mid(1), min[2]]} center className="dim-label" zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <span data-axis="y">Y {len(1)}</span>
          </Html>
          <Html position={[max[0], min[1], mid(2)]} center className="dim-label" zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <span data-axis="z">Z {len(2)}</span>
          </Html>
        </>
      )}
    </group>
  );
}

/**
 * The view cube: an isometric cube whose top, front and right faces take the
 * camera to that view, plus 等角 and 重設視角; optionally a 尺寸 switch.
 * Plain HTML/SVG over the preview, so it works with keyboard and touch.
 */
export function ViewCube({
  active,
  onView,
  onHome,
  dims,
  onDims,
  onShow,
}: {
  active: ViewName | null;
  onView: (v: ViewName) => void;
  onHome: () => void;
  dims?: boolean;
  onDims?: (on: boolean) => void;
  /** Enter showcase mode. */
  onShow?: () => void;
}) {
  // Isometric cube, 56 px: top, front (left face as seen) and right faces.
  const faces: { v: ViewName; label: string; pts: string; tx: number; ty: number }[] = [
    { v: 'top', label: '上', pts: '28,4 52,16 28,28 4,16', tx: 28, ty: 19 },
    { v: 'front', label: '前', pts: '4,16 28,28 28,54 4,42', tx: 16, ty: 39 },
    { v: 'right', label: '右', pts: '28,28 52,16 52,42 28,54', tx: 40, ty: 39 },
  ];
  return (
    <div className="view-cube" role="group" aria-label="視角">
      <svg viewBox="0 0 56 58" width="56" height="58" aria-hidden="false">
        {faces.map((fc) => (
          <g
            key={fc.v}
            role="button"
            tabIndex={0}
            aria-label={VIEW_LABELS[fc.v]}
            aria-pressed={active === fc.v}
            className={`cube-face${active === fc.v ? ' on' : ''}`}
            data-view={fc.v}
            onClick={() => onView(fc.v)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onView(fc.v))}
          >
            <polygon points={fc.pts} />
            <text x={fc.tx} y={fc.ty} textAnchor="middle" dominantBaseline="middle">
              {fc.label}
            </text>
          </g>
        ))}
      </svg>
      <div className="view-cube-buttons">
        <button type="button" className={`secondary${active === 'iso' ? ' on' : ''}`} aria-pressed={active === 'iso'} data-view="iso" onClick={() => onView('iso')}>
          等角
        </button>
        <button type="button" className="secondary" onClick={onHome} title="回到預設視角並看到整個模型">
          重設視角
        </button>
        {onDims && (
          <button type="button" className={`secondary${dims ? ' on' : ''}`} aria-pressed={!!dims} onClick={() => onDims(!dims)} title="顯示整個模型的長寬高">
            尺寸
          </button>
        )}
        {onShow && (
          <button type="button" className="secondary view-show" onClick={onShow} title="換背景、燈光、材質外觀，輸出成品圖">
            展示
          </button>
        )}
      </div>
    </div>
  );
}

/** For the model-space direction of a view (exported for tests and callers that need it). */
export { modelDir };
