// The game's own pictures of blocks, read from the player's install. They stay in this browser and are never part of the page.
const ROOT = 'textures/gui/icons/', WANT = 128;
export const iconPath = p => String(p).trim().replace(/[\\/]+/g, '/').replace(/^\//, '').toLowerCase();

// Finds block pictures among picked files, whichever folder from Cubes up to the whole game was picked.
export function groupPictures(files) {
  const out = new Map();
  for (const f of files) {
    const p = iconPath(f.path), at = p.indexOf(ROOT);
    const full = at >= 0 ? p.slice(at) : p.startsWith('gui/icons/') ? 'textures/' + p : p.startsWith('icons/') ? 'textures/gui/' + p : p.startsWith('cubes/') ? ROOT + p : null;
    if (full && /^textures\/gui\/icons\/(cubes\/.*|[^/]*)\.(dds|png)$/.test(full)) out.set(full, f);
  }
  return out;
}

const DXGI = { 70: 'bc1', 71: 'bc1', 72: 'bc1', 73: 'bc2', 74: 'bc2', 75: 'bc2', 76: 'bc3', 77: 'bc3', 78: 'bc3', 97: 'bc7', 98: 'bc7', 99: 'bc7' }, OLD = { DXT1: 'bc1', DXT3: 'bc2', DXT5: 'bc3' };
// Where the pixels of a .dds file are, for the smallest size it holds that is still big enough to show. Null if it cannot be read.
export function ddsInfo(b) {
  if (b.length < 128 || String.fromCharCode(...b.subarray(0, 4)) !== 'DDS ') return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), cc = String.fromCharCode(...b.subarray(84, 88));
  let height = v.getUint32(12, true), width = v.getUint32(16, true), mips = Math.max(1, v.getUint32(28, true)), offset = 128;
  if (cc === 'DX10' && b.length < 148) return null;
  const format = cc === 'DX10' ? (offset = 148, DXGI[v.getUint32(128, true)]) : OLD[cc];
  if (!format || !width || !height || width > 4096 || height > 4096) return null;
  const size = (w, h) => Math.ceil(w / 4) * Math.ceil(h / 4) * (format === 'bc1' ? 8 : 16);
  while (mips > 1 && width >= WANT * 2 && height >= WANT * 2) { offset += size(width, height); width >>= 1; height >>= 1; mips--; }
  const length = size(width, height);
  return offset + length <= b.length ? { format, width, height, offset, length } : null;
}

// Turns picture files into small ones the page can show. The graphics card unpacks the game's formats.
export class PictureReader {
  constructor() {
    this.gl = new OffscreenCanvas(1, 1).getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
    const gl = this.gl, s3 = gl?.getExtension('WEBGL_compressed_texture_s3tc'), bp = gl?.getExtension('EXT_texture_compression_bptc');
    this.kinds = { ...(s3 && { bc1: s3.COMPRESSED_RGBA_S3TC_DXT1_EXT, bc2: s3.COMPRESSED_RGBA_S3TC_DXT3_EXT, bc3: s3.COMPRESSED_RGBA_S3TC_DXT5_EXT }), ...(bp && { bc7: bp.COMPRESSED_RGBA_BPTC_UNORM_EXT }) };
    this.ready = !!this.kinds.bc7; this.out = new OffscreenCanvas(WANT, WANT);
    if (!gl) return;
    const part = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, '#version 300 es\n' + src); gl.compileShader(s); return s; }, prog = gl.createProgram();
    gl.attachShader(prog, part(gl.VERTEX_SHADER, 'out vec2 t;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1);t=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0,1);}'));
    gl.attachShader(prog, part(gl.FRAGMENT_SHADER, 'precision highp float;uniform sampler2D s;in vec2 t;out vec4 c;void main(){c=texture(s,t);}'));
    gl.linkProgram(prog); gl.useProgram(prog); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  // Null when the file is damaged or in a format this browser cannot unpack.
  async read(file) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer()); let img, close;
      if (bytes[0] === 68 && bytes[1] === 68) {
        const d = ddsInfo(bytes), gl = this.gl, kind = d && this.kinds[d.format]; if (!kind) return null;
        gl.canvas.width = d.width; gl.canvas.height = d.height; gl.viewport(0, 0, d.width, d.height); while (gl.getError()) { /* Forget earlier ones. */ }
        gl.compressedTexImage2D(gl.TEXTURE_2D, 0, kind, d.width, d.height, 0, bytes.subarray(d.offset, d.offset + d.length));
        if (gl.getError()) return null;
        gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); img = gl.canvas;
      } else { img = await createImageBitmap(new Blob([bytes])); close = true; }
      const g = this.out.getContext('2d'), k = WANT / Math.max(img.width, img.height), w = img.width * k, h = img.height * k;
      g.clearRect(0, 0, WANT, WANT); g.imageSmoothingQuality = 'high'; g.drawImage(img, (WANT - w) / 2, (WANT - h) / 2, w, h); if (close) img.close();
      return await this.out.convertToBlob({ type: 'image/webp', quality: 0.9 });
    } catch { return null; }
  }
  close() { this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); }
}
