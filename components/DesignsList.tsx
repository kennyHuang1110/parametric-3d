'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { listDesigns, removeDesign, type SavedDesign } from '@/lib/studio/designs';

/** "My designs": free-form projects saved as templates in this browser, on the library page. */
export default function DesignsList() {
  const [list, setList] = useState<SavedDesign[] | null>(null);
  useEffect(() => setList(listDesigns()), []);
  if (!list?.length) return null;
  return (
    <section className="designs">
      <h2>我的設計</h2>
      <p className="muted">在自由設計裡「存為我的設計」的作品，只存在這個瀏覽器。開啟後改可調欄位或用批次客製換名字。</p>
      <ul className="cards designs-cards">
        {list.map((d) => (
          <li key={d.id} className="card">
            <Link href={`/studio?design=${encodeURIComponent(d.id)}`} className="card-main">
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
