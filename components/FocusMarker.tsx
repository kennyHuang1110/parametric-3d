'use client';

import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Issue } from '@/lib/issues';

export type Focus = Pick<Issue, 'center' | 'min' | 'max'> & { key: number };

/**
 * A print problem picked from the list: a box drawn over the model (seen
 * through it) and the camera moved in on it. Coordinates are the model's;
 * `toWorld` maps them when the model sits in a rotated group.
 */
export default function FocusMarker({ focus, toWorld = (v) => v }: { focus: Focus; toWorld?: (v: THREE.Vector3) => THREE.Vector3 }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update(): void } | null;
  const geometry = useMemo(() => {
    const pad = 1;
    const size = [0, 1, 2].map((k) => Math.max(0.5, focus.max[k] - focus.min[k]) + 2 * pad);
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0], size[1], size[2]));
    return g;
  }, [focus]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useEffect(() => {
    const target = toWorld(new THREE.Vector3(...focus.center));
    const extent = Math.max(...[0, 1, 2].map((k) => focus.max[k] - focus.min[k]));
    const dist = Math.max(35, extent * 2.5);
    const dir = camera.position.clone().sub(controls?.target ?? new THREE.Vector3()).normalize();
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
    // Only when a new item is picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus.key]);

  return (
    <lineSegments geometry={geometry} position={focus.center} renderOrder={20}>
      <lineBasicMaterial color="#ffd43b" depthTest={false} transparent opacity={0.95} />
    </lineSegments>
  );
}
