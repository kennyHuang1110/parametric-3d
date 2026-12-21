'use client';

import { useEffect, useState } from 'react';
import type { AnalysisResult, MeshPart } from '@/lib/geometry-types';
import { AMS_SLOTS, byFilament } from '@/lib/filament';
import { estimate, MATERIALS, normalizePrint, type PrintSettings } from '@/lib/estimate';
import { colorLabel } from '@/lib/swatches';
import { MARK_COLORS } from '@/lib/marks';
import { areaText as area, issueText, orderIssues, type Issue } from '@/lib/issues';

interface PrintPanelProps {
  parts: MeshPart[];
  /** Analysis of the parts on screen, or null while it runs. */
  analysis: AnalysisResult | null;
  settings: PrintSettings;
  onSettingsChange: (s: PrintSettings) => void;
  overBed: boolean;
  printerName: string;
  showMarks: boolean;
  onShowMarksChange: (v: boolean) => void;
  /** Go to a problem in the preview (and select its part, where that means something). */
  onFocus?: (issue: Issue, index: number) => void;
  /** The problem being looked at in the step-by-step check (index in the listed order), if any. */
  walk?: number | null;
  /** What is actually printed in each colour, when that differs from `parts` (colour by height: the bands). */
  estimateParts?: { name: string; color: string; volume: number; area: number }[] | null;
}

