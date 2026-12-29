'use client';

import { changeCsv, changeRows } from '@/lib/relief/plan';
import { downloadBlob } from '@/lib/export/stl';
import type { Note } from '@/lib/notes';

/**
 * Where the filament changes (layer number and height), from the build's
 * relief.change remarks. The 3MF already carries one part per colour; this is
 * the fallback for a slicer that does not keep them: type the layer numbers in.
 */
export default function ChangeTable({ notes, fileName }: { notes: Note[]; fileName: string }) {
  const rows = changeRows(notes);
  if (!rows.length) return null;
  const spec = { first: notes.find((n) => n.code === 'relief.change')?.data?.first ?? 0.2, layer: notes.find((n) => n.code === 'relief.change')?.data?.layerH ?? 0.2 };
  return (
    <section className="change-table" aria-label="換色表">
      <div className="change-head">
        <h2>換色表</h2>
        <button type="button" className="secondary" onClick={() => downloadBlob(new Blob(['\ufeff' + changeCsv(rows, spec)], { type: 'text/csv' }), `${fileName}-color-changes.csv`)}>
          下載換色表（CSV）
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">次序</th>
            <th scope="col">高度 Z</th>
            <th scope="col">從第幾層</th>
            <th scope="col">顏色</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.n} data-z={r.z.toFixed(2)} data-layer={r.layer}>
              <td>{r.n}</td>
              <td>{r.z.toFixed(2)} mm</td>
              <td>{r.layer ? `第 ${r.layer} 層` : '不在層的交界'}</td>
              <td>
                <span className="swatch-dot" style={{ background: r.from }} aria-hidden="true" />
                {r.from} → <span className="swatch-dot" style={{ background: r.to }} aria-hidden="true" />
                {r.to}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <small className="help">
        共換色 {rows.length} 次（首層 {spec.first} mm、層高 {spec.layer} mm）。匯出的 3MF 每個顏色是一個部件；切片軟體若沒有保留顏色，照這張表在該層加換料即可。
      </small>
    </section>
  );
}
