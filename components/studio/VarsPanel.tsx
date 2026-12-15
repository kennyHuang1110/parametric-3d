'use client';

import { useState } from 'react';
import { NAME_RE, RESERVED, type Vars } from '@/lib/expr';
import { renameVar, usesOf } from '@/lib/studio/formulas';
import { useStudio } from '@/lib/studio/store';

const fmt = (v: number) => String(Math.round(v * 1e4) / 1e4);

/**
 * The project's variables: a name and a number or formula each. Any number
 * field of a body (and sketch dimensions) can use them, e.g. 寬-2*壁厚.
 */
export default function VarsPanel({ vars, errors }: { vars: Vars; errors: Record<string, string> }) {
  const s = useStudio();
  const list = s.project.vars ?? [];
  const [confirm, setConfirm] = useState<number | null>(null);
  const [nameErr, setNameErr] = useState<{ i: number; msg: string } | null>(null);

  const setList = (next: typeof list, key?: string) => s.commit({ ...s.project, vars: next }, key);
  const add = () => {
    let k = list.length + 1;
    while (list.some((v) => v.name === `變數${k}`)) k++;
    setList([...list, { name: `變數${k}`, expr: '10' }]);
  };
  const rename = (i: number, to: string) => {
    const from = list[i].name;
    to = to.trim();
    setNameErr(null);
    if (to === from) return;
    if (!NAME_RE.test(to)) return setNameErr({ i, msg: '名稱要以文字開頭，只能有文字、數字、底線' });
    if (RESERVED.has(to)) return setNameErr({ i, msg: `「${to}」是內建的名稱` });
    if (list.some((v, j) => j !== i && v.name === to)) return setNameErr({ i, msg: '已經有這個名稱' });
    // Every formula that used the old name follows the new one.
    s.commit(renameVar(s.project, from, to));
  };
  const remove = (i: number) => {
    const n = usesOf(s.project, list[i].name);
    if (n && confirm !== i) return setConfirm(i);
    setConfirm(null);
    setList(list.filter((_, j) => j !== i));
  };

  return (
    <section className="studio-vars">
      <h2>變數</h2>
      {list.length === 0 && <p className="muted">例如 寬 = 60、壁厚 = 2。之後任何數字欄位（和草圖尺寸）都可以輸入公式，例如 寬-2*壁厚；改變數，用到它的地方全部跟著變。</p>}
      {list.length > 0 && (
        <ul className="var-list">
          {list.map((v, i) => {
            const err = errors[v.name];
            return (
              <li key={i}>
                <input
                  className="var-name"
                  aria-label={`變數 ${i + 1} 名稱`}
                  defaultValue={v.name}
                  key={`n:${v.name}`}
                  onBlur={(e) => rename(i, e.currentTarget.value)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                />
                <span className="var-eq">=</span>
                <input
                  className="var-expr"
                  aria-label={`${v.name} 的值或公式`}
                  defaultValue={v.expr}
                  key={`e:${v.name}:${v.expr}`}
                  onBlur={(e) => e.currentTarget.value.trim() !== v.expr && e.currentTarget.value.trim() && setList(list.map((x, j) => (j === i ? { ...x, expr: e.currentTarget.value.trim() } : x)), `var:${i}`)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                />
                <span className={err ? 'var-val error-text' : 'var-val'} title={err}>
                  {err ? '⚠' : fmt(vars[v.name])}
                </span>
                <button type="button" className="link danger" onClick={() => remove(i)} title="刪除變數">
                  {confirm === i ? `還有 ${usesOf(s.project, v.name)} 處在用，確定？` : '刪除'}
                </button>
                {err && <small className="help error-text var-err">{err}</small>}
                {nameErr?.i === i && <small className="help error-text var-err">{nameErr.msg}</small>}
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className="secondary" onClick={add}>
        ＋ 新增變數
      </button>
    </section>
  );
}
