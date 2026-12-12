import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pictureImage, pictureZoom, patternNumber, picturePixels, pictureMm, pictureFileName, WRAP_PATTERNS } from '../src/pictures.mjs';
import { framesMacro, verifyFrames, validateFrames } from '../src/frames.mjs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { macroString } from '../src/adapters/macro.mjs';

const example = JSON.parse(readFileSync(new URL('../examples/agent/44-picture-frames.json', import.meta.url), 'utf8'));
const text = example.samples[0].document.text;
const picture = (more = {}) => ({ kind: 'picture', name: 'pic-a', image: { widthPx: 113, heightPx: 94, color: 'R200G200B200', grid: 1, gridPx: 25, format: 'bmp' }, width: 30, height: 25, ...more });

test('CR-020: generated images are BMP or PNG at 96 dpi, and their natural size gives the zoom', () => {
  const bmp = pictureImage({ widthPx: 30, heightPx: 20, color: 'R200G100B50', grid: 1, gridPx: 5, format: 'bmp' });
  assert.equal(bmp.bytes.toString('latin1', 0, 2), 'BM'); assert.equal(bmp.bytes.readInt32LE(18), 30); assert.equal(bmp.bytes.readInt32LE(22), 20); assert.equal(bmp.bytes.readInt32LE(38), 3780);
  assert.equal(bmp.record.bytes, bmp.bytes.length); assert.match(bmp.record.sha256, /^[0-9a-f]{64}$/);
  const png = pictureImage({ widthPx: 30, heightPx: 20, color: 'R200G100B50', grid: 0, gridPx: 5, format: 'png' });
  assert.equal(png.bytes.subarray(1, 4).toString('latin1'), 'PNG'); assert.equal(png.bytes.readUInt32BE(16), 30); assert.equal(png.bytes.readUInt32BE(20), 20);
  // The same request makes the same bytes (the hash is reproducible).
  assert.equal(pictureImage({ widthPx: 30, heightPx: 20, color: 'R200G100B50', grid: 1, gridPx: 5, format: 'bmp' }).record.sha256, bmp.record.sha256);
  assert.equal(pictureMm(300), 79.38); assert.equal(picturePixels(30), 113); assert.equal(picturePixels(25), 94);
  assert.deepEqual(pictureZoom({ widthPx: 300, heightPx: 250 }, 30, 25), [38, 38]);
  assert.equal(pictureZoom({ widthPx: 113, heightPx: 94 }, 30, 25), null);
  assert.equal(pictureFileName(picture({ image: { ...picture().image, format: 'png' } })), 'picture-pic-a.png');
});

test('CR-020: the GetPicture pattern reads back as a number or the WMF of the shape', () => {
  assert.equal(patternNumber('0'), 0); assert.equal(patternNumber('1'), 1); assert.equal(patternNumber('Sankak.wmf'), 2);
  assert.equal(patternNumber('C:\\Program Files (x86)\\JustSystems\\JSLIB32\\Gyakus.wmf'), 3);
  assert.equal(patternNumber('C:\\Program Files (x86)\\JustSystems\\JSLIB32\\Igaiga.wmf'), 15);
  assert.equal(patternNumber('C:\\other\\unknown.wmf'), null);
  assert.equal(WRAP_PATTERNS.length, 16);
});

test('CR-020: pictures compile to frames of kind picture after the frames, with codes and distances', () => {
  const jobs = compileCatalog(example).jobs, line = jobs[0].recipe.samples.find(s => s.frames).frames[0];
  assert.deepEqual(line, { kind: 'picture', name: 'pic-a', image: { widthPx: 300, heightPx: 250, color: 'R200G200B200', grid: 1, gridPx: 25, format: 'bmp' }, width: 30, height: 25,
    placement: { anchor: 2, paragraph: 3, horizontal: { align: 1, distance: 11.25 }, vertical: { align: 1, distance: 2.96 } }, wrap: { mode: 1, gap: 2, pattern: 0 }, layer: 1 });
  const fixed = jobs.at(-1).recipe.samples.find(s => s.frames).frames[0];
  assert.deepEqual([fixed.left, fixed.top, fixed.image.widthPx, fixed.image.heightPx, fixed.image.format, fixed.wrap.pattern], [60, 50, 151, 113, 'png', 6]);
  assert.equal(jobs[0].capabilities.includes('picture-frame'), true);
  const base = structuredClone(example.samples[1]); delete base.variants;
  const compile = mutate => { const s = structuredClone(base); mutate(s.document.pictures[0], s.document); return () => compileCatalog({ schemaVersion: 1, id: 'p', samples: [s] }); };
  assert.throws(compile(p => { delete p.left; delete p.top; }), /a fixed picture needs left and top, or an aligned placement/);
  assert.throws(compile(p => { p.placement = { anchor: 'fixed', horizontal: { align: 'right', distanceMm: 5 } }; }), /an aligned fixed picture takes no left or top/);
  assert.throws(compile(p => { delete p.left; delete p.top; p.placement = { anchor: 'line', paragraph: 1, horizontal: { align: 'center', distanceMm: 3 } }; }), /a centred line picture takes no distance/);
  assert.throws(compile(p => { p.image.generate.widthPx = 100; }), /give widthPx and heightPx together/);
  assert.throws(compile((p, d) => { d.frames = [{ name: 'pic-circle', left: 20, top: 20, width: 30, height: 20, text: '枠' }]; }), /the name pic-circle is already used/);
  const centred = compileCatalog({ schemaVersion: 1, id: 'p', samples: [(() => { const s = structuredClone(base); Object.assign(s.document.pictures[0], { left: undefined, top: undefined, placement: { anchor: 'line', paragraph: 1, horizontal: { align: 'center' } } }); delete s.document.pictures[0].left; delete s.document.pictures[0].top; return s; })()] });
  assert.deepEqual(centred.jobs[0].recipe.samples.find(s => s.frames).frames[0].placement, { anchor: 2, paragraph: 1, horizontal: { align: 2 } });
});

