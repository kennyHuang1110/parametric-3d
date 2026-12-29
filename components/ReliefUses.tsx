'use client';

import { useState } from 'react';
import { USES } from '@/lib/relief/uses';
import type { Values } from '@/lib/template';

/**
 * 用途: one press makes the relief a key ring, a coaster, a nameplate or a box
 * lid. Only the outline, size and thickness change; the picture, its
 * adjustments and the colours stay. The step can be taken back.
 */
export default function ReliefUses({ values, onApply }: { values: Values; onApply: (next: Values) => void }) {
  const [before, setBefore] = useState<{ values: Values; label: string } | null>(null);
  const [help, setHelp] = useState('');
  return (
    <section className="relief-uses" aria-label="用途">
      <div className="relief-uses-row">
        <span className="relief-uses-label">用途</span>
        {USES.map((u) => (
          <button
            key={u.id}
            type="button"
            className="secondary"
            data-use={u.id}
            title={u.help}
            onClick={() => {
              setBefore({ values, label: u.label });
              setHelp(u.help);
              onApply({ ...values, ...u.patch(values) });
            }}
          >
            {u.label}
          </button>
        ))}
      </div>
      {before && (
        <small className="help" role="status">
          已套用「{before.label}」：{help}
          <button type="button" className="link" onClick={() => { onApply(before.values); setBefore(null); }}>
            還原
          </button>
        </small>
      )}
    </section>
  );
}
