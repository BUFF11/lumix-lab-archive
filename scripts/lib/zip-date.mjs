/**
 * Minimal ZIP central-directory reader.
 *
 * The LUMIX Lab download endpoint returns a zip whose single .cube entry
 * carries the original file timestamp. That timestamp is the only public
 * release-date signal, so this module extracts it without pulling in a zip
 * dependency.
 */

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;

function findEndOfCentralDirectory(buffer) {
  const maxBack = Math.min(buffer.length, 66_000);
  for (let i = buffer.length - 22; i >= buffer.length - maxBack && i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) return i;
  }
  return -1;
}

function decodeDosDateTime(date, time) {
  const year = 1980 + ((date >> 9) & 0x7f);
  const month = (date >> 5) & 0x0f;
  const day = date & 0x1f;
  const hours = (time >> 11) & 0x1f;
  const minutes = (time >> 5) & 0x3f;
  const seconds = (time & 0x1f) * 2;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return {
    year,
    month,
    day,
    hours,
    minutes,
    seconds,
    date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    time: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
      seconds,
    ).padStart(2, '0')}`,
  };
}

export function readZipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('Not a zip buffer');
  }
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) throw new Error('ZIP end-of-central-directory not found');

  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset >= buffer.length) throw new Error('Invalid ZIP central directory offset');

  const entries = [];
  let offset = centralOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      break;
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const time = buffer.readUInt16LE(offset + 12);
    const date = buffer.readUInt16LE(offset + 14);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.length) break;

    const nameBuffer = buffer.subarray(nameStart, nameEnd);
    const name = flags & 0x800 ? nameBuffer.toString('utf8') : nameBuffer.toString('latin1');
    const timestamp = decodeDosDateTime(date, time);
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localOffset,
      isDirectory: name.endsWith('/'),
      modifiedAt: timestamp?.date || null,
      modifiedTime: timestamp?.time || null,
      timestamp,
    });

    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

/**
 * Returns the .cube entry and its timestamp from a LUMIX Lab grid33 zip.
 * @param {Buffer} buffer
 */
export function readCubeEntry(buffer) {
  const entries = readZipEntries(buffer);
  const cubes = entries.filter(
    (entry) =>
      !entry.isDirectory &&
      /\.cube$/i.test(entry.name) &&
      !/(^|\/)__MACOSX\//.test(entry.name),
  );
  if (cubes.length === 0) return null;
  const cube = cubes[0];
  return {
    entry: cube,
    name: cube.name,
    date: cube.modifiedAt,
    time: cube.modifiedTime,
    entries: entries.length,
    entriesList: entries.map((entry) => entry.name),
  };
}