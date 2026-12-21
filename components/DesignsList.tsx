'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { listDesigns, removeDesign, type SavedDesign } from '@/lib/studio/designs';
import { searchCards } from '@/lib/catalog';

/** "My designs": free-form projects saved as templates in this browser, on the library page. */
export default function DesignsList({ query = '' }: { query?: string }) {
  const [list, setList] = useState<SavedDesign[] | null>(null);
  useEffect(() => setList(listDesigns()), []);
  if (!list?.length) return null;
  const shown = searchCards(
    list.map((d) => ({ name: d.name, fields: d.project.params?.map((x) => x.label) ?? [] })),
    query,
  ).map((i) => list[i]);
  if (query.trim() && !shown.length) return null;
  return (
    <section className="designs">
      <h2>我的設計</h2>
      <p className="muted">在自由設計裡「存為我的設計」的作品，只存在這個瀏覽器。開啟後改可調欄位或用批次客製換名字。</p>
      <ul className="cards designs-cards">
        {shown.map((d) => (
          <li key={d.id} className="card" data-design={d.id}>
            <Link href={`/studio?design=${encodeURIComponent(d.id)}`} className="card-main">
              <div className="thumb">
                {d.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.thumb} alt={`${d.name} 預覽`} width={256} height={256} />
                ) : (
                  <span>下次存檔時建立縮圖</span>
                )}
              </div>
              <h2>{d.name}</h2>
              <p>
                {d.project.bodies.length} 個物件
                {d.project.params?.length ? `・可調：${d.project.params.map((x) => x.label).join('、')}` : ''}
              </p>
            </Link>
            <div className="card-foot">
              <span className="meta">{d.savedAt ? new Date(d.savedAt).toLocaleString('zh-TW') : ''}</span>
              <button
                type="button"
                className="link danger"
                aria-label={`刪除我的設計 ${d.name}`}
                onClick={() => {
                  if (!confirm(`刪除「${d.name}」？`)) return;
                  removeDesign(d.id);
                  setList(listDesigns());
                }}
              >
                刪除
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
