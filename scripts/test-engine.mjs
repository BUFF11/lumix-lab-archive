import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const code = await readFile(new URL('../assets/js/lut-engine.js', import.meta.url), 'utf8');
const context = vm.createContext({
  window: {},
  console,
  TextDecoder,
  DecompressionStream,
  Response,
  Uint8Array,
  Float32Array,
  DataView,
  Map,
  Set,
  Promise,
  setTimeout,
  clearTimeout,
});
vm.runInContext(code, context);
const E = context.window.LUTEngine;

assert.ok(E, 'LUTEngine should attach to window');

// 1. Mirror ordering
const httpsSources = E.getZipSources('downloads/lut_0166.zip', {
  protocol: 'https:',
  hostname: 'buff11.github.io',
});
assert.equal(httpsSources[0].id, 'gcore', 'gcore should be first on https');
assert.equal(httpsSources[1].id, 'local', 'local should be second on https');

const httpSources = E.getZipSources('downloads/lut_0166.zip', {
  protocol: 'http:',
  hostname: '127.0.0.1',
});
assert.equal(httpSources[0].id, 'local', 'local should be first on http');
assert.equal(httpSources[1].id, 'gcore', 'gcore should be second on http');

// 2. Real ZIP .cube extraction + parsing
const zipBuf = await readFile(new URL('../downloads/lut_0166.zip', import.meta.url));
const extracted = await E.extractCubeFromZip(new Uint8Array(zipBuf));
assert.equal(extracted.filename, 'Kitaura by rossandhisjpegs.cube');
assert.ok(extracted.text.includes('LUT_3D_SIZE 33'), 'should contain LUT_3D_SIZE 33');

const parsed = E.parseCube(extracted.text);
assert.equal(parsed.size, 33);
assert.equal(parsed.data.length, 33 * 33 * 33 * 3);

// 3. Trilinear lookup & intensity blending
const sample = E.sampleTrilinear(parsed, 0.5, 0.5, 0.5);
assert.equal(sample.length, 3);
sample.forEach((v) => {
  assert.ok(v >= 0 && v <= 1, `output channel ${v} out of range`);
});

const srcRgba = new Uint8Array([120, 80, 200, 255, 10, 240, 30, 255]);
const dstZero = new Uint8Array(8);
E.applyLutToRgba(srcRgba, dstZero, parsed, 0);
assert.deepEqual(Array.from(dstZero), Array.from(srcRgba), 'intensity 0 should match original pixels');

const dstFull = new Uint8Array(8);
E.applyLutToRgba(srcRgba, dstFull, parsed, 1);
assert.equal(dstFull[3], 255);
assert.equal(dstFull[7], 255);

// 4. Dual-LUT stacking
const dstDualZero2 = new Uint8Array(8);
E.applyDualLutToRgba(srcRgba, dstDualZero2, parsed, 1, parsed, 0);
assert.deepEqual(Array.from(dstDualZero2), Array.from(dstFull), 'dual LUT with intensity2=0 should match single LUT');

const dstDualBoth = new Uint8Array(8);
E.applyDualLutToRgba(srcRgba, dstDualBoth, parsed, 0.7, parsed, 0.4);
assert.equal(dstDualBoth[3], 255);

// 5. Color-profile matching against generated data/colors.json
const colors = JSON.parse(await readFile(new URL('../data/colors.json', import.meta.url), 'utf8'));
const lutsData = JSON.parse(await readFile(new URL('../data/luts.json', import.meta.url), 'utf8'));
assert.equal(Object.keys(colors.profiles).length, 210);

const monoVec = [0, 0, 0, 0, 0, 0, 0, 0.8, 0.03, 0.45, 1, 0];
const monoMatches = E.matchLutsByColorVec(monoVec, colors.profiles, lutsData.luts, 8);
assert.equal(monoMatches.length, 8);
assert.equal(monoMatches[0].profile.vec[10], 1, 'top match for B&W vector must be monochrome');

const warmVec = [0.03, 0.06, 0.08, 0, 0, 0, 1.0, 0.68, 0.05, 0.48, 0, 0.05];
const warmMatches = E.matchLutsByColorVec(warmVec, colors.profiles, lutsData.luts, 8);
assert.equal(warmMatches.length, 8);
assert.ok(warmMatches[0].score >= warmMatches[7].score, 'matches should be sorted descending by score');
assert.ok(warmMatches[0].reasons.length >= 1, 'matches should include reasons');

console.log('engine tests passed');