test('CR-020: the macro inserts, selects, names, zooms, moves or aligns each picture, and reads it back', () => {
  const frames = [picture({ image: { ...picture().image, widthPx: 300, heightPx: 250 }, placement: { anchor: 2, paragraph: 3, horizontal: { align: 1, distance: 11.25 }, vertical: { align: 1, distance: 2.96 } }, wrap: { mode: 3, gap: 2, pattern: 6 } }),
    picture({ name: 'pic-b', left: 60, top: 50 }), picture({ name: 'pic-c', placement: { anchor: 3, paragraph: 5, offset: 4, basePosition: 2 } })];
  assert.throws(() => framesMacro({ text, frames, q: macroString }), /missing image file for picture pic-a/);
  const images = { 'pic-a': 'C:\\w\\a.bmp', 'pic-b': 'C:\\w\\b.bmp', 'pic-c': 'C:\\w\\c.bmp' };
  const { apply, snapshot } = framesMacro({ text, frames, q: macroString, images });
  const at = s => apply.indexOf(s);
  assert.ok(at('%frameId=InsertPicture("C:\\w\\a.bmp",6,1,1,2,0,2,1)') > at('NextParagraph(3)'));
  assert.ok(at('SelectFrameID(%frameId)') > 0 && at('ZoomFrame(38,38)') > at('ZoomFrameMode(1)'));
  assert.ok(apply.includes('FrameAlignment(2,1,11.25,1,2.96)') && apply.includes('FrameAlignment(,,,,,,,3,2,,1)'));
  assert.ok(apply.includes('%frameId=InsertPicture("C:\\w\\b.bmp",0,1,1,1,0)') && apply.includes('MoveFrame(1,60,50)'));
  assert.ok(apply.includes('%frameId=InsertPicture("C:\\w\\c.bmp",0,1,1,3,0)') && apply.includes('FrameAlignment(,,,,,2)'));
  assert.equal(apply.filter(s => s.startsWith('ZoomFrame(')).length, 1, 'only the 300x250 image needs a zoom');
  const read = snapshot('before-save');
  assert.ok(read.includes('%fr=GetPicture()'));
  // Paragraph 5 has a character picture: empty slots are skipped in a bounded run and counted.
  assert.ok(read.includes('for %fy = 1 to 64'));
  assert.ok(read.some(s => s.startsWith('%result.LinePrint("frame.before-save.bodySkip.5.0=" & %fz)')));
  assert.ok(read.every(line => !/[^\x00-\x7f]/.test(line)));
});

// The readback of one picture, as the macro prints it.
function meta(frames, { pattern = '0', change = {} } = {}) {
  const out = {};
  for (const stage of ['before-save', 'reopened']) {
    frames.forEach((f, i) => {
      const b = `frame.${stage}.${i}.`;
      Object.assign(out, { [b + 'name']: f.name, [b + 'id']: String(i + 1) });
      [1, f.left ?? 30, f.top ?? 41.84, f.width + 0.16, f.height + 0.14].forEach((v, n) => { out[`${b}position.${n}`] = String(v); });
      const p = f.placement, anchor = p?.anchor ?? 1;
      [anchor, p?.horizontal?.align ?? 1, p?.horizontal?.distance ?? 0, p?.vertical?.align ?? 1, p?.vertical?.distance ?? 0, p?.basePosition ?? 0, 0, f.wrap?.mode ?? 2, f.wrap?.gap ?? 2, 0, 1].forEach((v, n) => { out[`${b}alignment.${n}`] = String(v); });
      [`C:\\w\\${pictureFileName(f)}`, pattern, '1', '1'].forEach((v, n) => { out[`${b}picture.${n}`] = v; });
      if (anchor !== 1) out[b + 'anchorText'] = ' ' + text.split('\n')[p.paragraph];
    });
    text.split('\n').forEach((line, p) => Array.from(line).forEach((c, k) => { out[`frame.${stage}.body.${p}.${k}`] = c; }));
  }
  return Object.assign(out, change);
}

test('CR-020: a picture is verified by size, anchor, alignment, wrap pattern and file, before save and after reopen', () => {
  const frames = validateFrames([picture({ placement: { anchor: 2, paragraph: 3, horizontal: { align: 1, distance: 11.25 }, vertical: { align: 1, distance: 2.96 } }, wrap: { mode: 2, gap: 2, pattern: 6 } })], text);
  const ok = verifyFrames(meta(frames, { pattern: 'C:\\Program Files (x86)\\JustSystems\\JSLIB32\\Maru.wmf' }), { text, frames });
  assert.deepEqual(ok.differences, []);
  assert.equal(ok.proof.version, 3); assert.equal(ok.proof.checks[0].kind, 'picture'); assert.equal(ok.proof.checks[0].image.file, 'picture-pic-a.bmp');
  const wrong = verifyFrames(meta(frames, { pattern: '0', change: { 'frame.reopened.0.alignment.4': '3' } }), { text, frames });
  assert.deepEqual(wrong.differences.map(d => [d.phase, d.field]), [['before-save', 'wrap.pattern'], ['reopened', 'placement.vertical.distance'], ['reopened', 'wrap.pattern'], ['reopened', 'alignment']]);
  const renamed = verifyFrames(meta(frames, { pattern: 'C:\\JSLIB32\\Maru.wmf', change: { 'frame.before-save.0.picture.0': 'C:\\w\\other.bmp' } }), { text, frames });
  assert.ok(renamed.differences.some(d => d.field === 'image.file'));
});
