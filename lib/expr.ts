/**
 * Small, safe formula language for parameters: numbers, named variables
 * (any letters, Chinese included, digits and _ after the first character),
 * + − × ÷ ^ %, parentheses and a few functions. No eval.
 *
 *   寬 - 2*壁厚        max(10, 長/3)       sqrt(a^2 + b^2)      sin(30)*20 (degrees)
 */

export type Vars = Record<string, number>;

const FUNCS: Record<string, { n: [number, number]; f: (...a: number[]) => number }> = {
  min: { n: [1, 99], f: Math.min },
  max: { n: [1, 99], f: Math.max },
  abs: { n: [1, 1], f: Math.abs },
  sqrt: { n: [1, 1], f: Math.sqrt },
  round: { n: [1, 2], f: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d },
  floor: { n: [1, 1], f: Math.floor },
  ceil: { n: [1, 1], f: Math.ceil },
  sin: { n: [1, 1], f: (d) => Math.sin((d * Math.PI) / 180) },
  cos: { n: [1, 1], f: (d) => Math.cos((d * Math.PI) / 180) },
  tan: { n: [1, 1], f: (d) => Math.tan((d * Math.PI) / 180) },
  atan2: { n: [2, 2], f: (y, x) => (Math.atan2(y, x) * 180) / Math.PI },
};
const CONSTS: Vars = { pi: Math.PI, PI: Math.PI, π: Math.PI };

export const RESERVED = new Set([...Object.keys(FUNCS), ...Object.keys(CONSTS)]);
/** A valid variable name: starts with a letter (any script) or _, then letters, digits, _. */
export const NAME_RE = /^[\p{L}_][\p{L}\p{N}_]*$/u;

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

export class ExprError extends Error {}

function lex(s: string): Tok[] {
  const out: Tok[] = [];
  // Full-width digits, brackets and signs (typed with a Chinese IME) become plain ones.
  const src = s.normalize('NFKC').replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(src.slice(i));
    if (num) {
      out.push({ t: 'num', v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i));
    if (id) {
      out.push({ t: 'id', v: id[0] });
      i += id[0].length;
      continue;
    }
    if ('+-*/^%(),'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
      continue;
    }
    throw new ExprError(`看不懂「${c}」`);
  }
  return out;
}

/** Evaluate; throws ExprError with a message for the user. `used` collects the variable names read. */
export function evaluate(s: string, vars: Vars, used?: Set<string>): number {
  const toks = lex(s);
  if (!toks.length) throw new ExprError('公式是空的');
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v: string) => peek()?.t === 'op' && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExprError(`少了「${v}」`);
    i++;
  };
  // expr := term (('+'|'-') term)*
  const expr = (): number => {
    let v = term();
    while (isOp('+') || isOp('-')) v = toks[i++].v === '+' ? v + term() : v - term();
    return v;
  };
  // term := unary (('*'|'/'|'%') unary)*  — also "2寬" / "2(a+b)" as multiplication
  const term = (): number => {
    let v = unary();
    for (;;) {
      if (isOp('*') || isOp('/') || isOp('%')) {
        const op = toks[i++].v;
        const r = unary();
        if (op === '*') v *= r;
        else if (op === '/') {
          if (r === 0) throw new ExprError('除以 0');
          v /= r;
        } else v %= r;
      } else if (peek() && (peek().t === 'id' || isOp('('))) v *= unary();
      else return v;
    }
  };
  // unary := ('-'|'+') unary | power
  const unary = (): number => {
    if (isOp('-')) return i++, -unary();
    if (isOp('+')) return i++, unary();
    return power();
  };
  // power := atom ('^' unary)?   (right-associative)
  const power = (): number => {
    const b = atom();
    if (isOp('^')) {
      i++;
      return b ** unary();
    }
    return b;
  };
  const atom = (): number => {
    const t = toks[i++];
    if (!t) throw new ExprError('公式沒寫完');
    if (t.t === 'num') return t.v;
    if (t.t === 'op') {
      if (t.v === '(') {
        const v = expr();
        expect(')');
        return v;
      }
      throw new ExprError(`「${t.v}」的位置不對`);
    }
    if (isOp('(')) {
      const fn = Object.hasOwn(FUNCS, t.v) ? FUNCS[t.v] : null;
      if (!fn) throw new ExprError(`沒有「${t.v}」這個函數`);
      i++;
      const args: number[] = [];
      if (!isOp(')')) {
        args.push(expr());
        while (isOp(',')) i++, args.push(expr());
      }
      expect(')');
      if (args.length < fn.n[0] || args.length > fn.n[1]) throw new ExprError(`${t.v}() 的參數個數不對`);
      return fn.f(...args);
    }
    if (Object.hasOwn(vars, t.v)) {
      used?.add(t.v);
      return vars[t.v];
    }
    if (Object.hasOwn(CONSTS, t.v)) return CONSTS[t.v];
    used?.add(t.v);
    throw new ExprError(`沒有「${t.v}」這個變數`);
  };
  const v = expr();
  if (i < toks.length) throw new ExprError(`「${toks[i].t === 'num' ? toks[i].v : toks[i].v}」多出來了`);
  if (!Number.isFinite(v)) throw new ExprError('算出來不是有限的數字');
  return v;
}

/** Variable names a formula mentions (functions and constants excluded). */
export function namesIn(s: string): string[] {
  try {
    const toks = lex(s);
    return [...new Set(toks.filter((t, k) => t.t === 'id' && !(toks[k + 1]?.t === 'op' && toks[k + 1].v === '(') && !Object.hasOwn(CONSTS, t.v)).map((t) => t.v as string))];
  } catch {
    return [];
  }
}

/** A plain number (not a formula): "12", "-3.5", "1e3". */
export const isPlainNumber = (s: string) => /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*$/.test(s);

export type VarDef = { name: string; expr: string };
export type VarResult = { values: Vars; errors: Record<string, string> };

/**
 * Evaluate a list of variables that may refer to each other (in any order).
 * A cycle or a bad formula marks that variable (and those that need it) as an error.
 */
export function resolveVars(defs: VarDef[]): VarResult {
  const values: Vars = {};
  const errors: Record<string, string> = {};
  const byName = new Map<string, VarDef>();
  for (const d of defs) {
    if (!NAME_RE.test(d.name)) errors[d.name] = '名稱要以文字開頭，只能有文字、數字、底線';
    else if (RESERVED.has(d.name)) errors[d.name] = `「${d.name}」是內建的名稱`;
    else if (byName.has(d.name)) errors[d.name] = '名稱重複';
    else byName.set(d.name, d);
  }
  const state = new Map<string, 'busy' | 'done'>();
  const visit = (name: string, chain: string[]): void => {
    if (state.get(name) === 'done') return;
    if (state.get(name) === 'busy') {
      const loop = [...chain.slice(chain.indexOf(name)), name].join(' → ');
      for (const n of chain.slice(chain.indexOf(name))) errors[n] ??= `互相參照：${loop}`;
      return;
    }
    state.set(name, 'busy');
    const d = byName.get(name)!;
    for (const dep of namesIn(d.expr)) if (byName.has(dep)) visit(dep, [...chain, name]);
    state.set(name, 'done');
    if (errors[name]) return;
    const bad = namesIn(d.expr).find((n) => errors[n] !== undefined && byName.has(n));
    if (bad) {
      errors[name] = `用到的「${bad}」有錯`;
      return;
    }
    try {
      values[name] = evaluate(d.expr, values);
    } catch (e) {
      errors[name] = e instanceof Error ? e.message : String(e);
    }
  };
  for (const name of byName.keys()) visit(name, []);
  return { values, errors };
}