export default function PrintPanel({
  parts,
  analysis,
  settings,
  onSettingsChange,
  overBed,
  printerName,
  showMarks,
  onShowMarksChange,
  onFocus,
  walk = null,
  estimateParts,
}: PrintPanelProps) {
  if (!parts.length) return null;
  const set = (patch: Partial<PrintSettings>) => onSettingsChange(normalizePrint({ ...settings, ...patch }));

  const perPart = parts.map((p) => ({ part: p, ...estimate(p.volume, p.area, settings) }));
  const grams = perPart.reduce((n, p) => n + p.grams, 0);
  const meters = perPart.reduce((n, p) => n + p.meters, 0);
  const material = MATERIALS.find((m) => m.id === settings.material) ?? MATERIALS[0];

  const overhangArea = analysis?.parts.reduce((n, p) => n + p.overhangArea, 0) ?? 0;
  const bridgeArea = analysis?.parts.reduce((n, p) => n + p.bridgeArea, 0) ?? 0;
  const thinArea = analysis?.parts.reduce((n, p) => n + p.thinArea, 0) ?? 0;
  const thinnest = analysis?.parts.reduce<number | null>(
    (m, p) => (p.minThickness === null ? m : m === null ? p.minThickness : Math.min(m, p.minThickness)),
    null,
  );
  // Ignore specks: sharp tips (glyph corners, wedge edges) always measure thin
  // over a mm² or two, and the slicer simply drops them.
  const hasOverhang = overhangArea >= 4;
  const hasBridge = bridgeArea >= 4;
  const hasThin = thinArea >= 4;
  const issues = analysis?.issues ?? [];
  const narrow = issues.filter((i) => i.kind === 'narrow');
  const rings = issues.filter((i) => i.kind === 'ring');
  const overlaps = issues.filter((i) => i.kind === 'overlap');
  // The list: what most needs fixing first.
  const listed = orderIssues(issues);
  const names = parts.map((p) => p.name);
  const filaments = byFilament(estimateParts ?? parts, (v, a) => estimate(v, a, settings));

  return (
    <section className="print" aria-label="列印檢查與估算">
      <h2>列印檢查</h2>
      <ul className="checks">
        <Check ok>封閉實體，可直接切片</Check>
        <Check ok={!overBed}>{overBed ? `超出 ${printerName} 的成型範圍` : `在 ${printerName} 的成型範圍內`}</Check>
        {analysis ? (
          <>
            <Check ok={!hasOverhang} color={MARK_COLORS.overhang}>
              {hasOverhang
                ? `懸空超過 ${settings.overhangDeg}°：${area(overhangArea)}，可能要支撐`
                : `沒有超過 ${settings.overhangDeg}° 的懸空`}
            </Check>
            {hasBridge && (
              <Check ok note color={MARK_COLORS.bridge}>
                水平懸空（架橋）：{area(bridgeArea)}。跨距短的切片軟體會直接拉線，跨距大才要支撐
              </Check>
            )}
            <Check ok={!hasThin} color={MARK_COLORS.thin}>
              {hasThin
                ? `壁厚低於 ${settings.minWall} mm：${area(thinArea)}，最薄 ${thinnest?.toFixed(2)} mm`
                : `壁厚都在 ${settings.minWall} mm 以上`}
            </Check>
            <Check ok={!narrow.length} color={MARK_COLORS.thin}>
              {narrow.length ? `${narrow.length} 處線條細於 ${settings.minWall} mm（細字、窄線條）` : `沒有細於 ${settings.minWall} mm 的線條`}
            </Check>
            {parts.length > 1 && (
              <Check ok={!overlaps.length} color={MARK_COLORS.overhang}>
                {overlaps.length
                  ? `${overlaps.length} 對部件互相重疊：重疊的地方切片軟體不知道用哪個顏色`
                  : '部件互不重疊，可以依部件分色'}
              </Check>
            )}
            {rings.length > 0 && (
              <Check ok={false} color={MARK_COLORS.thin}>
                {rings.length} 個孔離邊緣不到 {settings.minRing} mm，最薄 {Math.min(...rings.map((r) => r.size ?? 0)).toFixed(2)} mm
              </Check>
            )}
          </>
        ) : (
          <li className="check pending">檢查懸空與壁厚中…</li>
        )}
      </ul>
      {listed.length > 0 && onFocus && (
        <button type="button" className="secondary walk-start" onClick={() => onFocus(listed[walk ?? 0], walk ?? 0)} aria-pressed={walk !== null}>
          {walk !== null ? `逐項檢查中（第 ${walk + 1}／${listed.length} 項）` : `逐項檢查（${listed.length} 項）`}
        </button>
      )}
      {listed.length > 0 && (
        <ol className="issue-list" aria-label="問題位置">
          {listed.map((it, k) => (
            <li key={k}>
              <button type="button" className="link" disabled={!onFocus} onClick={() => onFocus?.(it, k)} data-kind={it.kind} aria-current={walk === k ? 'true' : undefined}>
                <span className="issue-part">{parts[it.part]?.name ?? '?'}</span>
                {issueText(it, names)}
              </button>
            </li>
          ))}
        </ol>
      )}
      {(hasOverhang || hasBridge || hasThin) && (
        <label className="field-check marks-toggle">
          <input type="checkbox" checked={showMarks} onChange={(e) => onShowMarksChange(e.target.checked)} />
          在預覽標示問題區域
        </label>
      )}

      <h2>材料估算</h2>
      <p className="estimate-total">
        約 <strong>{grams.toFixed(1)} g</strong> {material.name}・{meters.toFixed(2)} m（1.75 mm 線材）
      </p>
      {filaments.length > 1 && (
        <>
          <h3 className="estimate-h">各色用量（{filaments.length} 色）</h3>
          <ul className="estimate-colors" aria-label="各色用量">
            {filaments.map((f) => (
              <li key={f.color} data-color={f.color}>
                <span className="swatch" style={{ background: f.color }} aria-hidden="true" />
                <span className="part-name" title={f.parts.join('、')}>
                  {colorLabel(f.color)}
                  <small>{f.parts.length > 2 ? `${f.parts.slice(0, 2).join('、')} 等 ${f.parts.length} 個` : f.parts.join('、')}</small>
                </span>
                <span>
                  {f.grams.toFixed(1)} g・{f.meters.toFixed(2)} m
                </span>
              </li>
            ))}
          </ul>
          {filaments.length > AMS_SLOTS && (
            <p className="help estimate-warn" role="note">
              用了 {filaments.length} 個顏色，一組 AMS 只有 {AMS_SLOTS} 槽：要第二組 AMS、手動換料，或把相近的顏色合併。
            </p>
          )}
        </>
      )}
      {parts.length > 1 && !estimateParts && (
        <ul className="estimate-parts" aria-label="各部件用量">
          {perPart.map(({ part, grams }, i) => (
            <li key={`${part.name}-${i}`}>
              <span className="swatch" style={{ background: part.color }} aria-hidden="true" />
              <span className="part-name">{part.name}</span>
              <span>{grams.toFixed(1)} g</span>
            </li>
          ))}
        </ul>
      )}
      <p className="help">外殼（表面積 × 牆數 × 線寬）實心，其餘乘上填充率。實際以切片軟體為準。</p>

      <details className="print-settings">
        <summary>
          列印設定：{material.name}、{settings.walls} 牆、填充 {settings.infill}%
        </summary>
        <label className="setting">
          <span>材料</span>
          <select value={settings.material} onChange={(e) => set({ material: e.target.value })}>
            {MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}（{m.density} g/cm³）
              </option>
            ))}
          </select>
        </label>
        <NumSetting label="牆數" value={settings.walls} onCommit={(walls) => set({ walls })} />
        <NumSetting label="線寬" unit="mm" value={settings.lineWidth} onCommit={(lineWidth) => set({ lineWidth })} />
        <NumSetting label="填充率" unit="%" value={settings.infill} onCommit={(infill) => set({ infill })} />
        <NumSetting label="懸空角度" unit="°" value={settings.overhangDeg} onCommit={(overhangDeg) => set({ overhangDeg })} />
        <NumSetting label="最小壁厚" unit="mm" value={settings.minWall} onCommit={(minWall) => set({ minWall })} />
        <NumSetting label="孔邊最小厚度" unit="mm" value={settings.minRing} onCommit={(minRing) => set({ minRing })} />
      </details>
    </section>
  );
}

function Check({ ok, note, color, children }: { ok: boolean; note?: boolean; color?: string; children: React.ReactNode }) {
  return (
    <li className={`check ${note ? 'note' : ok ? 'ok' : 'warn'}`}>
      <span className="check-icon" aria-hidden="true">
        {note ? 'i' : ok ? '✓' : '!'}
      </span>
      <span>{children}</span>
      {(!ok || note) && color && <span className="swatch" style={{ background: color }} aria-hidden="true" />}
    </li>
  );
}

/** Number box that commits on blur / Enter, so typing "0." isn't clamped mid-way. */
function NumSetting({ label, unit, value, onCommit }: { label: string; unit?: string; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(n)) onCommit(n);
    // If the committed value gets clamped back to the current one, `value`
    // doesn't change, so reset the box here; otherwise the effect updates it.
    setDraft(String(value));
  };
  return (
    <label className="setting">
      <span>{label}</span>
      <span className="num">
        <input
          type="number"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        <span className="unit">{unit}</span>
      </span>
    </label>
  );
}
