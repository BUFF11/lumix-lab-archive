import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  apiPost,
  downloadFile,
  fetchCountries,
  fetchDetail,
  fetchFilter,
  fetchTop,
  mapLimit,
} from './lib/api.mjs';
import { readCubeEntry } from './lib/zip-date.mjs';
import { SCENES, assignScenes, applyOverride } from './lib/scenes.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const CACHE_DIR = path.join(ROOT, '.cache');
const LUTS_DIR = path.join(ROOT, 'assets', 'luts');
const CREATORS_DIR = path.join(ROOT, 'assets', 'creators');
const DOWNLOADS_DIR = path.join(ROOT, 'downloads');
const DATA_DIR = path.join(ROOT, 'data');
const JS_DATA_DIR = path.join(ROOT, 'assets', 'js', 'data');

const args = new Set(process.argv.slice(2));
const argValue = (name) => {
  const prefix = `--${name}=`;
  const hit = [...args].find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
};
const has = (name) => args.has(`--${name}`);
const FORCE = has('force');
const SKIP_IMAGES = has('skip-images');
const SKIP_FILES = has('skip-files');
const LIMIT = Number(argValue('limit') || 0) || Infinity;
const CONCURRENCY = Number(argValue('concurrency') || 4) || 4;

const STYLE_META = {
  VLOG: {
    name: 'V-Log',
    en: 'V-Log',
    group: 'video',
    description: '松下 V-Log 曲线，低对比、高宽容度，适合先拍后调的视频工作流。',
  },
  STD: {
    name: '标准',
    en: 'Standard',
    group: 'photo',
    description: '以标准照片格调为底，色彩中性、适用面最广。',
  },
  NAT: {
    name: '自然',
    en: 'Natural',
    group: 'photo',
    description: '自然、克制的色彩，保留现场光线与肤色的真实感。',
  },
  PORT: {
    name: '人像',
    en: 'Portrait',
    group: 'photo',
    description: '围绕肤色与柔和过渡设计，适合人物和生活方式。',
  },
  LAND: {
    name: '风景',
    en: 'Landscape',
    group: 'photo',
    description: '强化天空、植被与远景层次，适合自然和城市风光。',
  },
  VIVD: {
    name: '鲜艳',
    en: 'Vivid',
    group: 'photo',
    description: '高饱和、高反差的鲜活色彩，适合旅行和视觉冲击。',
  },
  FLAT: {
    name: '平直',
    en: 'Flat',
    group: 'video',
    description: '低对比平直曲线，为后期调色保留最大空间。',
  },
  CNED2: {
    name: '电影 D2',
    en: 'Cinelike D2',
    group: 'video',
    description: 'Cinelike D2 曲线，宽容度高，适合电影感视频与后期。',
  },
  CNEV2: {
    name: '电影 V2',
    en: 'Cinelike V2',
    group: 'video',
    description: 'Cinelike V2 曲线，比 D2 更饱和，适合直接出片的视频。',
  },
  '709L': {
    name: 'Like 709',
    en: 'Like 709',
    group: 'video',
    description: '贴近 Rec.709 的视频观感，适合快速交付。',
  },
  LCLASN: {
    name: 'L.经典负片',
    en: 'L.Classic Neo',
    group: 'photo',
    description: '经典负片风格，浓郁而克制的色彩与阴影。',
  },
  LMONO: {
    name: 'L.单色',
    en: 'L.Monochrome',
    group: 'photo',
    description: '干净的黑白灰阶，强调光影和质感。',
  },
  LMONOD: {
    name: 'L.单色 D',
    en: 'L.Monochrome D',
    group: 'photo',
    description: '更高反差的黑白，戏剧性更强。',
  },
  LEICAMONO: {
    name: '徕卡单色',
    en: 'Leica Monochrome',
    group: 'photo',
    description: '徕卡风格黑白，细腻的灰阶与经典对比。',
  },
};

