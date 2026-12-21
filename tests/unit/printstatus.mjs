// The action bar's status line: never "no problems" before the analysis is in; blocked beats warnings; warnings counted.
import { checkWarnings, printStatus, shortPrinterName, SPECK_AREA } from '../../lib/print-status.ts';
let fails = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok ' : 'FAIL'} ${name} ${info}`); if (!cond) fails++; };
const base = { partCount: 2, busy: false, blocked: [], analysed: true, warnings: [] };
const s = (over) => printStatus({ ...base, ...over });

ok('clean and analysed → ok', s({}).level === 'ok' && s({}).text === '未發現列印問題');
ok('busy wins over everything', s({ busy: true, blocked: ['x'], warnings: ['y'] }).level === 'busy' && s({ busy: true }).text === '更新模型中');
ok('blocked shows the first reason and how many more', s({ blocked: ['公式錯誤', '模型是空的'] }).text === '公式錯誤（還有 1 項）' && s({ blocked: ['公式錯誤'] }).level === 'blocked');
ok('not analysed yet → pending, never ok', s({ analysed: false }).level === 'pending' && s({ analysed: false }).text === '檢查中');
ok('warnings counted with a 查看 hint', s({ warnings: ['a', 'b'] }).text === '2 項提醒 · 查看' && s({ warnings: ['a', 'b'] }).items.length === 2);
ok('no parts → empty', s({ partCount: 0 }).level === 'empty');
ok('blocked beats empty (empty model is a reason)', s({ partCount: 0, blocked: ['模型是空的'] }).level === 'blocked');

const part = (o = {}) => ({ overhangArea: 0, bridgeArea: 0, thinArea: 0, minThickness: null, ...o });
const opts = { overhangDeg: 45, minWall: 0.8, minRing: 1.5 };
ok('clean analysis → no warnings', checkWarnings({ parts: [part()], issues: [] }, opts, 1).length === 0);
ok('specks ignored', checkWarnings({ parts: [part({ overhangArea: SPECK_AREA - 0.1, thinArea: 1 })], issues: [] }, opts, 1).length === 0);
const w = checkWarnings({ parts: [part({ overhangArea: 30 }), part({ thinArea: 12 })], issues: [{ kind: 'narrow' }, { kind: 'narrow' }, { kind: 'overlap' }, { kind: 'ring' }] }, opts, 2);
ok('overhang, thin, narrow, overlap, ring', w.length === 5 && w[0].includes('45°') && w[2].startsWith('2 處') && w[3].includes('重疊') && w[4].includes('1.5'), JSON.stringify(w));
ok('overlap only counts with several parts', !checkWarnings({ parts: [part()], issues: [{ kind: 'overlap' }] }, opts, 1).length);
ok('short printer name', shortPrinterName('Bambu Lab A2L（330 × 320 × 325）') === 'Bambu Lab A2L' && shortPrinterName('通用 256 × 256 × 256') === '通用 256 × 256 × 256');
process.exitCode = fails ? 1 : 0;
