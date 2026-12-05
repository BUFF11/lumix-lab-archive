import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCubeEntry } from './lib/zip-date.mjs';
import { SCENES } from './lib/scenes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(await readFile(path.join(ROOT, 'data', 'luts.json'), 'utf8'));
const errors = [];
const warnings = [];
const sceneIds = new Set(SCENES.map((scene) => scene.id));
const codes = new Set();

async function exists(file) {
  try {
    const info = await stat(file);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

if (data.meta.total !== 210) errors.push(`expected 210 LUTs, got ${data.meta.total}`);
if (data.meta.creatorCount !== 57) warnings.push(`expected 57 creators, got ${data.meta.creatorCount}`);
if (data.meta.countryCount !== 12) warnings.push(`expected 12 countries, got ${data.meta.countryCount}`);
if (data.meta.styleCount !== 14) warnings.push(`expected 14 styles, got ${data.meta.styleCount}`);
if (data.meta.sceneCount !== 18) errors.push(`expected 18 scenes, got ${data.meta.sceneCount}`);
if ((data.meta.genreCounts.movie || 0) !== 95) warnings.push(`movie count is ${data.meta.genreCounts.movie || 0}, expected 95`);
if ((data.meta.genreCounts.still || 0) !== 115) warnings.push(`still count is ${data.meta.genreCounts.still || 0}, expected 115`);
if (data.luts.length !== data.meta.total) errors.push('meta.total does not match luts.length');

for (const lut of data.luts) {
  if (codes.has(lut.code)) errors.push(`duplicate code ${lut.code}`);
  codes.add(lut.code);
  if (!lut.title) errors.push(`${lut.code}: missing title`);
  if (!lut.creatorCode) errors.push(`${lut.code}: missing creator`);
  if (!lut.overview) warnings.push(`${lut.code}: empty overview`);
  if (!lut.styleCode || lut.styleCode === 'UNKNOWN') errors.push(`${lut.code}: missing style`);
  if (!lut.genreCode) errors.push(`${lut.code}: missing genre`);
  if (!lut.countryCode || lut.countryCode === 'UNK') warnings.push(`${lut.code}: unknown country`);
  if (!Array.isArray(lut.sceneIds) || lut.sceneIds.length === 0) errors.push(`${lut.code}: no scenes`);
  if (lut.sceneIds.length > 6) errors.push(`${lut.code}: too many scenes`);
  for (const id of lut.sceneIds || []) {
    if (!sceneIds.has(id)) errors.push(`${lut.code}: unknown scene ${id}`);
  }
  if (lut.releasedAt && !/^\d{4}-\d{2}-\d{2}$/.test(lut.releasedAt)) {
    errors.push(`${lut.code}: invalid date ${lut.releasedAt}`);
  }
  for (const key of ['after', 'before', 'icon', 'zip']) {
    if (lut[key] && !(await exists(path.join(ROOT, lut[key])))) {
      errors.push(`${lut.code}: missing local ${key} file ${lut[key]}`);
    }
  }
  if (lut.zip) {
    try {
      const buffer = await readFile(path.join(ROOT, lut.zip));
      const info = readCubeEntry(buffer);
      if (!info) errors.push(`${lut.code}: zip has no .cube entry`);
      else if (!info.date) errors.push(`${lut.code}: cube has no timestamp`);
    } catch (error) {
      errors.push(`${lut.code}: cannot read zip (${error.message})`);
    }
  }
}

const js = await readFile(path.join(ROOT, 'assets', 'js', 'data', 'luts.js'), 'utf8');
if (!js.startsWith('window.LUT_DATA = ')) errors.push('assets/js/data/luts.js is not a LUT_DATA wrapper');
const browserPayload = JSON.parse(js.replace(/^window\.LUT_DATA = /, '').replace(/;\s*$/, ''));
if (browserPayload.luts.length !== data.luts.length) errors.push('browser payload count differs from data/luts.json');

const summary = {
  totals: {
    luts: data.luts.length,
    creators: data.creators.length,
    countries: data.countries.filter((country) => country.count > 0).length,
    styles: data.styles.length,
    scenes: data.scenes.length,
    movie: data.meta.genreCounts.movie || 0,
    still: data.meta.genreCounts.still || 0,
  },
  dates: data.meta.dateRange,
  assets: {
    after: data.meta.withAfter,
    before: data.meta.withBefore,
    zip: data.meta.withZip,
    icons: data.creators.filter((creator) => creator.icon).length,
  },
  unknownDates: data.meta.unknownDates,
  sceneCounts: data.meta.sceneCounts,
  errors,
  warnings,
};

console.log(JSON.stringify(summary, null, 2));
if (errors.length) {
  console.error(`\nValidation failed with ${errors.length} error(s).`);
  process.exitCode = 1;
} else {
  console.log('\nValidation passed.');
}