import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, rename, stat, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';

export const API_BASE = 'https://lumix-base.jpn.panasonic.com';
export const API_ROOT = `${API_BASE}/lutapi/v2/`;

const API_HEADERS = {
  'lutapp-api-key': '111',
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'User-Agent': 'LUMIXLab/3.1.0',
};

let nextApiSlot = 0;

async function throttle(ms) {
  const now = Date.now();
  const wait = Math.max(0, nextApiSlot - now);
  nextApiSlot = Math.max(now, nextApiSlot) + ms;
  if (wait > 0) await sleep(wait);
}

/**
 * POST to the LUMIX Lab API. Serialises requests through an 800 ms gate by
 * default, retries transient failures with exponential backoff, and returns
 * parsed JSON or a Buffer for zip responses.
 */
export async function apiPost(endpoint, body, options = {}) {
  const {
    accept = 'application/json',
    retries = 4,
    throttleMs = 800,
    timeoutMs = 90_000,
  } = options;

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    await throttle(throttleMs);
    try {
      const response = await fetch(API_ROOT + endpoint, {
        method: 'POST',
        headers: { ...API_HEADERS, Accept: accept },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        const error = new Error(
          `HTTP ${response.status} ${response.statusText} for ${endpoint}${
            detail ? ` — ${detail.slice(0, 300)}` : ''
          }`,
        );
        error.status = response.status;
        throw error;
      }

      if (accept === 'application/zip') {
        return Buffer.from(await response.arrayBuffer());
      }

      const text = await response.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Invalid JSON for ${endpoint}: ${text.slice(0, 200)}`);
      }
      if (data && data.Error) {
        throw new Error(`API error for ${endpoint}: ${JSON.stringify(data.Error)}`);
      }
      return data;
    } catch (error) {
      lastError = error;
      const status = error.status;
      const retryable =
        !status || status === 408 || status === 425 || status === 429 || status >= 500;
      if (!retryable || attempt === retries) break;
      const wait = 3000 * 2 ** attempt;
      console.warn(
        `[api] retry ${attempt + 1}/${retries} ${endpoint}: ${error.message}; waiting ${wait}ms`,
      );
      await sleep(wait);
    }
  }
  throw lastError;
}

/** Fetch every page of a filter query. */
export async function fetchFilter({ genre, country, limit = 100 } = {}) {
  const all = [];
  let offset = 0;
  for (;;) {
    const body = {
      language: 'zh-CN',
      limit: String(limit),
      offset: String(offset),
      order: { key: 'created', order: 'desc' },
    };
    if (genre) body.genre_code = genre;
    if (country) body.countries = [country];

    const data = await apiPost('community/luts/filter', body);
    const items = Array.isArray(data?.filter) ? data.filter : [];
    all.push(...items);
    if (items.length < limit) break;
    offset += limit;
    if (offset > 5000) break;
  }
  return dedupeByCode(all);
}

export async function fetchDetail(code) {
  return apiPost('community/lut', { code, language: 'zh-CN' });
}

export async function fetchTop(limit = 10) {
  return apiPost('community/luts/top', { limit, language: 'zh-CN' });
}

export async function fetchCountries() {
  return apiPost('community/creators/countries', { language: 'zh-CN' });
}

export async function fetchGenres() {
  return apiPost('community/genres', { language: 'zh-CN' });
}

export function dedupeByCode(items) {
  const map = new Map();
  for (const item of items) {
    if (!item?.code) continue;
    map.set(item.code, { ...(map.get(item.code) || {}), ...item });
  }
  return [...map.values()];
}

export async function fileSize(file) {
  try {
    return (await stat(file)).size;
  } catch {
    return 0;
  }
}

/**
 * Download a CDN file to disk atomically. Skips files that already look
 * complete, validates the response content type, and never leaves a partial
 * file behind on failure.
 */
export async function downloadFile(url, destination, options = {}) {
  const {
    minBytes = 2_000,
    retries = 3,
    accept = 'image/avif,image/webp,image/jpeg,image/png,*/*;q=0.8',
  } = options;

  if ((await fileSize(destination)) >= minBytes) return { skipped: true, bytes: await fileSize(destination) };

  await mkdir(path.dirname(destination), { recursive: true });
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: accept,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LUMIX-Lab-Archive/1.0',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);

      const type = response.headers.get('content-type') || '';
      if (!type.startsWith('image/') && !type.includes('zip') && !type.includes('octet-stream')) {
        throw new Error(`Unexpected content-type "${type}" for ${url}`);
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < minBytes) {
        throw new Error(`File too small (${buffer.length} bytes) for ${url}`);
      }

      const temp = `${destination}.part`;
      await writeFile(temp, buffer);
      await rename(temp, destination);
      return { skipped: false, bytes: buffer.length };
    } catch (error) {
      lastError = error;
      await unlink(`${destination}.part`).catch(() => {});
      if (attempt === retries) break;
      await sleep(1500 * 2 ** attempt);
    }
  }
  throw lastError;
}

/** Run async tasks with a fixed concurrency. */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}