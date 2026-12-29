import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Usage } from '@/lib/ai/types';
import { StoreError } from './store';

/**
 * Rate and cost limits for pictures bought from Google and OpenAI together
 * (docs/AI-IMAGE-TO-PRINT-SPEC.md, SEC-04). The day's count is a small local
 * file, so a restart does not reset the cap. It holds a date, a count and an
 * estimated cost: no prompts, no key.
 *
 *   P3D_AI_DAILY_USD   cap per day (default 1; 0 switches pictures off)
 *   P3D_AI_PER_MINUTE  requests per minute (default 5)
 */
const FILE = process.env.P3D_AI_USAGE_FILE || path.join(/* turbopackIgnore: true */ process.cwd(), '.ai-usage.json');
const num = (v: string | undefined, d: number) => (v !== undefined && v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
const limits = () => ({ limitUsd: num(process.env.P3D_AI_DAILY_USD, 1), perMinute: num(process.env.P3D_AI_PER_MINUTE, 5) });

interface Day { date: string; count: number; usd: number }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function load(): Promise<Day> {
  let text: string;
  try {
    text = await fs.readFile(FILE, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { date: today(), count: 0, usd: 0 };
    throw new StoreError('讀不到今天的用量紀錄，為了不超出費用上限先不生圖', 500);
  }
  try {
    const d = JSON.parse(text) as Day;
    if (typeof d.date === 'string' && Number.isFinite(d.count) && Number.isFinite(d.usd)) return d.date === today() ? d : { date: today(), count: 0, usd: 0 };
  } catch { /* falls through */ }
  // A damaged record must not lift the cap.
  throw new StoreError('用量紀錄 .ai-usage.json 壞了：刪掉它就會重新計算', 500);
}

async function save(d: Day) {
  const tmp = `${FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(d) + '\n');
  await fs.rename(tmp, FILE);
}

// One change at a time, so two requests cannot both pass on the same remaining amount.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
};
let recent: number[] = [];

export async function usage(): Promise<Usage> {
  const d = await load();
  return { count: d.count, usd: d.usd, ...limits() };
}

/** Count a picture before it is asked for; refuses when the minute or the day is used up. */
export const reserve = (usd: number) => serial(async () => {
  const { limitUsd, perMinute } = limits();
  const now = Date.now();
  recent = recent.filter((t) => now - t < 60_000);
  if (recent.length >= perMinute) throw new StoreError(`一分鐘最多 ${perMinute} 次，請稍等再試`, 429);
  const d = await load();
  if (d.usd + usd > limitUsd + 1e-9) throw new StoreError(`今天的費用上限是 US$${limitUsd.toFixed(2)}，已用約 US$${d.usd.toFixed(2)}：明天會重新計算，或由伺服器設定 P3D_AI_DAILY_USD 調整`, 429);
  recent.push(now);
  await save({ date: d.date, count: d.count + 1, usd: d.usd + usd });
  return d.date;
});

/** Replace a picture's estimate with what it really cost. */
export const settle = (date: string, estimate: number, usd: number) => serial(async () => {
  const d = await load();
  if (d.date === date) await save({ ...d, usd: Math.max(0, d.usd - estimate + usd) });
});

/** Take a reservation back: the company refused before making a picture. */
export const refund = (date: string, usd: number) => serial(async () => {
  const d = await load();
  if (d.date === date) await save({ date, count: Math.max(0, d.count - 1), usd: Math.max(0, d.usd - usd) });
});
