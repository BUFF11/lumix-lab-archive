/**
 * Precompute real 3D LUT color fingerprints, 5-color palettes, and tone tags
 * from the 210 mirrored official .zip / .cube files.
 *
 * Outputs:
 *   - data/colors.json
 *   - assets/js/data/colors.js (window.LUT_COLORS)
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TONES = [
  { id: 'warm', name: '暖金 / 琥珀', description: '高光或中灰偏暖黄琥珀，适合日落、秋景与暖调人像' },
  { id: 'cool', name: '冷青 / 蓝调', description: '阴影或整体偏青蓝冷调，适合阴天、海边、雪景与夜景' },
  { id: 'teal-orange', name: '青橘电影', description: '阴影冷青、高光暖橘的经典电影冷暖分离色调' },
  { id: 'film-green', name: '胶片绿', description: '暗部或中间调带微妙绿调，类似富士胶片与复古负片质感' },
  { id: 'muted', name: '清淡低饱和', description: '克制柔淡的色彩饱和度，适合日常扫街与安静情绪片' },
  { id: 'vivid', name: '浓郁鲜活', description: '饱和度饱满明快，色彩冲击力强，适合风光与旅行' },
  { id: 'fade', name: '柔和褪色', description: '暗部抬黑或反差柔和，呈现日系/胶片褪色空气感' },
  { id: 'moody', name: '暗调高反差', description: '对比鲜明、暗部深沉，适合光影戏剧感与城市夜色' },
  { id: 'mono', name: '纯粹黑白', description: '黑白单色灰阶，专注光影层次与纹理质感' },
];

const GRAY_STOPS = [0.06, 0.12, 0.20, 0.32, 0.45, 0.58, 0.72, 0.84, 0.94];
const CHROMA_PATCHES = [
  [0.78, 0.56, 0.44], // light skin
  [0.54, 0.36, 0.26], // warm skin
  [0.24, 0.46, 0.76], // sky blue
  [0.16, 0.34, 0.58], // deep blue
  [0.24, 0.52, 0.32], // foliage green
  [0.42, 0.62, 0.34], // spring green
  [0.82, 0.58, 0.24], // sunset amber
  [0.74, 0.26, 0.22], // signal red
  [0.18, 0.54, 0.58], // cyan water
  [0.58, 0.44, 0.32], // warm wood
  [0.68, 0.38, 0.54], // magenta dusk
  [0.12, 0.18, 0.32], // night blue
];

function findEocd(buffer) {
  const min = Math.max(0, buffer.length - 66000);
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function extractCubeText(zipBuffer) {
  const eocd = findEocd(zipBuffer);
  if (eocd < 0) throw new Error('ZIP EOCD not found');
  const count = zipBuffer.readUInt16LE(eocd + 10);
  let offset = zipBuffer.readUInt32LE(eocd + 16);
  let chosen = null;

  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > zipBuffer.length || zipBuffer.readUInt32LE(offset) !== 0x02014b50) break;
    const flags = zipBuffer.readUInt16LE(offset + 8);
    const method = zipBuffer.readUInt16LE(offset + 10);
    const compressedSize = zipBuffer.readUInt32LE(offset + 20);
    const nameLen = zipBuffer.readUInt16LE(offset + 28);
    const extraLen = zipBuffer.readUInt16LE(offset + 30);
    const commentLen = zipBuffer.readUInt16LE(offset + 32);
    const localOffset = zipBuffer.readUInt32LE(offset + 42);
    const nameBuf = zipBuffer.subarray(offset + 46, offset + 46 + nameLen);
    const name = flags & 0x800 ? nameBuf.toString('utf8') : nameBuf.toString('latin1');
    if (!name.endsWith('/') && /\.cube$/i.test(name) && !/(^|\/)__MACOSX\//.test(name)) {
      chosen = { name, method, compressedSize, localOffset };
      break;
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  if (!chosen) throw new Error('No .cube entry in ZIP');

  const lh = chosen.localOffset;
  if (zipBuffer.readUInt32LE(lh) !== 0x04034b50) throw new Error('Invalid ZIP local header');
  const lhNameLen = zipBuffer.readUInt16LE(lh + 26);
  const lhExtraLen = zipBuffer.readUInt16LE(lh + 28);
  const start = lh + 30 + lhNameLen + lhExtraLen;
  const payload = zipBuffer.subarray(start, start + chosen.compressedSize);

  const raw = chosen.method === 0 ? payload : chosen.method === 8 ? inflateRawSync(payload) : null;
  if (!raw) throw new Error(`Unsupported ZIP method ${chosen.method}`);
  return raw.toString('utf8');
}

function parseCube(text) {
  const lines = text.split(/\r?\n/);
  let size = 0;
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  const values = [];

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    const hash = line.indexOf('#');
    if (hash > 0) line = line.slice(0, hash).trim();
    if (/^LUT_3D_SIZE\b/i.test(line)) {
      size = parseInt(line.split(/\s+/)[1], 10) || 0;
      continue;
    }
    if (/^DOMAIN_MIN\b/i.test(line)) {
      const m = line.split(/\s+/).slice(1).map(Number);
      if (m.length >= 3) domainMin = [m[0], m[1], m[2]];
      continue;
    }
    if (/^DOMAIN_MAX\b/i.test(line)) {
      const m = line.split(/\s+/).slice(1).map(Number);
      if (m.length >= 3) domainMax = [m[0], m[1], m[2]];
      continue;
    }
    if (/^[A-Z_]+/i.test(line)) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = Number(parts[0]);
      const g = Number(parts[1]);
      const b = Number(parts[2]);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        values.push(r, g, b);
      }
    }
  }
  const expected = size * size * size * 3;
  if (size < 2 || values.length < expected) {
    throw new Error(`Invalid cube data (${values.length}/${expected})`);
  }
  return { size, domainMin, domainMax, data: new Float32Array(values.slice(0, expected)) };
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToVlog(x) {
  // Scaled so sRGB 0.45 (~18% gray) maps near V-Log middle gray (~0.42)
  const scaled = x * 0.85;
  return clamp01(
    scaled < 0.01 ? 5.6 * scaled + 0.125 : 0.241514 * Math.log10(scaled + 0.00873) + 0.598206,
  );
}

function encodeProbe(rgb, styleCode) {
  if (styleCode !== 'VLOG') return rgb;
  return [
    linearToVlog(srgbToLinear(rgb[0])),
    linearToVlog(srgbToLinear(rgb[1])),
    linearToVlog(srgbToLinear(rgb[2])),
  ];
}

function sampleTrilinear(lut, rgb) {
  const N = lut.size;
  const d = lut.data;
  const maxIdx = N - 1;
  const rn = clamp01((rgb[0] - lut.domainMin[0]) / (lut.domainMax[0] - lut.domainMin[0] || 1));
  const gn = clamp01((rgb[1] - lut.domainMin[1]) / (lut.domainMax[1] - lut.domainMin[1] || 1));
  const bn = clamp01((rgb[2] - lut.domainMin[2]) / (lut.domainMax[2] - lut.domainMin[2] || 1));

  const rx = rn * maxIdx;
  const gx = gn * maxIdx;
  const bx = bn * maxIdx;
  const r0 = rx | 0;
  const g0 = gx | 0;
  const b0 = bx | 0;
  const r1 = r0 < maxIdx ? r0 + 1 : maxIdx;
  const g1 = g0 < maxIdx ? g0 + 1 : maxIdx;
  const b1 = b0 < maxIdx ? b0 + 1 : maxIdx;
  const fr = rx - r0;
  const fg = gx - g0;
  const fb = bx - b0;
  const ir = 1 - fr;
  const ig = 1 - fg;
  const ib = 1 - fb;

  const sG = N;
  const sB = N * N;
  const i000 = (b0 * sB + g0 * sG + r0) * 3;
  const i100 = (b0 * sB + g0 * sG + r1) * 3;
  const i010 = (b0 * sB + g1 * sG + r0) * 3;
  const i110 = (b0 * sB + g1 * sG + r1) * 3;
  const i001 = (b1 * sB + g0 * sG + r0) * 3;
  const i101 = (b1 * sB + g0 * sG + r1) * 3;
  const i011 = (b1 * sB + g1 * sG + r0) * 3;
  const i111 = (b1 * sB + g1 * sG + r1) * 3;

  const out = [0, 0, 0];
  for (let c = 0; c < 3; c += 1) {
    out[c] = clamp01(
      ((d[i000 + c] * ir + d[i100 + c] * fr) * ig + (d[i010 + c] * ir + d[i110 + c] * fr) * fg) * ib +
        ((d[i001 + c] * ir + d[i101 + c] * fr) * ig + (d[i011 + c] * ir + d[i111 + c] * fr) * fg) * fb,
    );
  }
  return out;
}

function luma(rgb) {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function chroma(rgb) {
  return Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
}

function toHex(rgb) {
  return (
    '#' +
    rgb
      .map((c) => Math.round(clamp01(c) * 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function analyzeLut(lut, styleCode) {
  const grays = GRAY_STOPS.map((v) => sampleTrilinear(lut, encodeProbe([v, v, v], styleCode)));
  const chromas = CHROMA_PATCHES.map((p) => ({
    inChroma: chroma(p),
    out: sampleTrilinear(lut, encodeProbe(p, styleCode)),
  }));

  const shad = [(grays[1][0] + grays[2][0]) / 2, (grays[1][1] + grays[2][1]) / 2, (grays[1][2] + grays[2][2]) / 2];
  const mid = [(grays[4][0] + grays[5][0]) / 2, (grays[4][1] + grays[5][1]) / 2, (grays[4][2] + grays[5][2]) / 2];
  const high = [(grays[6][0] + grays[7][0]) / 2, (grays[6][1] + grays[7][1]) / 2, (grays[6][2] + grays[7][2]) / 2];

  const warmShad = shad[0] - shad[2];
  const warmMid = mid[0] - mid[2];
  const warmHigh = high[0] - high[2];

  const tintShad = shad[1] - (shad[0] + shad[2]) / 2;
  const tintMid = mid[1] - (mid[0] + mid[2]) / 2;
  const tintHigh = high[1] - (high[0] + high[2]) / 2;

  let satSum = 0;
  for (const item of chromas) {
    satSum += chroma(item.out) / (item.inChroma || 1);
  }
  const sat = satSum / chromas.length;
  const contrast = luma(grays[7]) - luma(grays[1]);
  const lift = luma(grays[0]);
  const lumaMid = luma(grays[4]);
  const isMono = ['LMONO', 'LMONOD', 'LEICAMONO'].includes(styleCode) || sat < 0.08 ? 1 : 0;
  const splitTone = warmHigh - warmShad;

  const paletteProbes = [
    [0.14, 0.14, 0.14],
    [0.28, 0.44, 0.62],
    [0.50, 0.50, 0.50],
    [0.72, 0.52, 0.38],
    [0.86, 0.86, 0.86],
  ];
  const palette = paletteProbes.map((p) => toHex(sampleTrilinear(lut, encodeProbe(p, styleCode))));

  const toneIds = [];
  if (isMono === 1) {
    toneIds.push('mono');
  } else {
    if (warmMid >= 0.025 || warmHigh >= 0.035) toneIds.push('warm');
    if (warmMid <= -0.02 || warmShad <= -0.025) toneIds.push('cool');
    if (splitTone >= 0.045 && warmShad <= -0.005 && warmHigh >= 0.015) toneIds.push('teal-orange');
    if (tintShad >= 0.012 || tintMid >= 0.012) toneIds.push('film-green');
    if (sat < 0.86) toneIds.push('muted');
    if (sat > 1.08) toneIds.push('vivid');
    if (lift >= 0.075 || contrast < 0.62) toneIds.push('fade');
    if (contrast > 0.78 || lumaMid < 0.40) toneIds.push('moody');
    if (toneIds.length === 0) {
      toneIds.push(warmMid >= 0 ? 'warm' : 'cool');
    }
  }

  return {
    toneIds: toneIds.slice(0, 3),
    palette,
    vec: [
      round3(warmShad),
      round3(warmMid),
      round3(warmHigh),
      round3(tintShad),
      round3(tintMid),
      round3(tintHigh),
      round3(sat),
      round3(contrast),
      round3(lift),
      round3(lumaMid),
      isMono,
      round3(splitTone),
    ],
  };
}

async function main() {
  const data = JSON.parse(await readFile(path.join(ROOT, 'data', 'luts.json'), 'utf8'));
  const profiles = {};
  const toneCounts = Object.fromEntries(TONES.map((t) => [t.id, 0]));

  for (const lut of data.luts) {
    const zipBuf = await readFile(path.join(ROOT, lut.zip));
    const cubeText = extractCubeText(zipBuf);
    const parsed = parseCube(cubeText);
    const profile = analyzeLut(parsed, lut.styleCode);
    profiles[lut.code] = profile;
    for (const id of profile.toneIds) {
      toneCounts[id] = (toneCounts[id] || 0) + 1;
    }
  }

  const tones = TONES.map((t) => ({ ...t, count: toneCounts[t.id] || 0 }));
  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    tones,
    profiles,
  };

  await writeFile(path.join(ROOT, 'data', 'colors.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
  await writeFile(
    path.join(ROOT, 'assets', 'js', 'data', 'colors.js'),
    'window.LUT_COLORS = ' + JSON.stringify(payload) + ';\n',
    'utf8',
  );

  console.log('Color profiles built:', Object.keys(profiles).length);
  console.log('Tone counts:', JSON.stringify(toneCounts));
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
