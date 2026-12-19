import * as zlib from 'node:zlib';

const SIGNATURES = { file: 0x04034b50, directory: 0x02014b50, end: 0x06054b50 };
const UTF8_NAMES = 0x0800;
const DEFLATE = 8;
const ZIP_VERSION = 20;

/** Little-endian fields written one after another, as zip headers are laid out. */
function fields(...entries) {
  const buffer = Buffer.alloc(entries.reduce((size, [bytes]) => size + bytes, 0));
  let offset = 0;
  for (const [bytes, value] of entries) {
    buffer.writeUIntLE(value, offset, bytes);
    offset += bytes;
  }
  return buffer;
}

function dosTime(date) {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date:
      ((Math.max(date.getFullYear(), 1980) - 1980) << 9) |
      ((date.getMonth() + 1) << 5) |
      date.getDate(),
  };
}

/** A deflated zip archive of { name, data, modified } entries, written with Node alone so it also works on Windows. */
export function zip(entries) {
  if (typeof zlib.crc32 !== 'function')
    throw new Error('打包需要 Node.js 20.15+ 或 22.2+（zlib.crc32）');
  const records = [];
  const directory = [];
  let offset = 0;
  for (const { name, data, modified = new Date() } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const body = zlib.deflateRawSync(data, { level: 9 });
    const { time, date } = dosTime(modified);
    const shared = [
      [2, UTF8_NAMES],
      [2, DEFLATE],
      [2, time],
      [2, date],
      [4, zlib.crc32(data)],
      [4, body.length],
      [4, data.length],
      [2, nameBytes.length],
    ];
    records.push(
      fields([4, SIGNATURES.file], [2, ZIP_VERSION], ...shared, [2, 0]),
      nameBytes,
      body,
    );
    // Comment, disk, attributes are empty; the offset points back at the file record.
    directory.push(
      fields(
        [4, SIGNATURES.directory],
        [2, ZIP_VERSION],
        [2, ZIP_VERSION],
        ...shared,
        [2, 0],
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, offset],
      ),
      nameBytes,
    );
    offset += records.slice(-3).reduce((size, part) => size + part.length, 0);
  }
  const directorySize = directory.reduce((size, part) => size + part.length, 0);
  const end = fields(
    [4, SIGNATURES.end],
    [2, 0],
    [2, 0],
    [2, entries.length],
    [2, entries.length],
    [4, directorySize],
    [4, offset],
    [2, 0],
  );
  return Buffer.concat([...records, ...directory, end]);
}
