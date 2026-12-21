'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Project } from '@/lib/studio/types';
import { diffProjects, diffStats, listVersions, MAX_VERSIONS, removeVersion, saveVersion, type Version, type VersionStats } from '@/lib/studio/versions';
import { saveDesign } from '@/lib/studio/designs';

const NOW = '__now__';

/**
 * Design versions: keep the design as it is now under a name, compare any two
 * (or one with the design on screen), and get an old one back: open it
 * (one undo step) or save it as a design of its own.
 */
export default function VersionsDialog({
  project,
  stats,
  busy,
  onOpen,
  onClose,
}: {
  project: Project;
  /** Figures of the design on screen, or null while it is rebuilding. */
  stats: VersionStats | null;
  busy: boolean;
  onOpen: (v: Version) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<Version[]>([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [a, setA] = useState<string>('');
  const [b, setB] = useState<string>(NOW);
  useEffect(() => {
    const l = listVersions();
    setList(l);
    setA(l[0]?.id ?? '');
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pick = (id: string): { name: string; project: Project; stats?: VersionStats } | null => {
    if (id === NOW) return { name: '目前的設計', project, stats: stats ?? undefined };
    const v = list.find((x) => x.id === id);
    return v ? { name: v.name, project: v.project, stats: v.stats } : null;
  };
  const from = pick(a), to = pick(b);
  const rows = useMemo(() => (from && to ? diffProjects(from.project, to.project) : []), [from, to]);
  const figures = from && to ? diffStats(from.stats, to.stats) : [];
  const when = (iso: string) => (iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false }) : '');
  const options = [{ id: NOW, label: '目前的設計' }, ...list.map((v) => ({ id: v.id, label: v.name }))];

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal versions" role="dialog" aria-modal="true" aria-labelledby="versions-title">
        <header className="modal-head">
          <h2 id="versions-title">版本</h2>
          <button type="button" className="link" onClick={onClose} aria-label="關閉">
            ✕
          </button>
        </header>
        <p className="help">把現在的設計記成一個版本，之後可以比較兩版差在哪、開回舊版或另存。版本只存在這個瀏覽器（最多 {MAX_VERSIONS} 個）。</p>

        <form
          className="modal-row"
          onSubmit={(e) => {
            e.preventDefault();
            const r = saveVersion(name, project, stats ?? undefined);
            if (!r.ok) return setMsg(r.error);
            const l = listVersions();
            setList(l);
            setMsg(`已記下版本「${name.trim()}」${r.dropped ? `（空間不夠，丟掉了最舊的 ${r.dropped} 個）` : ''}`);
            setName('');
            if (!a) setA(r.id);
          }}
        >
          <input aria-label="版本名稱" value={name} maxLength={60} placeholder="版本名稱，例如：加吊孔前" onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="secondary" disabled={!name.trim() || !project.bodies.length || busy} title={busy ? '等模型算完再記' : undefined}>
            記下目前的版本
          </button>
        </form>
        {msg && (
          <p className="versions-msg" role="status">
            {msg}
          </p>
        )}

        {list.length > 0 ? (
          <ul className="versions-list" aria-label="版本清單">
            {list.map((v) => (
              <li key={v.id} data-version={v.name}>
                <div className="versions-main">
                  <strong>{v.name}</strong>
                  <small>
                    {when(v.at)}
                    {v.stats ? `・${v.stats.size.map((n) => n.toFixed(1)).join(' × ')} mm・${(v.stats.volume / 1000).toFixed(1)} cm³${v.stats.grams !== null ? `・${v.stats.grams.toFixed(1)} g` : ''}` : ''}
                    ・{v.project.bodies.length} 個物件
                  </small>
                </div>
                <div className="versions-actions">
                  <button type="button" className="link" onClick={() => { setA(v.id); setB(NOW); }}>
                    和目前比較
                  </button>
                  <button type="button" className="link" onClick={() => onOpen(v)} title="換成這一版（可以按復原回來）">
                    開啟這一版
                  </button>
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      const r = saveDesign(v.name, v.project);
                      setMsg(r.ok ? `已把「${v.name}」另存為我的設計（在模板庫可以開）` : r.error);
                    }}
                  >
                    另存為我的設計
                  </button>
                  <button
                    type="button"
                    className="link danger"
                    aria-label={`刪除版本 ${v.name}`}
                    onClick={() => {
                      if (!confirm(`刪除版本「${v.name}」？`)) return;
                      const l = removeVersion(v.id);
                      setList(l);
                      if (a === v.id) setA(l[0]?.id ?? '');
                      if (b === v.id) setB(NOW);
                    }}
                  >
                    刪除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pane-empty">還沒有版本。改大的東西之前先記一個，之後就能比較和回頭。</p>
        )}

        {list.length > 0 && (
          <section className="versions-compare" aria-label="比較">
            <h3>比較</h3>
            <div className="modal-row">
              <select aria-label="比較的舊版" value={a} onChange={(e) => setA(e.target.value)}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              <span aria-hidden="true">→</span>
              <select aria-label="比較的新版" value={b} onChange={(e) => setB(e.target.value)}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            {from && to && a === b ? (
              <p className="help">選兩個不同的版本來比較。</p>
            ) : from && to ? (
              <>
                {figures.length > 0 ? (
                  <table className="versions-table versions-figures" aria-label="尺寸與用料">
                    <thead>
                      <tr>
                        <th></th>
                        <th>{from.name}</th>
                        <th>{to.name}</th>
                        <th>差異</th>
                      </tr>
                    </thead>
                    <tbody>
                      {figures.map((f) => (
                        <tr key={f.label} className={f.delta ? 'changed' : ''}>
                          <th scope="row">{f.label}</th>
                          <td>{f.before}</td>
                          <td>{f.after}</td>
                          <td>{f.delta || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="help">{b === NOW || a === NOW ? '目前的設計還在計算，尺寸和用料等一下才有。' : '其中一版沒有記到尺寸和用料。'}</p>
                )}
                {rows.length > 0 ? (
                  <table className="versions-table versions-diff" aria-label="改了什麼">
                    <thead>
                      <tr>
                        <th>項目</th>
                        <th>{from.name}</th>
                        <th>{to.name}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i} data-kind={r.kind}>
                          <th scope="row">
                            <small>{r.group}</small> {r.label}
                          </th>
                          <td>{r.kind === 'added' ? '（沒有）' : r.before}</td>
                          <td>{r.kind === 'removed' ? '（拿掉了）' : r.after}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="versions-same" role="status">
                    這兩版的設計內容完全一樣。
                  </p>
                )}
              </>
            ) : null}
          </section>
        )}
      </div>
    </div>
  );
}
