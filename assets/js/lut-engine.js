/* Zero-dependency browser LUT & mirror engine.
 * Loaded as a classic script in the browser and evaluated in a VM by
 * scripts/test-engine.mjs. */
(function (root) {
  'use strict';

  var ARCHIVE_REPO = 'BUFF11/lumix-lab-archive';
  var ARCHIVE_BRANCH = 'main';
  var GCORE_BASE = 'https://gcore.jsdelivr.net/gh/' + ARCHIVE_REPO + '@' + ARCHIVE_BRANCH + '/';
  var JSDELIVR_BASE = 'https://cdn.jsdelivr.net/gh/' + ARCHIVE_REPO + '@' + ARCHIVE_BRANCH + '/';
  var RAW_BASE = 'https://raw.githubusercontent.com/' + ARCHIVE_REPO + '/' + ARCHIVE_BRANCH + '/';

  var ZIP_CDN_SOURCES = [
    { id: 'gcore', name: 'Gcore 加速', base: GCORE_BASE },
    { id: 'jsdelivr', name: 'jsDelivr', base: JSDELIVR_BASE },
    { id: 'raw', name: 'GitHub Raw', base: RAW_BASE },
  ];

  var zipCache = new Map();
  var lutCache = new Map();
  var sourceImageCache = new Map();

  function cleanRelPath(relPath) {
    return String(relPath || '').replace(/^\.?\//, '');
  }

  function isLocalOrigin(loc) {
    var l = loc || (typeof location !== 'undefined' ? location : null);
    if (!l) return false;
    return (
      l.protocol === 'http:' ||
      l.protocol === 'file:' ||
      l.hostname === 'localhost' ||
      l.hostname === '127.0.0.1' ||
      l.hostname === '::1'
    );
  }

  function getZipSources(zipPath, loc) {
    var path = cleanRelPath(zipPath);
    if (!path) return [];
    var local = { id: 'local', name: '本站', url: path };
    var gcore = { id: 'gcore', name: 'Gcore 加速', url: GCORE_BASE + path };
    var jsdelivr = { id: 'jsdelivr', name: 'jsDelivr', url: JSDELIVR_BASE + path };
    var raw = { id: 'raw', name: 'GitHub Raw', url: RAW_BASE + path };

    if (isLocalOrigin(loc)) {
      return [local, gcore, jsdelivr, raw];
    }
    // On HTTPS (GitHub Pages / Cloudflare Workers), Gcore is fastest and avoids
    // cdn.jsdelivr.net's 301 redirect to raw.githubusercontent.com.
    return [gcore, local, jsdelivr, raw];
  }

  function isValidZipBytes(bytes, expectedBytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 22) return false;
    if (expectedBytes && bytes.length !== expectedBytes) return false;
    return (
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04
    );
  }

  function fetchSingleAttempt(url, expectedBytes, timeoutMs, externalSignal) {
    return new Promise(function (resolve, reject) {
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var settled = false;
      var timer = setTimeout(function () {
        if (controller) {
          try { controller.abort(); } catch (e) { /* ignore */ }
        }
        fail(new Error('请求超时'));
      }, timeoutMs);

      function onExternalAbort() {
        if (controller) {
          try { controller.abort(); } catch (e) { /* ignore */ }
        }
        fail(new Error('已取消'));
      }

      if (externalSignal) {
        if (externalSignal.aborted) {
          clearTimeout(timer);
          reject(new Error('已取消'));
          return;
        }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }

      function cleanup() {
        clearTimeout(timer);
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      }

      function fail(err) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }

      function succeed(bytes) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(bytes);
      }

      fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        mode: 'cors',
        signal: controller ? controller.signal : undefined,
      })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.arrayBuffer();
        })
        .then(function (buffer) {
          var bytes = new Uint8Array(buffer);
          if (!isValidZipBytes(bytes, expectedBytes)) {
            throw new Error('文件校验未通过');
          }
          return bytes;
        })
        .then(succeed, fail);
    });
  }

  /**
   * Fetch a mirrored LUT zip using staggered hedged racing across CDN & origin.
   */
  function fetchZipBytes(zipPath, options) {
    var opts = options || {};
    var path = cleanRelPath(zipPath);
    if (!path) return Promise.reject(new Error('无效的 zip 路径'));

    if (zipCache.has(path)) {
      return Promise.resolve({ bytes: zipCache.get(path), sourceName: '本地缓存' });
    }

    var sources = getZipSources(path, opts.location);
    if (!sources.length) return Promise.reject(new Error('没有可用的下载线路'));

    var expectedBytes = Number(opts.expectedBytes) || 0;
    var onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : function () {};

    return new Promise(function (resolve, reject) {
      var settled = false;
      var activeControllers = [];
      var hedgeTimers = [];
      var completedCount = 0;
      var lastError = null;
      var launched = new Set();

      function abortAll() {
        hedgeTimers.forEach(function (t) { clearTimeout(t); });
        hedgeTimers = [];
        activeControllers.forEach(function (c) {
          if (c) {
            try { c.abort(); } catch (e) { /* ignore */ }
          }
        });
      }

      if (opts.signal) {
        if (opts.signal.aborted) {
          reject(new Error('已取消'));
          return;
        }
        opts.signal.addEventListener('abort', function () {
          if (settled) return;
          settled = true;
          abortAll();
          reject(new Error('已取消'));
        }, { once: true });
      }

      function launch(idx) {
        if (settled || idx >= sources.length || launched.has(idx)) return;
        launched.add(idx);
        var source = sources[idx];
        if (idx === 0) {
          onStatus('正在连接 ' + source.name + '…');
        } else {
          onStatus('正在并发切换备用线路（' + source.name + '）…');
        }
        var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        activeControllers.push(ctrl);

        fetchSingleAttempt(source.url, expectedBytes, 10000, ctrl ? ctrl.signal : null).then(
          function (bytes) {
            if (settled) return;
            settled = true;
            abortAll();
            zipCache.set(path, bytes);
            resolve({ bytes: bytes, sourceName: source.name });
          },
          function (err) {
            if (settled) return;
            lastError = err;
            completedCount += 1;
            // Immediately launch the next unlaunched source on failure
            for (var next = 0; next < sources.length; next += 1) {
              if (!launched.has(next)) {
                launch(next);
                break;
              }
            }
            if (completedCount >= sources.length) {
              settled = true;
              abortAll();
              reject(lastError || new Error('所有下载线路均未连上'));
            }
          }
        );
      }

      // Launch primary immediately, then stagger hedges at 1.8s and 4.5s.
      launch(0);
      if (sources.length > 1) {
        hedgeTimers.push(setTimeout(function () { launch(1); }, 1800));
      }
      if (sources.length > 2) {
        hedgeTimers.push(setTimeout(function () { launch(2); }, 4500));
      }
      if (sources.length > 3) {
        hedgeTimers.push(setTimeout(function () { launch(3); }, 6500));
      }
    });
  }

  /* ---------- Pure-JS ZIP .cube extractor ---------- */

  function findEocd(view, len) {
    var min = Math.max(0, len - 66000);
    for (var i = len - 22; i >= min; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) return i;
    }
    return -1;
  }

  function decodeBytesUtf8(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    var out = '';
    for (var i = 0; i < bytes.length; i += 1) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }

  function inflateRawBytes(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('当前浏览器版本过低，请下载 .zip 后手动解压'));
    }
    var ds = new DecompressionStream('deflate-raw');
    var writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    return new Response(ds.readable).arrayBuffer().then(function (buf) {
      return new Uint8Array(buf);
    });
  }

  function extractCubeFromZip(uint8Array) {
    var bytes = uint8Array instanceof Uint8Array ? uint8Array : new Uint8Array(uint8Array);
    if (bytes.length < 22) {
      return Promise.reject(new Error('无效的 ZIP 文件'));
    }
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var eocd = findEocd(view, bytes.length);
    if (eocd < 0) return Promise.reject(new Error('找不到 ZIP 目录'));

    var entryCount = view.getUint16(eocd + 10, true);
    var centralOffset = view.getUint32(eocd + 16, true);
    if (centralOffset >= bytes.length) return Promise.reject(new Error('ZIP 目录偏移无效'));

    var offset = centralOffset;
    var chosen = null;

    for (var i = 0; i < entryCount; i += 1) {
      if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
      var flags = view.getUint16(offset + 8, true);
      var method = view.getUint16(offset + 10, true);
      var compressedSize = view.getUint32(offset + 20, true);
      var nameLen = view.getUint16(offset + 28, true);
      var extraLen = view.getUint16(offset + 30, true);
      var commentLen = view.getUint16(offset + 32, true);
      var localOffset = view.getUint32(offset + 42, true);
      var nameStart = offset + 46;
      var nameEnd = nameStart + nameLen;
      if (nameEnd > bytes.length) break;

      var nameBytes = bytes.subarray(nameStart, nameEnd);
      var name = flags & 0x800 ? decodeBytesUtf8(nameBytes) : String.fromCharCode.apply(null, nameBytes);
      var isDir = name.slice(-1) === '/';
      if (!isDir && /\.cube$/i.test(name) && !/(^|\/)__MACOSX\//.test(name)) {
        chosen = { name: name, method: method, compressedSize: compressedSize, localOffset: localOffset };
        break;
      }
      offset = nameEnd + extraLen + commentLen;
    }

    if (!chosen) return Promise.reject(new Error('ZIP 中没有找到 .cube 文件'));
    var lh = chosen.localOffset;
    if (lh + 30 > bytes.length || view.getUint32(lh, true) !== 0x04034b50) {
      return Promise.reject(new Error('ZIP 本地文件头损坏'));
    }
    var lhNameLen = view.getUint16(lh + 26, true);
    var lhExtraLen = view.getUint16(lh + 28, true);
    var dataStart = lh + 30 + lhNameLen + lhExtraLen;
    var dataEnd = dataStart + chosen.compressedSize;
    if (dataEnd > bytes.length) return Promise.reject(new Error('ZIP 数据区越界'));

    var payload = bytes.subarray(dataStart, dataEnd);
    var baseName = chosen.name.split('/').pop() || chosen.name;

    if (chosen.method === 0) {
      var copy = new Uint8Array(payload);
      return Promise.resolve({ filename: baseName, bytes: copy, text: decodeBytesUtf8(copy) });
    }
    if (chosen.method === 8) {
      return inflateRawBytes(payload).then(function (uncompressed) {
        return { filename: baseName, bytes: uncompressed, text: decodeBytesUtf8(uncompressed) };
      });
    }
    return Promise.reject(new Error('不支持的 ZIP 压缩方式: ' + chosen.method));
  }

  /* ---------- .cube 3D LUT parser & trilinear renderer ---------- */

  function parseCube(text) {
    var lines = String(text || '').split(/\r?\n/);
    var title = '';
    var size = 0;
    var domainMin = [0, 0, 0];
    var domainMax = [1, 1, 1];
    var values = [];

    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      var hashAt = line.indexOf('#');
      if (hashAt > 0) line = line.slice(0, hashAt).trim();

      if (/^TITLE\b/i.test(line)) {
        title = line.replace(/^TITLE\s*/i, '').replace(/^["']|["']$/g, '').trim();
        continue;
      }
      if (/^LUT_3D_SIZE\b/i.test(line)) {
        size = parseInt(line.split(/\s+/)[1], 10) || 0;
        continue;
      }
      if (/^DOMAIN_MIN\b/i.test(line)) {
        var mins = line.split(/\s+/).slice(1).map(Number);
        if (mins.length >= 3) domainMin = [mins[0], mins[1], mins[2]];
        continue;
      }
      if (/^DOMAIN_MAX\b/i.test(line)) {
        var maxs = line.split(/\s+/).slice(1).map(Number);
        if (maxs.length >= 3) domainMax = [maxs[0], maxs[1], maxs[2]];
        continue;
      }
      if (/^[A-Z_]+/i.test(line)) {
        // Ignore other metadata keywords (e.g. LUT_1D_SIZE, LUT_3D_INPUT_RANGE)
        continue;
      }
      var parts = line.split(/\s+/);
      if (parts.length >= 3) {
        var r = Number(parts[0]);
        var g = Number(parts[1]);
        var b = Number(parts[2]);
        if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
          values.push(r, g, b);
        }
      }
    }

    if (size < 2) throw new Error('无效的 .cube LUT_3D_SIZE');
    var expected = size * size * size * 3;
    if (values.length < expected) {
      throw new Error('.cube 数据行数不足 (' + (values.length / 3) + '/' + (expected / 3) + ')');
    }

    return {
      title: title,
      size: size,
      domainMin: domainMin,
      domainMax: domainMax,
      data: new Float32Array(values.slice(0, expected)),
    };
  }

  function loadLut3d(code, zipPath, expectedBytes, onStatus) {
    if (lutCache.has(code)) {
      return Promise.resolve(lutCache.get(code));
    }
    return fetchZipBytes(zipPath, { expectedBytes: expectedBytes, onStatus: onStatus })
      .then(function (res) { return extractCubeFromZip(res.bytes); })
      .then(function (cube) {
        var parsed = parseCube(cube.text);
        parsed.filename = cube.filename;
        lutCache.set(code, parsed);
        return parsed;
      });
  }

  function sampleTrilinear(lut, rIn, gIn, bIn) {
    var N = lut.size;
    var d = lut.data;
    var min = lut.domainMin;
    var max = lut.domainMax;
    var maxIdx = N - 1;

    var rn = (rIn - min[0]) / (max[0] - min[0] || 1);
    var gn = (gIn - min[1]) / (max[1] - min[1] || 1);
    var bn = (bIn - min[2]) / (max[2] - min[2] || 1);

    if (rn < 0) rn = 0; else if (rn > 1) rn = 1;
    if (gn < 0) gn = 0; else if (gn > 1) gn = 1;
    if (bn < 0) bn = 0; else if (bn > 1) bn = 1;

    var rx = rn * maxIdx;
    var gx = gn * maxIdx;
    var bx = bn * maxIdx;

    var r0 = rx | 0;
    var g0 = gx | 0;
    var b0 = bx | 0;
    var r1 = r0 < maxIdx ? r0 + 1 : maxIdx;
    var g1 = g0 < maxIdx ? g0 + 1 : maxIdx;
    var b1 = b0 < maxIdx ? b0 + 1 : maxIdx;

    var fr = rx - r0;
    var fg = gx - g0;
    var fb = bx - b0;

    var strideG = N;
    var strideB = N * N;

    var i000 = (b0 * strideB + g0 * strideG + r0) * 3;
    var i100 = (b0 * strideB + g0 * strideG + r1) * 3;
    var i010 = (b0 * strideB + g1 * strideG + r0) * 3;
    var i110 = (b0 * strideB + g1 * strideG + r1) * 3;
    var i001 = (b1 * strideB + g0 * strideG + r0) * 3;
    var i101 = (b1 * strideB + g0 * strideG + r1) * 3;
    var i011 = (b1 * strideB + g1 * strideG + r0) * 3;
    var i111 = (b1 * strideB + g1 * strideG + r1) * 3;

    var ir = 1 - fr;
    var ig = 1 - fg;
    var ib = 1 - fb;

    var c00_0 = d[i000] * ir + d[i100] * fr;
    var c10_0 = d[i010] * ir + d[i110] * fr;
    var c01_0 = d[i001] * ir + d[i101] * fr;
    var c11_0 = d[i011] * ir + d[i111] * fr;
    var rOut = (c00_0 * ig + c10_0 * fg) * ib + (c01_0 * ig + c11_0 * fg) * fb;

    var c00_1 = d[i000 + 1] * ir + d[i100 + 1] * fr;
    var c10_1 = d[i010 + 1] * ir + d[i110 + 1] * fr;
    var c01_1 = d[i001 + 1] * ir + d[i101 + 1] * fr;
    var c11_1 = d[i011 + 1] * ir + d[i111 + 1] * fr;
    var gOut = (c00_1 * ig + c10_1 * fg) * ib + (c01_1 * ig + c11_1 * fg) * fb;

    var c00_2 = d[i000 + 2] * ir + d[i100 + 2] * fr;
    var c10_2 = d[i010 + 2] * ir + d[i110 + 2] * fr;
    var c01_2 = d[i001 + 2] * ir + d[i101 + 2] * fr;
    var c11_2 = d[i011 + 2] * ir + d[i111 + 2] * fr;
    var bOut = (c00_2 * ig + c10_2 * fg) * ib + (c01_2 * ig + c11_2 * fg) * fb;

    return [rOut, gOut, bOut];
  }

  function applyLutToRgba(srcBytes, dstBytes, lut3d, intensity) {
    var k = intensity == null ? 1 : Math.max(0, Math.min(1, intensity));
    var N = lut3d.size;
    var d = lut3d.data;
    var min = lut3d.domainMin;
    var max = lut3d.domainMax;
    var maxIdx = N - 1;
    var spanR = max[0] - min[0] || 1;
    var spanG = max[1] - min[1] || 1;
    var spanB = max[2] - min[2] || 1;
    var strideG = N;
    var strideB = N * N;
    var inv255 = 1 / 255;

    for (var p = 0; p < srcBytes.length; p += 4) {
      var r0f = srcBytes[p] * inv255;
      var g0f = srcBytes[p + 1] * inv255;
      var b0f = srcBytes[p + 2] * inv255;

      var rn = (r0f - min[0]) / spanR;
      var gn = (g0f - min[1]) / spanG;
      var bn = (b0f - min[2]) / spanB;
      if (rn < 0) rn = 0; else if (rn > 1) rn = 1;
      if (gn < 0) gn = 0; else if (gn > 1) gn = 1;
      if (bn < 0) bn = 0; else if (bn > 1) bn = 1;

      var rx = rn * maxIdx;
      var gx = gn * maxIdx;
      var bx = bn * maxIdx;

      var r0 = rx | 0;
      var g0 = gx | 0;
      var b0 = bx | 0;
      var r1 = r0 < maxIdx ? r0 + 1 : maxIdx;
      var g1 = g0 < maxIdx ? g0 + 1 : maxIdx;
      var b1 = b0 < maxIdx ? b0 + 1 : maxIdx;

      var fr = rx - r0;
      var fg = gx - g0;
      var fb = bx - b0;
      var ir = 1 - fr;
      var ig = 1 - fg;
      var ib = 1 - fb;

      var i000 = (b0 * strideB + g0 * strideG + r0) * 3;
      var i100 = (b0 * strideB + g0 * strideG + r1) * 3;
      var i010 = (b0 * strideB + g1 * strideG + r0) * 3;
      var i110 = (b0 * strideB + g1 * strideG + r1) * 3;
      var i001 = (b1 * strideB + g0 * strideG + r0) * 3;
      var i101 = (b1 * strideB + g0 * strideG + r1) * 3;
      var i011 = (b1 * strideB + g1 * strideG + r0) * 3;
      var i111 = (b1 * strideB + g1 * strideG + r1) * 3;

      var rOut = ((d[i000] * ir + d[i100] * fr) * ig + (d[i010] * ir + d[i110] * fr) * fg) * ib +
                 ((d[i001] * ir + d[i101] * fr) * ig + (d[i011] * ir + d[i111] * fr) * fg) * fb;
      var gOut = ((d[i000 + 1] * ir + d[i100 + 1] * fr) * ig + (d[i010 + 1] * ir + d[i110 + 1] * fr) * fg) * ib +
                 ((d[i001 + 1] * ir + d[i101 + 1] * fr) * ig + (d[i011 + 1] * ir + d[i111 + 1] * fr) * fg) * fb;
      var bOut = ((d[i000 + 2] * ir + d[i100 + 2] * fr) * ig + (d[i010 + 2] * ir + d[i110 + 2] * fr) * fg) * ib +
                 ((d[i001 + 2] * ir + d[i101 + 2] * fr) * ig + (d[i011 + 2] * ir + d[i111 + 2] * fr) * fg) * fb;

      var rFinal = (r0f + (rOut - r0f) * k) * 255;
      var gFinal = (g0f + (gOut - g0f) * k) * 255;
      var bFinal = (b0f + (bOut - b0f) * k) * 255;

      dstBytes[p] = rFinal < 0 ? 0 : rFinal > 255 ? 255 : (rFinal + 0.5) | 0;
      dstBytes[p + 1] = gFinal < 0 ? 0 : gFinal > 255 ? 255 : (gFinal + 0.5) | 0;
      dstBytes[p + 2] = bFinal < 0 ? 0 : bFinal > 255 ? 255 : (bFinal + 0.5) | 0;
      dstBytes[p + 3] = srcBytes[p + 3];
    }
  }

  function applyDualLutToRgba(srcBytes, dstBytes, lut1, intensity1, lut2, intensity2) {
    var k1 = intensity1 == null ? 1 : Math.max(0, Math.min(1, intensity1));
    var k2 = intensity2 == null ? 1 : Math.max(0, Math.min(1, intensity2));
    var inv255 = 1 / 255;

    var N1 = lut1.size, d1 = lut1.data, min1 = lut1.domainMin, max1 = lut1.domainMax, maxIdx1 = N1 - 1;
    var spanR1 = max1[0] - min1[0] || 1, spanG1 = max1[1] - min1[1] || 1, spanB1 = max1[2] - min1[2] || 1;
    var sG1 = N1, sB1 = N1 * N1;

    var N2 = lut2.size, d2 = lut2.data, min2 = lut2.domainMin, max2 = lut2.domainMax, maxIdx2 = N2 - 1;
    var spanR2 = max2[0] - min2[0] || 1, spanG2 = max2[1] - min2[1] || 1, spanB2 = max2[2] - min2[2] || 1;
    var sG2 = N2, sB2 = N2 * N2;

    for (var p = 0; p < srcBytes.length; p += 4) {
      var r0f = srcBytes[p] * inv255;
      var g0f = srcBytes[p + 1] * inv255;
      var b0f = srcBytes[p + 2] * inv255;

      // Pass 1: LUT1
      var rn = (r0f - min1[0]) / spanR1;
      var gn = (g0f - min1[1]) / spanG1;
      var bn = (b0f - min1[2]) / spanB1;
      if (rn < 0) rn = 0; else if (rn > 1) rn = 1;
      if (gn < 0) gn = 0; else if (gn > 1) gn = 1;
      if (bn < 0) bn = 0; else if (bn > 1) bn = 1;

      var rx = rn * maxIdx1, gx = gn * maxIdx1, bx = bn * maxIdx1;
      var r0 = rx | 0, g0 = gx | 0, b0 = bx | 0;
      var r1 = r0 < maxIdx1 ? r0 + 1 : maxIdx1;
      var g1 = g0 < maxIdx1 ? g0 + 1 : maxIdx1;
      var b1 = b0 < maxIdx1 ? b0 + 1 : maxIdx1;
      var fr = rx - r0, fg = gx - g0, fb = bx - b0;
      var ir = 1 - fr, ig = 1 - fg, ib = 1 - fb;

      var i000 = (b0 * sB1 + g0 * sG1 + r0) * 3, i100 = (b0 * sB1 + g0 * sG1 + r1) * 3;
      var i010 = (b0 * sB1 + g1 * sG1 + r0) * 3, i110 = (b0 * sB1 + g1 * sG1 + r1) * 3;
      var i001 = (b1 * sB1 + g0 * sG1 + r0) * 3, i101 = (b1 * sB1 + g0 * sG1 + r1) * 3;
      var i011 = (b1 * sB1 + g1 * sG1 + r0) * 3, i111 = (b1 * sB1 + g1 * sG1 + r1) * 3;

      var rOut1 = ((d1[i000] * ir + d1[i100] * fr) * ig + (d1[i010] * ir + d1[i110] * fr) * fg) * ib +
                  ((d1[i001] * ir + d1[i101] * fr) * ig + (d1[i011] * ir + d1[i111] * fr) * fg) * fb;
      var gOut1 = ((d1[i000 + 1] * ir + d1[i100 + 1] * fr) * ig + (d1[i010 + 1] * ir + d1[i110 + 1] * fr) * fg) * ib +
                  ((d1[i001 + 1] * ir + d1[i101 + 1] * fr) * ig + (d1[i011 + 1] * ir + d1[i111 + 1] * fr) * fg) * fb;
      var bOut1 = ((d1[i000 + 2] * ir + d1[i100 + 2] * fr) * ig + (d1[i010 + 2] * ir + d1[i110 + 2] * fr) * fg) * ib +
                  ((d1[i001 + 2] * ir + d1[i101 + 2] * fr) * ig + (d1[i011 + 2] * ir + d1[i111 + 2] * fr) * fg) * fb;

      var rMid = r0f + (rOut1 - r0f) * k1;
      var gMid = g0f + (gOut1 - g0f) * k1;
      var bMid = b0f + (bOut1 - b0f) * k1;

      // Pass 2: LUT2
      rn = (rMid - min2[0]) / spanR2;
      gn = (gMid - min2[1]) / spanG2;
      bn = (bMid - min2[2]) / spanB2;
      if (rn < 0) rn = 0; else if (rn > 1) rn = 1;
      if (gn < 0) gn = 0; else if (gn > 1) gn = 1;
      if (bn < 0) bn = 0; else if (bn > 1) bn = 1;

      rx = rn * maxIdx2; gx = gn * maxIdx2; bx = bn * maxIdx2;
      r0 = rx | 0; g0 = gx | 0; b0 = bx | 0;
      r1 = r0 < maxIdx2 ? r0 + 1 : maxIdx2;
      g1 = g0 < maxIdx2 ? g0 + 1 : maxIdx2;
      b1 = b0 < maxIdx2 ? b0 + 1 : maxIdx2;
      fr = rx - r0; fg = gx - g0; fb = bx - b0;
      ir = 1 - fr; ig = 1 - fg; ib = 1 - fb;

      i000 = (b0 * sB2 + g0 * sG2 + r0) * 3; i100 = (b0 * sB2 + g0 * sG2 + r1) * 3;
      i010 = (b0 * sB2 + g1 * sG2 + r0) * 3; i110 = (b0 * sB2 + g1 * sG2 + r1) * 3;
      i001 = (b1 * sB2 + g0 * sG2 + r0) * 3; i101 = (b1 * sB2 + g0 * sG2 + r1) * 3;
      i011 = (b1 * sB2 + g1 * sG2 + r0) * 3; i111 = (b1 * sB2 + g1 * sG2 + r1) * 3;

      var rOut2 = ((d2[i000] * ir + d2[i100] * fr) * ig + (d2[i010] * ir + d2[i110] * fr) * fg) * ib +
                  ((d2[i001] * ir + d2[i101] * fr) * ig + (d2[i011] * ir + d2[i111] * fr) * fg) * fb;
      var gOut2 = ((d2[i000 + 1] * ir + d2[i100 + 1] * fr) * ig + (d2[i010 + 1] * ir + d2[i110 + 1] * fr) * fg) * ib +
                  ((d2[i001 + 1] * ir + d2[i101 + 1] * fr) * ig + (d2[i011 + 1] * ir + d2[i111 + 1] * fr) * fg) * fb;
      var bOut2 = ((d2[i000 + 2] * ir + d2[i100 + 2] * fr) * ig + (d2[i010 + 2] * ir + d2[i110 + 2] * fr) * fg) * ib +
                  ((d2[i001 + 2] * ir + d2[i101 + 2] * fr) * ig + (d2[i011 + 2] * ir + d2[i111 + 2] * fr) * fg) * fb;

      var rFinal = (rMid + (rOut2 - rMid) * k2) * 255;
      var gFinal = (gMid + (gOut2 - gMid) * k2) * 255;
      var bFinal = (bMid + (bOut2 - bMid) * k2) * 255;

      dstBytes[p] = rFinal < 0 ? 0 : rFinal > 255 ? 255 : (rFinal + 0.5) | 0;
      dstBytes[p + 1] = gFinal < 0 ? 0 : gFinal > 255 ? 255 : (gFinal + 0.5) | 0;
      dstBytes[p + 2] = bFinal < 0 ? 0 : bFinal > 255 ? 255 : (bFinal + 0.5) | 0;
      dstBytes[p + 3] = srcBytes[p + 3];
    }
  }

  function getScaledDimensions(width, height, maxEdge) {
    if (!maxEdge || (width <= maxEdge && height <= maxEdge)) {
      return { width: width, height: height };
    }
    if (width >= height) {
      return { width: maxEdge, height: Math.max(1, Math.round((height / width) * maxEdge)) };
    }
    return { width: Math.max(1, Math.round((width / height) * maxEdge)), height: maxEdge };
  }

  function getCachedSourceImageData(sourceImg, width, height) {
    var key = (sourceImg.src || '') + ':' + width + 'x' + height;
    if (sourceImageCache.has(key)) return sourceImageCache.get(key);
    var offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    var octx = offscreen.getContext('2d', { willReadFrequently: true });
    octx.drawImage(sourceImg, 0, 0, width, height);
    var imgData = octx.getImageData(0, 0, width, height);
    if (sourceImageCache.size > 8) sourceImageCache.clear();
    sourceImageCache.set(key, imgData);
    return imgData;
  }

  function applyLutToCanvas(sourceImg, lut3d, canvas, options) {
    var opts = options || {};
    var maxEdge = opts.maxEdge === 0 ? 0 : (opts.maxEdge || 1280);
    var intensity = opts.intensity == null ? 1 : opts.intensity;
    var dims = getScaledDimensions(
      sourceImg.naturalWidth || sourceImg.width,
      sourceImg.naturalHeight || sourceImg.height,
      maxEdge
    );
    if (canvas.width !== dims.width) canvas.width = dims.width;
    if (canvas.height !== dims.height) canvas.height = dims.height;

    var ctx = canvas.getContext('2d');
    var srcData = getCachedSourceImageData(sourceImg, dims.width, dims.height);
    var outData = ctx.createImageData(dims.width, dims.height);
    applyLutToRgba(srcData.data, outData.data, lut3d, intensity);
    ctx.putImageData(outData, 0, 0);
    return dims;
  }

  function applyLayersToCanvas(sourceImg, layers, canvas, options) {
    var valid = (layers || []).filter(function (item) { return item && item.lut; });
    if (!valid.length) return null;
    var opts = options || {};
    var maxEdge = opts.maxEdge === 0 ? 0 : (opts.maxEdge || 1280);
    var dims = getScaledDimensions(
      sourceImg.naturalWidth || sourceImg.width,
      sourceImg.naturalHeight || sourceImg.height,
      maxEdge
    );
    if (canvas.width !== dims.width) canvas.width = dims.width;
    if (canvas.height !== dims.height) canvas.height = dims.height;

    var ctx = canvas.getContext('2d');
    var srcData = getCachedSourceImageData(sourceImg, dims.width, dims.height);
    var outData = ctx.createImageData(dims.width, dims.height);
    if (valid.length === 1) {
      applyLutToRgba(srcData.data, outData.data, valid[0].lut, valid[0].intensity);
    } else {
      applyDualLutToRgba(srcData.data, outData.data, valid[0].lut, valid[0].intensity, valid[1].lut, valid[1].intensity);
    }
    ctx.putImageData(outData, 0, 0);
    return dims;
  }

  function exportGradedBlob(sourceImg, lutOrLayers, intensity, quality) {
    return new Promise(function (resolve, reject) {
      var canvas = document.createElement('canvas');
      if (Array.isArray(lutOrLayers)) {
        applyLayersToCanvas(sourceImg, lutOrLayers, canvas, { maxEdge: 0 });
      } else {
        applyLutToCanvas(sourceImg, lutOrLayers, canvas, { intensity: intensity, maxEdge: 0 });
      }
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('导出图片失败'));
        }, 'image/jpeg', quality || 0.92);
      } else {
        reject(new Error('当前浏览器不支持导出图片'));
      }
    });
  }

  /* ---------- Reference-Image Color Analyzer & Matcher ---------- */

  function rgbToHex(r, g, b) {
    var clamp = function (v) { return Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0'); };
    return '#' + clamp(r) + clamp(g) + clamp(b);
  }

  function analyzeImageColors(imgOrCanvas) {
    var size = 96;
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgOrCanvas, 0, 0, size, size);
    var data = ctx.getImageData(0, 0, size, size).data;

    var pixels = [];
    var shadSum = [0, 0, 0, 0];
    var midSum = [0, 0, 0, 0];
    var highSum = [0, 0, 0, 0];
    var satSum = 0;

    for (var i = 0; i < data.length; i += 4) {
      var r = data[i] / 255;
      var g = data[i + 1] / 255;
      var b = data[i + 2] / 255;
      var y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      var mx = Math.max(r, g, b);
      var mn = Math.min(r, g, b);
      var ch = mx - mn;
      satSum += ch;
      pixels.push({ r: r, g: g, b: b, y: y, ch: ch });

      if (y < 0.30) {
        shadSum[0] += r; shadSum[1] += g; shadSum[2] += b; shadSum[3] += 1;
      } else if (y <= 0.70) {
        midSum[0] += r; midSum[1] += g; midSum[2] += b; midSum[3] += 1;
      } else {
        highSum[0] += r; highSum[1] += g; highSum[2] += b; highSum[3] += 1;
      }
    }

    var n = pixels.length || 1;
    var shad = shadSum[3] ? [shadSum[0] / shadSum[3], shadSum[1] / shadSum[3], shadSum[2] / shadSum[3]] : [0.15, 0.15, 0.15];
    var mid = midSum[3] ? [midSum[0] / midSum[3], midSum[1] / midSum[3], midSum[2] / midSum[3]] : [0.48, 0.48, 0.48];
    var high = highSum[3] ? [highSum[0] / highSum[3], highSum[1] / highSum[3], highSum[2] / highSum[3]] : [0.82, 0.82, 0.82];

    var sortedY = pixels.map(function (p) { return p.y; }).sort(function (a, b) { return a - b; });
    var lift = sortedY[Math.floor(n * 0.05)] || 0;
    var p10 = sortedY[Math.floor(n * 0.10)] || 0;
    var p90 = sortedY[Math.floor(n * 0.90)] || 1;
    var lumaMid = sortedY[Math.floor(n * 0.50)] || 0.5;
    var contrast = Math.max(0.1, p90 - p10);

    var avgChroma = satSum / n;
    var sat = Math.max(0, Math.min(1.6, avgChroma * 4.2));
    var isMono = avgChroma < 0.045 ? 1 : 0;

    var warmShad = shad[0] - shad[2];
    var warmMid = mid[0] - mid[2];
    var warmHigh = high[0] - high[2];
    var tintShad = shad[1] - (shad[0] + shad[2]) / 2;
    var tintMid = mid[1] - (mid[0] + mid[2]) / 2;
    var tintHigh = high[1] - (high[0] + high[2]) / 2;
    var splitTone = warmHigh - warmShad;

    // Pick 2 representative chromatic swatches (coolest & warmest) + shadow/mid/high
    var sortedByWarm = pixels.filter(function (p) { return p.ch > 0.06; }).sort(function (a, b) { return (a.r - a.b) - (b.r - b.b); });
    var coolPick = sortedByWarm.length ? sortedByWarm[Math.floor(sortedByWarm.length * 0.15)] : mid;
    var warmPick = sortedByWarm.length ? sortedByWarm[Math.floor(sortedByWarm.length * 0.85)] : mid;

    var palette = [
      rgbToHex(shad[0], shad[1], shad[2]),
      rgbToHex(coolPick.r != null ? coolPick.r : coolPick[0], coolPick.g != null ? coolPick.g : coolPick[1], coolPick.b != null ? coolPick.b : coolPick[2]),
      rgbToHex(mid[0], mid[1], mid[2]),
      rgbToHex(warmPick.r != null ? warmPick.r : warmPick[0], warmPick.g != null ? warmPick.g : warmPick[1], warmPick.b != null ? warmPick.b : warmPick[2]),
      rgbToHex(high[0], high[1], high[2]),
    ];

    var summary = [];
    if (isMono) summary.push('黑白单色');
    else {
      if (warmMid > 0.03) summary.push('整体偏暖');
      else if (warmMid < -0.025) summary.push('整体偏冷');
      if (splitTone > 0.05) summary.push('冷暖分离');
      if (sat > 1.08) summary.push('高饱和');
      else if (sat < 0.78) summary.push('低饱和清淡');
    }
    if (lift > 0.08 || contrast < 0.58) summary.push('柔和褪色');
    else if (contrast > 0.76) summary.push('高反差');
    if (!summary.length) summary.push('色彩均衡');

    return {
      vec: [warmShad, warmMid, warmHigh, tintShad, tintMid, tintHigh, sat, contrast, lift, lumaMid, isMono, splitTone],
      palette: palette,
      summary: summary,
    };
  }

  function buildMatchReasons(refVec, lutVec) {
    var reasons = [];
    if (refVec[10] === 1 && lutVec[10] === 1) {
      reasons.push('纯粹黑白');
      if (Math.abs(refVec[7] - lutVec[7]) < 0.14) reasons.push('反差接近');
      return reasons;
    }
    if (lutVec[0] <= -0.02 && refVec[0] <= -0.01) reasons.push('阴影冷青');
    else if (lutVec[0] >= 0.02 && refVec[0] >= 0.01) reasons.push('阴影暖调');
    if (lutVec[2] >= 0.025 && refVec[2] >= 0.015) reasons.push('高光暖金');
    else if (lutVec[2] <= -0.02 && refVec[2] <= -0.01) reasons.push('高光清冷');
    if (lutVec[11] >= 0.045 && refVec[11] >= 0.03) reasons.push('青橘分离');
    if (lutVec[3] >= 0.012 && refVec[3] >= 0.005) reasons.push('胶片绿感');
    if (lutVec[8] >= 0.075 && refVec[8] >= 0.06) reasons.push('暗部褪色');
    if (Math.abs(lutVec[6] - refVec[6]) < 0.18) reasons.push(lutVec[6] > 1.05 ? '饱满鲜明' : '饱和度相近');
    if (Math.abs(lutVec[7] - refVec[7]) < 0.12) reasons.push('反差接近');
    if (!reasons.length) reasons.push('整体色彩倾向相近');
    return reasons.slice(0, 3);
  }

  function matchLutsByColorVec(refVec, profilesMap, luts, limit) {
    var weights = [2.2, 2.5, 2.2, 1.5, 1.5, 1.2, 0.85, 1.0, 1.4, 0.7, 0, 1.8];
    var scored = [];
    for (var i = 0; i < luts.length; i += 1) {
      var lut = luts[i];
      var profile = profilesMap[lut.code];
      if (!profile || !profile.vec) continue;
      var v = profile.vec;
      if (refVec[10] !== v[10]) {
        // Strong gate between mono and color
        var monoDist = 1.6 + Math.abs(refVec[7] - v[7]);
        scored.push({
          lut: lut,
          profile: profile,
          dist: monoDist,
          score: Math.max(15, Math.round(100 * Math.exp(-monoDist * 1.4))),
          reasons: buildMatchReasons(refVec, v),
        });
        continue;
      }
      var sumSq = 0;
      for (var j = 0; j < 12; j += 1) {
        if (j === 10) continue;
        var diff = (refVec[j] || 0) - (v[j] || 0);
        sumSq += weights[j] * diff * diff;
      }
      var dist = Math.sqrt(sumSq);
      var score = Math.max(35, Math.min(99, Math.round(100 * Math.exp(-dist * 1.15))));
      scored.push({
        lut: lut,
        profile: profile,
        dist: dist,
        score: score,
        reasons: buildMatchReasons(refVec, v),
      });
    }
    scored.sort(function (a, b) {
      return a.dist - b.dist || b.lut.downloads - a.lut.downloads;
    });
    return scored.slice(0, limit || 8);
  }

  /* ---------- Reliable Blob Download ---------- */

  function isInAppBrowser() {
    if (typeof navigator === 'undefined') return false;
    return /MicroMessenger|QQ\//i.test(navigator.userAgent || '');
  }

  function triggerBlobDownload(blob, filename) {
    var inApp = isInAppBrowser();
    if (typeof URL === 'undefined' || !URL.createObjectURL || typeof document === 'undefined') {
      return { ok: false, inAppBrowser: inApp };
    }
    var url = URL.createObjectURL(blob);
    try {
      var link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      URL.revokeObjectURL(url);
      return { ok: false, inAppBrowser: inApp };
    }
    setTimeout(function () { URL.revokeObjectURL(url); }, 90000);
    return { ok: true, inAppBrowser: inApp };
  }

  root.LUTEngine = {
    ARCHIVE_REPO: ARCHIVE_REPO,
    ARCHIVE_BRANCH: ARCHIVE_BRANCH,
    GCORE_BASE: GCORE_BASE,
    ZIP_CDN_SOURCES: ZIP_CDN_SOURCES,
    getZipSources: getZipSources,
    fetchZipBytes: fetchZipBytes,
    extractCubeFromZip: extractCubeFromZip,
    parseCube: parseCube,
    loadLut3d: loadLut3d,
    sampleTrilinear: sampleTrilinear,
    applyLutToRgba: applyLutToRgba,
    applyDualLutToRgba: applyDualLutToRgba,
    applyLutToCanvas: applyLutToCanvas,
    applyLayersToCanvas: applyLayersToCanvas,
    exportGradedBlob: exportGradedBlob,
    analyzeImageColors: analyzeImageColors,
    matchLutsByColorVec: matchLutsByColorVec,
    isInAppBrowser: isInAppBrowser,
    triggerBlobDownload: triggerBlobDownload,
  };
})(window);
