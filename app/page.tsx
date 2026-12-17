import Link from 'next/link';
import { templates } from '@/templates';
import { listPresets, thumbnailVersion } from '@/lib/server/store';
import DesignsList from '@/components/DesignsList';

// Thumbnails and presets are files that change while the app runs.
export const dynamic = 'force-dynamic';

export default async function Home() {
  const cards = await Promise.all(
    templates.map(async (t) => ({
      t,
      thumb: await thumbnailVersion(t.id),
      presets: await listPresets(t.id),
    })),
  );

  return (
    <div className="library">
      <header className="library-head">
        <h1>模板庫</h1>
        <p>選一個模板，調參數，匯出 STL / 3MF 送去切片。</p>
        <Link href="/studio" className="studio-link">
          自由設計：自己組合形狀、匯入模型、挖洞、排列 →
        </Link>
      </header>
      <DesignsList />
      <ul className="cards">
        {cards.map(({ t, thumb, presets }) => (
          <li key={t.id} className="card">
            <Link href={`/t/${t.id}`} className="card-main">
              <div className="thumb">
                {thumb !== null ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/templates/${t.id}/thumbnail?v=${thumb}`} alt={`${t.name} 預覽`} width={512} height={512} />
                ) : (
                  <span>開啟後自動產生縮圖</span>
                )}
              </div>
              <h2>{t.name}</h2>
              {t.description && <p>{t.description}</p>}
            </Link>
            <div className="card-foot">
              <span className="meta">
                {Object.keys(t.params).length} 個參數 · {presets.length} 個 preset
              </span>
              {presets.length > 0 && (
                <ul className="chips" aria-label={`${t.name} 的 preset`}>
                  {presets.slice(0, 6).map((p) => (
                    <li key={p.name}>
                      <Link href={`/t/${t.id}?preset=${encodeURIComponent(p.name)}`}>{p.name}</Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