const COUNTRY_META = {
  IRL: { name: '爱尔兰', en: 'Ireland', flag: '🇮🇪' },
  USA: { name: '美国', en: 'United States', flag: '🇺🇸' },
  GBR: { name: '英国', en: 'United Kingdom', flag: '🇬🇧' },
  IND: { name: '印度', en: 'India', flag: '🇮🇳' },
  AUS: { name: '澳大利亚', en: 'Australia', flag: '🇦🇺' },
  CAN: { name: '加拿大', en: 'Canada', flag: '🇨🇦' },
  SWE: { name: '瑞典', en: 'Sweden', flag: '🇸🇪' },
  HUN: { name: '匈牙利', en: 'Hungary', flag: '🇭🇺' },
  FRA: { name: '法国', en: 'France', flag: '🇫🇷' },
  JPN: { name: '日本', en: 'Japan', flag: '🇯🇵' },
  CHN: { name: '中国', en: 'China', flag: '🇨🇳' },
  LMX: { name: 'LUMIX 官方', en: 'LUMIX', flag: '◎' },
  UNK: { name: '未知', en: 'Unknown', flag: '·' },
};

const GENRE_META = {
  movie: { name: '电影', en: 'Movie' },
  still: { name: '照片', en: 'Still' },
};

const GROUP_ORDER = ['photo', 'video'];
const GROUP_LABELS = { photo: '照片格调', video: '视频格调' };

function cleanText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function relative(file) {
  return toPosix(path.relative(ROOT, file));
}

async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function cachedJson(key, loader) {
  const file = path.join(CACHE_DIR, `${key}.json`);
  if (!FORCE) {
    const cached = await readJson(file);
    if (cached) return cached;
  }
  const value = await loader();
  await writeJson(file, value);
  return value;
}

async function sizeOf(file) {
  try {
    return (await stat(file)).size;
  } catch {
    return 0;
  }
}

