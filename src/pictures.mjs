// CR-020: picture frames (図枠). Public help: InsertPicture t26m5tgl, ModifyPicture
// t26m5sdh, GetPicture t26m7fqd, ZoomFrame t26m62ed, ZoomFrameMode t26m5yat,
// MoveFrame t26m6vxh, MoveFrameMode t26m65lx.
//
// Seen on the real machine (2026-11-21, Ichitaro 2026, tmp/cr020-probe):
// - InsertPicture returns the new frame's id but leaves it unselected; SelectFrameID
//   selects it, and FrameName / SelectFrameName work as for layout frames.
// - A picture comes in at 96 dpi whatever the file says: its frame is pixels × 25.4 / 96 mm
//   (300 × 250 px → 79.38 × 66.15 mm; a BMP written at 254 dpi gave the same).
// - ResizeFrame (after ResizeFrameMode) changes the frame and crops the picture;
//   ZoomFrame (after ZoomFrameMode) scales frame and picture, in whole percent per axis
//   (37.8% → 38%), without keeping the aspect ratio.
// - MoveFrame (after MoveFrameMode) moves a fixed picture; it re-anchors a line picture
//   to another paragraph. FrameAlignment sets a line picture's distance from the body
//   left and its offset below the line (unlike a layout frame), and a fixed picture's
//   alignment and distances, as for layout frames.
// - BMP and PNG are both accepted; the picture is embedded (it shows after the file is deleted).
// - The 文字よけパターン reads back as 0 or 1 for none and contour, and as the WMF file of
//   the shape for 2..15 (2: the bare name Sankak.wmf, 3..15: the full path in JSLIB32).
// - The wrap pattern also masks the picture (pattern 6 draws it as a circle).
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

export const PICTURE_DPI = 96;
export const PICTURE_LIMITS = Object.freeze({ count: 3, pixels: [8, 2000], gridPx: [4, 400], zoomPercent: [10, 400] });
// 文字よけパターン 0..15 and the WMF name GetPicture returns for 2..15.
export const WRAP_PATTERNS = Object.freeze(['none', 'contour', 'triangle', 'inverted-triangle', 'rectangle', 'rounded-rectangle', 'circle', 'cloud', 'star', 'moon', 'flower', 'heart', 'diamond', 'fish', 'explosion', 'spiky']);
const PATTERN_FILES = [null, null, 'sankak', 'gyakus', 'sikaku', 'kadoma', 'maru', 'kumo', 'hosi', 'tuki', 'hana', 'heart', 'hisiga', 'sakana', 'bakuha', 'igaiga'];
export const PICTURE_FORMATS = Object.freeze(['bmp', 'png']);

// The pattern number of a GetPicture パターン value: "0", "1", or a WMF name or path.
export function patternNumber(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const base = String(value).split(/[\\/]/).pop().replace(/\.wmf$/i, '').toLowerCase();
  const n = PATTERN_FILES.indexOf(base);
  return n >= 2 ? n : null;
}

// mm of a picture side of px pixels, as Ichitaro reads it (two decimals).
export const pictureMm = px => Math.round(px * 25.4 / PICTURE_DPI * 100) / 100;
// The pixel count that comes in closest to mm.
export const picturePixels = mm => Math.max(PICTURE_LIMITS.pixels[0], Math.round(mm * PICTURE_DPI / 25.4));

// A flat image of color with darker grid lines every gridPx pixels (grid on) and a
// 2-pixel border of the grid color, so that cropping and scaling can be seen.
function pixels({ widthPx: w, heightPx: h, color, grid, gridPx }) {
  const [r, g, b] = /^R(\d+)G(\d+)B(\d+)$/.exec(color).slice(1).map(Number), line = [Math.round(r * 0.55), Math.round(g * 0.55), Math.round(b * 0.55)];
  const px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = x < 2 || y < 2 || x >= w - 2 || y >= h - 2, on = edge || (grid && (x % gridPx === 0 || y % gridPx === 0));
    const [cr, cg, cb] = on ? line : [r, g, b], o = (y * w + x) * 3; px[o] = cr; px[o + 1] = cg; px[o + 2] = cb;
  }
  return px;
}
function bmp(image) {
  const { widthPx: w, heightPx: h } = image, row = Math.ceil(w * 3 / 4) * 4, px = pixels(image), out = Buffer.alloc(54 + row * h);
  out.write('BM', 0, 'latin1'); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10); out.writeUInt32LE(40, 14); out.writeInt32LE(w, 18); out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28); out.writeUInt32LE(row * h, 34); out.writeInt32LE(3780, 38); out.writeInt32LE(3780, 42); // 96 dpi
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y * w + x) * 3, d = 54 + (h - 1 - y) * row + x * 3; out[d] = px[s + 2]; out[d + 1] = px[s + 1]; out[d + 2] = px[s]; }
  return out;
}
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = bytes => { let c = -1; for (const v of bytes) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function png(image) {
  const { widthPx: w, heightPx: h } = image, px = pixels(image), raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const chunk = (type, data) => { const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type, 'latin1'), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([length, body, sum]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4); header[8] = 8; header[9] = 2;
  const phys = Buffer.alloc(9); phys.writeUInt32BE(3780, 0); phys.writeUInt32BE(3780, 4); phys[8] = 1;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('pHYs', phys), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// The bytes of a generated picture (validated: see validatePictureImage) and their record.
export function pictureImage(image) {
  const bytes = image.format === 'png' ? png(image) : bmp(image);
  return { bytes, record: { format: image.format, widthPx: image.widthPx, heightPx: image.heightPx, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } };
}

// The zoom, in whole percent per axis, that brings a picture of the image's natural
// size to width x height mm; null when it already comes in within half a pixel.
export function pictureZoom(image, width, height) {
  const half = 25.4 / PICTURE_DPI / 2 + 1e-9, near = (px, mm) => Math.abs(px * 25.4 / PICTURE_DPI - mm) <= half;
  if (near(image.widthPx, width) && near(image.heightPx, height)) return null;
  return [Math.round(width / pictureMm(image.widthPx) * 100), Math.round(height / pictureMm(image.heightPx) * 100)];
}

// The file name of a picture's generated image (GetPicture reads back its path).
export const pictureFileName = frame => `picture-${frame.name}.${frame.image.format}`;
