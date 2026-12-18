import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const code = await readFile(new URL('../assets/js/core.js', import.meta.url), 'utf8');
const context = vm.createContext({ window: {}, Intl, URLSearchParams, console });
vm.runInContext(code, context);
const C = context.window.LUTCore;

const luts = [
  {
    code: 'lut_0001',
    title: 'Autumn Dawn',
    creatorName: 'L的摄影小屋',
    creatorCode: 'crt_0058_ch',
    countryCode: 'CHN',
    countryName: '中国',
    countryEn: 'China',
    styleCode: 'STD',
    styleName: '标准',
    styleEn: 'Standard',
    genreCode: 'still',
    genreName: '照片',
    overview: '适合海边、雪景、街头、人像与日常记录。',
    downloads: 500,
    releasedAt: '2026-11-18',
    officialTop: true,
    sceneIds: ['seascape', 'snow', 'street', 'portrait', 'daily'],
    toneIds: ['warm', 'vivid'],
    scenes: [{ id: 'seascape', name: '海边 / 海岸' }],
  },
  {
    code: 'lut_0002',
    title: 'Night Walk',
    creatorName: 'Night Person',
    creatorCode: 'crt_0002_jp',
    countryCode: 'JPN',
    countryName: '日本',
    countryEn: 'Japan',
    styleCode: 'VLOG',
    styleName: 'V-Log',
    styleEn: 'V-Log',
    genreCode: 'movie',
    genreName: '电影',
    overview: '夜景、霓虹与城市灯光。',
    downloads: 900,
    releasedAt: '2025-01-01',
    officialTop: false,
    sceneIds: ['night', 'cinema'],
    toneIds: ['cool', 'teal-orange'],
    scenes: [{ id: 'night', name: '夜景 / 城市灯光' }],
  },
  {
    code: 'lut_0003',
    title: 'Portrait Soft',
    creatorName: 'Portrait Person',
    creatorCode: 'crt_0003_fr',
    countryCode: 'FRA',
    countryName: '法国',
    countryEn: 'France',
    styleCode: 'PORT',
    styleName: '人像',
    styleEn: 'Portrait',
    genreCode: 'still',
    genreName: '照片',
    overview: '肤色自然，适合人像。',
    downloads: 100,
    releasedAt: null,
    officialTop: false,
    sceneIds: ['portrait', 'daily'],
    scenes: [{ id: 'portrait', name: '人像 / 肤色' }],
  },
];

assert.equal(C.normalizeText('  Ａutumn   Dawn '), 'autumn dawn');
assert.equal(C.searchLuts(luts, 'autumn')[0].code, 'lut_0001');
assert.equal(C.searchLuts(luts, '夜景')[0].code, 'lut_0002');
assert.equal(C.searchLuts(luts, '中国 人像')[0].code, 'lut_0001');
assert.equal(C.searchLuts(luts, 'zzzz').length, 0);

assert.equal(C.filterLuts(luts, { style: ['STD'] }).length, 1);
assert.equal(C.filterLuts(luts, { country: ['JPN', 'FRA'] }).length, 2);
assert.equal(C.filterLuts(luts, { scene: ['night'] }).length, 1);
assert.equal(C.filterLuts(luts, { style: ['STD'], country: ['JPN'] }).length, 0);
assert.equal(C.filterLuts(luts, { genre: 'movie' }).length, 1);
assert.equal(C.filterLuts(luts, { q: '人像' }).length, 2);
assert.equal(C.filterLuts(luts, { fav: true }, new Set(['lut_0002'])).length, 1);
assert.equal(C.filterLuts(luts, { fav: true }, new Set(['lut_0002']))[0].code, 'lut_0002');
assert.equal(C.filterLuts(luts, { tone: ['warm'] }).length, 1);
assert.equal(C.filterLuts(luts, { tone: ['teal-orange'] })[0].code, 'lut_0002');

assert.equal(C.sortLuts(luts, 'released-desc')[0].code, 'lut_0001');
assert.equal(C.sortLuts(luts, 'released-asc')[0].code, 'lut_0002');
assert.equal(C.sortLuts(luts, 'downloads-desc')[0].code, 'lut_0002');
assert.equal(C.sortLuts(luts, 'title-asc')[0].code, 'lut_0001');

const counts = C.facetCounts(luts, { country: ['CHN'] }, 'style');
assert.equal(counts.STD, 1);
assert.equal(counts.VLOG, undefined);

const query = C.parseQuery('q=night&style=VLOG,STD&scene=night&tone=warm,cool&fav=1&sort=downloads-desc');
assert.equal(query.q, 'night');
assert.equal(query.style.join(','), 'VLOG,STD');
assert.equal(query.tone.join(','), 'warm,cool');
assert.equal(query.fav, true);
assert.equal(query.sort, 'downloads-desc');
assert.equal(C.buildQuery(query), '?q=night&style=STD%2CVLOG&scene=night&tone=cool%2Cwarm&fav=1&sort=downloads-desc');
assert.equal(C.parseQuery(C.buildQuery(query)).q, 'night');

const related = C.relatedLuts(luts, luts[0], 2);
assert.ok(related.some((lut) => lut.code === 'lut_0003'));

assert.equal(C.formatDate('2026-11-18'), '2026年11月18日');
assert.equal(C.formatDate(null), '日期未知');
assert.equal(C.formatBytes(387394), '378 KB');

try {
  const data = JSON.parse(await readFile(new URL('../data/luts.json', import.meta.url), 'utf8'));
  if (data.luts.length >= 2) {
    assert.ok(data.meta.sceneCount === 18, 'expected 18 scenes');
    for (const lut of data.luts) {
      assert.ok(Array.isArray(lut.sceneIds) && lut.sceneIds.length > 0, `${lut.code} needs a scene`);
      assert.ok(lut.sceneIds.length <= 6, `${lut.code} has too many scenes`);
    }
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

console.log('core tests passed');