function normalizeRemote(remotePath) {
  if (!remotePath) return null;
  if (/^https?:\/\//i.test(remotePath)) return remotePath;
  return `https://lumix-base.jpn.panasonic.com${remotePath.startsWith('/') ? '' : '/'}${remotePath}`;
}

function styleRecord(code, count = 0) {
  const meta = STYLE_META[code] || {
    name: code,
    en: code,
    group: 'photo',
    description: '未收录说明的格调。',
  };
  return {
    code,
    name: meta.name,
    en: meta.en,
    group: meta.group,
    groupLabel: GROUP_LABELS[meta.group] || GROUP_LABELS.photo,
    description: meta.description,
    count,
  };
}

async function main() {
  const started = Date.now();
  await Promise.all([CACHE_DIR, LUTS_DIR, CREATORS_DIR, DOWNLOADS_DIR, DATA_DIR, JS_DATA_DIR].map((dir) => mkdir(dir, { recursive: true })));

  console.log('[build] fetching catalog lists…');
  const countriesJson = await cachedJson('countries', fetchCountries);
  const countryEntries = Array.isArray(countriesJson?.countries) ? countriesJson.countries : [];

  const listJson = await cachedJson('filter-all', () => fetchFilter({}));
  const baseItems = Array.isArray(listJson) ? listJson : [];
  const baseByCode = new Map(baseItems.map((item) => [item.code, item]));
  console.log(`[build] catalog: ${baseItems.length} LUTs`);

  const genreItems = {};
  for (const genre of ['movie', 'still']) {
    const key = `filter-genre-${genre}`;
    genreItems[genre] = await cachedJson(key, () => fetchFilter({ genre }));
    console.log(`[build] genre ${genre}: ${genreItems[genre].length}`);
  }

  const genreByCode = new Map();
  const genreWarnings = [];
  for (const [genre, items] of Object.entries(genreItems)) {
    for (const item of items) {
      if (!genreByCode.has(item.code)) genreByCode.set(item.code, genre);
      else if (genreByCode.get(item.code) !== genre) {
        genreWarnings.push(`${item.code} appears in both ${genreByCode.get(item.code)} and ${genre}`);
      }
    }
  }

  const countryFilterItems = {};
  for (const { code } of countryEntries) {
    const key = `filter-country-${code.toLowerCase()}`;
    countryFilterItems[code] = await cachedJson(key, () => fetchFilter({ country: code }));
  }

  const creatorCountry = new Map();
  const creatorCountryWarnings = [];
  for (const [country, items] of Object.entries(countryFilterItems)) {
    for (const item of items) {
      const creator = item.creator;
      if (!creator?.code) continue;
      const current = creatorCountry.get(creator.code) || {
        code: creator.code,
        name: creator.name,
        counts: {},
      };
      current.name = creator.name || current.name;
      current.counts[country] = (current.counts[country] || 0) + 1;
      creatorCountry.set(creator.code, current);
    }
  }
  for (const creator of creatorCountry.values()) {
    const ranked = Object.entries(creator.counts).sort((a, b) => b[1] - a[1]);
    creator.country = ranked[0]?.[0] || 'UNK';
    if (ranked.length > 1 && ranked[0][1] === ranked[1][1]) {
      creatorCountryWarnings.push(`${creator.code} appears equally in ${ranked.map(([c]) => c).join(', ')}`);
    }
  }

  const topJson = await cachedJson('top', () => fetchTop(10));
  const topCodes = new Set((topJson?.top || []).map((item) => item.code));

  const codes = baseItems.slice(0, LIMIT).map((item) => item.code);
  console.log(`[build] fetching ${codes.length} details (800 ms gate)…`);

  const details = new Map();
  const missingDetails = [];
  for (let index = 0; index < codes.length; index += 1) {
    const code = codes[index];
    try {
      const detail = await cachedJson(`detail-${code}`, () => fetchDetail(code));
      details.set(code, detail);
    } catch (error) {
      missingDetails.push({ code, error: error.message });
      console.warn(`[build] detail failed ${code}: ${error.message}`);
    }
    if ((index + 1) % 10 === 0 || index === codes.length - 1) {
      console.log(`[build] detail ${index + 1}/${codes.length}`);
    }
  }

  const overrides = (await readJson(path.join(SCRIPT_DIR, 'scenes.overrides.json'), {})) || {};
  const records = [];
  const missingAfter = [];
  const missingBefore = [];
  const missingIcons = [];
  const missingZips = [];
  const zipErrors = [];

  for (const code of codes) {
    const base = baseByCode.get(code) || {};
    const detail = details.get(code) || {};
    const creator = detail.creator || base.creator || {};
    const thumbnail = detail.thumbnail || base.thumbnail || {};
    const title = cleanText(detail.title || base.title || code) || code;
    const overview = cleanText(detail.overview || '');
    const styleCode = String(detail.photo_style || 'UNKNOWN').toUpperCase();
    const genreCode = genreByCode.get(code) || 'still';
    const countryCode = creatorCountry.get(creator.code)?.country || 'UNK';
    const style = styleRecord(styleCode);
    const country = COUNTRY_META[countryCode] || COUNTRY_META.UNK;
    const genre = GENRE_META[genreCode] || { name: genreCode, en: genreCode };

    const sceneIds = applyOverride(
      assignScenes({ title, overview, style: styleCode, genre: genreCode }),
      overrides[code],
    );

    const afterRemote = normalizeRemote(thumbnail.path);
    const beforeRemote = normalizeRemote(thumbnail.path_original);
    const iconRemote = normalizeRemote(creator.icon?.path);
    const afterLocal = path.join(LUTS_DIR, code, 'after.jpg');
    const beforeLocal = path.join(LUTS_DIR, code, 'before.jpg');
    const iconLocal = creator.code ? path.join(CREATORS_DIR, creator.code, 'icon.jpg') : null;
    const zipLocal = path.join(DOWNLOADS_DIR, `${code}.zip`);

    records.push({
      code,
      title,
      genreCode,
      genreName: genre.name,
      styleCode,
      styleName: style.name,
      styleEn: style.en,
      styleGroup: style.group,
      countryCode,
      countryName: country.name,
      countryEn: country.en,
      creatorCode: creator.code || null,
      creatorName: cleanText(creator.name || '') || '未知作者',
      overview,
      downloads: Number(detail.download_number ?? base.download_number ?? 0) || 0,
      officialTop: topCodes.has(code),
      releasedAt: null,
      releaseSource: 'unknown',
      after: null,
      before: null,
      afterRemote,
      beforeRemote,
      icon: null,
      iconRemote,
      zip: null,
      zipEntry: null,
      zipBytes: null,
      sceneIds,
      _paths: { afterLocal, beforeLocal, iconLocal, zipLocal },
    });
  }

  if (!SKIP_IMAGES) {
    const imageTasks = [];
    for (const record of records) {
      if (record.afterRemote) {
        imageTasks.push({
          kind: 'after',
          record,
          url: record.afterRemote,
          destination: record._paths.afterLocal,
          minBytes: 8_000,
        });
      }
      if (record.beforeRemote) {
        imageTasks.push({
          kind: 'before',
          record,
          url: record.beforeRemote,
          destination: record._paths.beforeLocal,
          minBytes: 8_000,
        });
      }
    }
    const uniqueIcons = new Map();
    for (const record of records) {
      if (record.iconRemote && record._paths.iconLocal && !uniqueIcons.has(record.creatorCode)) {
        uniqueIcons.set(record.creatorCode, {
          kind: 'icon',
          record,
          url: record.iconRemote,
          destination: record._paths.iconLocal,
          minBytes: 500,
        });
      }
    }
    const allImageTasks = [...imageTasks, ...uniqueIcons.values()];
    console.log(`[build] downloading ${allImageTasks.length} images (concurrency ${CONCURRENCY})…`);
    let done = 0;
    await mapLimit(allImageTasks, CONCURRENCY, async (task) => {
      try {
        await downloadFile(task.url, task.destination, { minBytes: task.minBytes });
      } catch (error) {
        console.warn(`[build] image failed ${task.record.code} ${task.kind}: ${error.message}`);
        if (task.kind === 'after') missingAfter.push(task.record.code);
        if (task.kind === 'before') missingBefore.push(task.record.code);
        if (task.kind === 'icon') missingIcons.push(task.record.creatorCode);
      }
      done += 1;
      if (done % 25 === 0 || done === allImageTasks.length) {
        console.log(`[build] images ${done}/${allImageTasks.length}`);
      }
    });
  }

  if (!SKIP_FILES) {
    console.log('[build] downloading grid33 zips and reading timestamps…');
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      const zipFile = record._paths.zipLocal;
      let buffer = null;
      try {
        if (!FORCE && (await sizeOf(zipFile)) > 50_000) {
          buffer = await readFile(zipFile);
        } else {
          buffer = await apiPost(
            'community/luts/download',
            { code: record.code, key: 'grid33' },
            { accept: 'application/zip' },
          );
          if (buffer.length < 50_000) throw new Error(`zip too small (${buffer.length} bytes)`);
          await writeFile(zipFile, buffer);
        }
        if (buffer.readUInt32LE(0) !== 0x04034b50) throw new Error('not a zip (bad local header)');
        const info = readCubeEntry(buffer);
        if (!info?.date) throw new Error('no .cube timestamp in zip');
        // Some zips carry the DOS epoch (1980-01-01); treat that as unknown,
        // but still keep the file and its entry name.
        const plausible = info.date >= '2020-01-01';
        record.releasedAt = plausible ? info.date : null;
        record.releaseSource = plausible ? 'zip' : 'unknown';
        record.zipEntry = info.name;
        record.zipBytes = buffer.length;
        record.zip = relative(zipFile);
      } catch (error) {
        zipErrors.push({ code: record.code, error: error.message });
        missingZips.push(record.code);
        console.warn(`[build] zip failed ${record.code}: ${error.message}`);
      }
      if ((index + 1) % 20 === 0 || index === records.length - 1) {
        console.log(`[build] zip ${index + 1}/${records.length}`);
      }
    }
  }

  // Resolve local paths only when the files actually exist.
  for (const record of records) {
    const { afterLocal, beforeLocal, iconLocal } = record._paths;
    record.after = (await sizeOf(afterLocal)) > 2_000 ? relative(afterLocal) : null;
    record.before = (await sizeOf(beforeLocal)) > 2_000 ? relative(beforeLocal) : null;
    const thumbLocal = path.join(LUTS_DIR, record.code, 'thumb.jpg');
    record.thumb = (await sizeOf(thumbLocal)) > 1_000 ? relative(thumbLocal) : null;
    record.icon = iconLocal && (await sizeOf(iconLocal)) > 200 ? relative(iconLocal) : null;
    if (!record.after) missingAfter.push(record.code);
    if (!record.before) missingBefore.push(record.code);
    if (!record.icon && record.creatorCode) missingIcons.push(record.creatorCode);
    delete record._paths;
  }

  // Sort newest first; unknown dates last, then by code.
  records.sort((a, b) => {
    if (a.releasedAt && b.releasedAt && a.releasedAt !== b.releasedAt) {
      return a.releasedAt < b.releasedAt ? 1 : -1;
    }
    if (a.releasedAt && !b.releasedAt) return -1;
    if (!a.releasedAt && b.releasedAt) return 1;
    return b.code.localeCompare(a.code);
  });

  const styleCodes = [...new Set(records.map((record) => record.styleCode))];
  const styles = styleCodes.map((code) => {
    const style = styleRecord(code);
    const items = records
      .filter((record) => record.styleCode === code)
      .sort((a, b) => b.downloads - a.downloads);
    return {
      ...style,
      count: items.length,
      coverCode: items[0]?.code || null,
      samples: items.slice(0, 4).map((item) => item.code),
    };
  });
  styles.sort((a, b) => {
    const groupDelta = GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group);
    return groupDelta || b.count - a.count || a.name.localeCompare(b.name, 'zh');
  });

  const countryCodes = [
    ...new Set([
      ...countryEntries.map((entry) => entry.code),
      ...records.map((record) => record.countryCode),
    ]),
  ];
  const countries = countryCodes.map((code) => {
    const meta = COUNTRY_META[code] || { name: code, en: code, flag: '·' };
    const items = records
      .filter((record) => record.countryCode === code)
      .sort((a, b) => b.downloads - a.downloads);
    return {
      code,
      ...meta,
      count: items.length,
      creatorCount: new Set(items.map((item) => item.creatorCode).filter(Boolean)).size,
      coverCode: items[0]?.code || null,
      samples: items.slice(0, 4).map((item) => item.code),
    };
  });
  countries.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));

  const scenes = SCENES.map((scene) => {
    const items = records
      .filter((record) => record.sceneIds.includes(scene.id))
      .sort((a, b) => b.downloads - a.downloads);
    return {
      id: scene.id,
      name: scene.name,
      en: scene.en,
      description: scene.description,
      count: items.length,
      coverCode: items[0]?.code || null,
      samples: items.slice(0, 4).map((item) => item.code),
    };
  }).sort((a, b) => b.count - a.count || (SCENES.find((scene) => scene.id === a.id)?.priority || 99) - (SCENES.find((scene) => scene.id === b.id)?.priority || 99));

  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  for (const record of records) {
    record.scenes = record.sceneIds.map((id) => ({
      id,
      name: sceneById.get(id)?.name || id,
    }));
  }

  const creatorMap = new Map();
  for (const record of records) {
    if (!record.creatorCode) continue;
    const creator = creatorMap.get(record.creatorCode) || {
      code: record.creatorCode,
      name: record.creatorName,
      countryCode: record.countryCode,
      countryName: record.countryName,
      icon: record.icon,
      iconRemote: record.iconRemote,
      lutCount: 0,
      downloads: 0,
      styleCodes: new Set(),
      latest: null,
      coverCode: record.code,
      coverDownloads: -1,
    };
    creator.name = record.creatorName || creator.name;
    creator.icon = creator.icon || record.icon;
    creator.iconRemote = creator.iconRemote || record.iconRemote;
    creator.lutCount += 1;
    creator.downloads += record.downloads;
    creator.styleCodes.add(record.styleCode);
    if (record.releasedAt && (!creator.latest || record.releasedAt > creator.latest)) {
      creator.latest = record.releasedAt;
    }
    if (record.downloads > creator.coverDownloads) {
      creator.coverCode = record.code;
      creator.coverDownloads = record.downloads;
    }
    creatorMap.set(record.creatorCode, creator);
  }
  const creators = [...creatorMap.values()]
    .map((creator) => ({
      ...creator,
      styleCodes: [...creator.styleCodes],
      styles: [...creator.styleCodes].map((code) => styleRecord(code)),
    }))
    .sort((a, b) => b.lutCount - a.lutCount || b.downloads - a.downloads || a.name.localeCompare(b.name, 'zh'));

  const dateRange = { min: null, max: null };
  for (const record of records) {
    if (!record.releasedAt) continue;
    if (!dateRange.min || record.releasedAt < dateRange.min) dateRange.min = record.releasedAt;
    if (!dateRange.max || record.releasedAt > dateRange.max) dateRange.max = record.releasedAt;
  }

  const genreCounts = {};
  const styleCounts = {};
  const countryCounts = {};
  const sceneCounts = {};
  for (const record of records) {
    genreCounts[record.genreCode] = (genreCounts[record.genreCode] || 0) + 1;
    styleCounts[record.styleCode] = (styleCounts[record.styleCode] || 0) + 1;
    countryCounts[record.countryCode] = (countryCounts[record.countryCode] || 0) + 1;
    for (const id of record.sceneIds) sceneCounts[id] = (sceneCounts[id] || 0) + 1;
  }

  const meta = {
    total: records.length,
    creatorCount: creators.length,
    countryCount: countries.filter((country) => country.count > 0).length,
    styleCount: styles.length,
    sceneCount: scenes.length,
    genreCounts,
    styleCounts,
    countryCounts,
    sceneCounts,
    dateRange,
    unknownDates: records.filter((record) => !record.releasedAt).length,
    withAfter: records.filter((record) => record.after).length,
    withBefore: records.filter((record) => record.before).length,
    withZip: records.filter((record) => record.zip).length,
    generatedAt: new Date().toISOString(),
    apiBase: 'https://lumix-base.jpn.panasonic.com/lutapi/v2/',
    version: 1,
  };

  const payload = { meta, styles, countries, scenes, creators, luts: records };

  await writeJson(path.join(DATA_DIR, 'luts.json'), payload);
  await mkdir(JS_DATA_DIR, { recursive: true });
  await writeFile(
    path.join(JS_DATA_DIR, 'luts.js'),
    `window.LUT_DATA = ${JSON.stringify(payload)};\n`,
    'utf8',
  );

  const uniq = (values) => [...new Set(values)].sort();
  const report = {
    generatedAt: meta.generatedAt,
    totals: {
      luts: records.length,
      creators: creators.length,
      countries: meta.countryCount,
      styles: styles.length,
      scenes: scenes.length,
      movie: genreCounts.movie || 0,
      still: genreCounts.still || 0,
    },
    dateRange,
    unknownDates: meta.unknownDates,
    missingDetails,
    missingAfter: uniq(missingAfter),
    missingBefore: uniq(missingBefore),
    missingIcons: uniq(missingIcons),
    missingZips: uniq(missingZips),
    zipErrors,
    genreCounts,
    styleCounts,
    countryCounts,
    sceneCounts,
    genreWarnings,
    creatorCountryWarnings,
    duplicateCreators: creators.filter((creator) => creator.lutCount > 1).length,
    withAfter: meta.withAfter,
    withBefore: meta.withBefore,
    withZip: meta.withZip,
  };
  await writeJson(path.join(DATA_DIR, 'build-report.json'), report);

  const sceneLines = [
    '# 场景分布',
    '',
    `生成时间：${meta.generatedAt}`,
    '',
    '| 场景 | 数量 | 示例 |',
    '| --- | ---: | --- |',
    ...scenes.map((scene) => {
      const samples = records
        .filter((record) => record.sceneIds.includes(scene.id))
        .slice(0, 3)
        .map((record) => record.title)
        .join('、');
      return `| ${scene.name} | ${scene.count} | ${samples || '—'} |`;
    }),
  ];
  await writeFile(path.join(DATA_DIR, 'scene-report.md'), `${sceneLines.join('\n')}\n`, 'utf8');

  const missingCount = missingDetails.length + uniq(missingAfter).length + uniq(missingZips).length;
  console.log('[build] done');
  console.log(
    `[build] ${records.length} LUTs · ${creators.length} creators · ${meta.countryCount} countries · ${styles.length} styles · ${scenes.length} scenes`,
  );
  console.log(
    `[build] images after=${meta.withAfter} before=${meta.withBefore} zips=${meta.withZip} dates=${dateRange.min || '?'}..${dateRange.max || '?'}`,
  );
  if (missingCount) console.warn(`[build] ${missingCount} assets/details missing — see data/build-report.json`);
  console.log(`[build] elapsed ${((Date.now() - started) / 1000 / 60).toFixed(1)} min`);
}

main().catch((error) => {
  console.error('[build] fatal:', error);
  process.exitCode = 1;
});