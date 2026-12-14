'use client';

import dynamic from 'next/dynamic';

// The project lives in this browser (localStorage / IndexedDB), so render on
// the client only; a server render would always be the empty project.
const Studio = dynamic(() => import('./Studio'), {
  ssr: false,
  loading: () => <div className="viewer-loading">載入自由設計…</div>,
});

export default function StudioLoader() {
  return <Studio />;
}
