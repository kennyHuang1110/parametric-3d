import Link from 'next/link';
import { templates } from '@/templates';

export default function Home() {
  return (
    <div className="library">
      <header className="library-head">
        <h1>模板庫</h1>
        <p>選一個模板，調參數，匯出 STL 送去切片。</p>
      </header>
      <ul className="cards">
        {templates.map((t) => (
          <li key={t.id}>
            <Link href={`/t/${t.id}`} className="card">
              <h2>{t.name}</h2>
              {t.description && <p>{t.description}</p>}
              <span className="meta">{Object.keys(t.params).length} 個參數</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
