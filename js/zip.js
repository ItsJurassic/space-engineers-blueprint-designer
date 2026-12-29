// Writes a plain, uncompressed zip.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(d) { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = TABLE[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function zip(files) {
  const now = new Date();
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
  const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  const parts = [], central = []; let offset = 0;
  const record = (size, fields) => { const b = new Uint8Array(size), v = new DataView(b.buffer); for (const [at, bytes, value] of fields) bytes === 4 ? v.setUint32(at, value, true) : v.setUint16(at, value, true); return b; };
  for (const { path, data } of files) {
    const name = new TextEncoder().encode(path), crc = crc32(data);
    // 0x800 marks the name as UTF-8.
    const head = record(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x800], [10, 2, time], [12, 2, date], [14, 4, crc], [18, 4, data.length], [22, 4, data.length], [26, 2, name.length]]);
    central.push(record(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x800], [12, 2, time], [14, 2, date], [16, 4, crc], [20, 4, data.length], [24, 4, data.length], [28, 2, name.length], [42, 4, offset]]), name);
    parts.push(head, name, data); offset += 30 + name.length + data.length;
  }
  const size = central.reduce((t, b) => t + b.length, 0);
  const end = record(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, offset]]);
  const out = new Uint8Array(offset + size + 22); let o = 0;
  for (const b of [...parts, ...central, end]) { out.set(b, o); o += b.length; }
  return out;
}
