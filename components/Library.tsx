'use client';

import AiKeyDialog from './AiKeyDialog';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CATEGORIES, categoryLabel, searchCards, type CategoryId } from '@/lib/catalog';
import { ago, forgetRecent, readFavs, readRecent, toggleFav, type RecentItem } from '@/lib/library-prefs';
import DesignsList from './DesignsList';

export interface LibraryCard {
  id: string;
  name: string;
  description?: string;
  category: CategoryId;
  use: string;
  keywords: string[];
  /** Labels of the fields shown first (quick fields, else the first few). */
  fields: string[];
  fieldCount: number;
  thumb: number | null;
  presets: string[];
}

type Filter = 'all' | 'favs' | CategoryId;

/** The template library: search, categories, favourites, recent work, my designs. */
export default function Library({ cards }: { cards: LibraryCard[] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [favs, setFavs] = useState<string[]>([]);
  const [recent, setRecent] = useState<RecentItem[]>([]);
  // Browser-only state: read after mount so the server HTML matches the first render.
  useEffect(() => {
    setFavs(readFavs());
    setRecent(readRecent());
  }, []);

  const shown = useMemo(() => {
    const pool = cards.filter((c) => (filter === 'all' ? true : filter === 'favs' ? favs.includes(c.id) : c.category === filter));
    const order = searchCards(
      pool.map((c) => ({ name: c.name, description: c.description, use: c.use, category: categoryLabel(c.category), keywords: c.keywords, fields: c.fields })),
      query,
    );
    const list = order.map((i) => pool[i]);
    // Without a query, favourites come first (stable otherwise).
    if (!query.trim()) list.sort((a, b) => Number(favs.includes(b.id)) - Number(favs.includes(a.id)));
    return list;
  }, [cards, filter, favs, query]);

  const names = new Map(cards.map((c) => [c.id, c.name]));
  const searching = query.trim() !== '';
  const [aiOpen, setAiOpen] = useState(false);

  return (
    <div className="library">
      {aiOpen && <AiKeyDialog onClose={() => setAiOpen(false)} />}
      <header className="library-head">
        <h1>模板庫</h1>
        <p>選一個模板，調參數，匯出 STL / 3MF 送去切片。</p>
        <Link href="/studio" className="studio-link">
          自由設計：自己組合形狀、匯入模型、挖洞、排列 →
        </Link>
        <Link href="/ai" className="studio-link ai-link">
          AI 圖片工作室：用文字或照片生成圖案，再做成浮雕 →
        </Link>
        <button type="button" className="link ai-settings" onClick={() => setAiOpen(true)}>
          AI 設定（Gemini／OpenAI API Key）
        </button>
      </header>

      {recent.length > 0 && !searching && (
        <section className="recent" aria-label="繼續上次">
          <h2>繼續上次</h2>
          <ul>
            {recent.slice(0, 3).map((r) => (
              <li key={r.href}>
                <Link href={r.href} className="recent-link">
                  <span className="recent-kind">{r.kind === 'studio' ? '自由設計' : '模板'}</span>
                  <span className="recent-title">{r.kind === 'template' ? (names.get(r.href.slice(3)) ?? r.title) : r.title}</span>
                  <span className="recent-at">{ago(r.at)}</span>
                </Link>
                <button type="button" className="link recent-x" aria-label={`從繼續上次移除 ${r.title}`} title="從清單移除" onClick={() => setRecent(forgetRecent(r.href))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="lib-tools">
        <input
          type="search"
          className="lib-search"
          aria-label="搜尋模板"
          placeholder="搜尋：杯墊、鑰匙圈、收納…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('');
          }}
        />
        <div className="lib-filters" role="group" aria-label="分類">
          {([['all', '全部'], ['favs', `★ 收藏${favs.length ? `（${favs.length}）` : ''}`], ...CATEGORIES.map((c) => [c.id, c.label])] as [Filter, string][]).map(([id, label]) => (
            <button key={id} type="button" className="lib-filter" data-filter={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <DesignsList query={query} />

      {searching || filter !== 'all' ? (
        <p className="lib-count" role="status">
          {shown.length ? `${shown.length} 個模板` : filter === 'favs' && !favs.length ? '還沒有收藏：按卡片右上角的 ☆ 加入' : `找不到「${query.trim()}」的模板`}
          {(searching || filter !== 'all') && (
            <button
              type="button"
              className="link"
              onClick={() => {
                setQuery('');
                setFilter('all');
              }}
            >
              顯示全部
            </button>
          )}
        </p>
      ) : null}

      <ul className="cards">
        {shown.map((c) => {
          const fav = favs.includes(c.id);
          return (
            <li key={c.id} className="card" data-template={c.id}>
              <Link href={`/t/${c.id}`} className="card-main">
                <div className="thumb">
                  {c.thumb !== null ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/templates/${c.id}/thumbnail?v=${c.thumb}`} alt={`${c.name} 預覽`} width={512} height={512} loading="lazy" />
                  ) : (
                    <span>開啟後自動產生縮圖</span>
                  )}
                </div>
                <span className="card-cat">{categoryLabel(c.category)}</span>
                <h2>{c.name}</h2>
                {c.use && <p className="card-use">{c.use}</p>}
                {c.description && <p className="card-desc">{c.description}</p>}
              </Link>
              <button
                type="button"
                className={`fav${fav ? ' on' : ''}`}
                aria-pressed={fav}
                aria-label={`收藏 ${c.name}`}
                title={fav ? '取消收藏' : '收藏'}
                onClick={() => setFavs(toggleFav(c.id))}
              >
                {fav ? '★' : '☆'}
              </button>
              <div className="card-foot">
                <span className="meta card-fields">
                  可調：{c.fields.join('、')}
                  {c.fieldCount > c.fields.length ? ` 等 ${c.fieldCount} 項` : ''}
                </span>
                {c.presets.length > 0 && (
                  <>
                    <span className="meta card-presets">{c.presets.length} 個預設組</span>
                    <ul className="chips" aria-label={`${c.name} 的預設組`}>
                      {c.presets.slice(0, 6).map((p) => (
                        <li key={p}>
                          <Link href={`/t/${c.id}?preset=${encodeURIComponent(p)}`}>{p}</Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
