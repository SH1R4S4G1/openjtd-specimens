import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { SAMPLE_SCHEMA, APPLICATION_VERSION } from './sample-schema.mjs';
import { validateSchema, assertJsonData, quoteValue } from './schema-validation.mjs';
import { buildCapabilities, REQUEST_BINDINGS } from './sample-capabilities.mjs';
import { COLUMN_BASE_FEATURES } from './document-columns.mjs';
import { expandExperiment } from './experiment.mjs';
import { LONG_TEXT_THRESHOLD, bodyParagraphs } from './body-paragraphs.mjs';
import { expandVariants } from './variants.mjs';
import { cellCapacity, textArea } from './keisen-structured.mjs';
import { normalizeReferences } from './references.mjs';
import { WRAP_PATTERNS, picturePixels } from './pictures.mjs';

const fail = (location, message) => { throw Object.assign(new Error(`${location}: ${message}`),
  {code:'ERR_SAMPLE_SEMANTIC', path:location}); };
const defaults = Object.freeze({chars:40,lines:40,characterSpacing:1,lineSpacing:60,marginTop:30,marginBottom:30,marginLeft:30,marginRight:30});
const units = {mm:1,inch:2,point:3,character:101,percent:100};
const LINE_SPACING_CODES = {'3/4':1,'2/3':2,'1/2':3,'1/3':4,'1/4':5,'0':6,ruby:7,free:100};
// CR-047: the ruled-line cursor position, KeisenMode's first two arguments (column 1 全角 / 2 半角, row 1 通常 / 2 行間).
// Undefined for the default (half-width, normal), which keeps the recipe exactly as before.
// CR-048: columnLineCursors gives one column per vertical line of a table instead (always a cursor of its own, so the table is structured).
const keisenCursor = doc => { const column = doc.cursorColumn === 'full-width' ? 1 : 2, row = doc.cursorRow === 'between-lines' ? 2 : 1; if (doc.columnLineCursors) return {row, columnLines: doc.columnLineCursors.map(value => value === 'full-width' ? 1 : 2)}; return column === 2 && row === 1 ? undefined : {column, row}; };
// CR-049: the characters of a body line, or undefined when the document changes them without saying how many. A new document
// has 40; A3, A4 and B4 (both orientations, horizontal and vertical), the font name, smaller characters and the number of lines
// keep 40, while A5 and B5 (39.5; 40 in horizontal writing on landscape paper), characters over 10.5pt (12pt 39.5, 20pt 29.5, 50pt 11.5), a wider scale (150% 37.5) and a
// style that gives the spacing instead of the characters change them (tmp/cr049-probe-r2, -r4).
const lineCharacters = doc => doc.style?.chars ?? (doc.style || (['A5','B5'].includes(doc.page?.paper) && (doc.page.orientation !== 'landscape' || doc.writingMode === 'vertical')) || doc.font?.sizePt > 10.5 || doc.font?.scaleXPercent > 100 || (doc.writingMode === 'vertical' && doc.font?.scaleYPercent > 100) ? undefined : 40);
// CR-049: values Ichitaro does not give back as written, so the readback could never match. Columns, percent and tab positions
// (mm too) are kept as whole numbers (2.5 columns -> 3, 10.4 mm -> 10); mm indents and spacing read back in steps of 0.1.
function refuseRounded(id, where, value, step, unit, why) {
  const steps = value / step;
  if (Math.abs(steps - Math.round(steps)) < 1e-9) return;
  const read = Math.sign(value) * Math.round(Math.abs(steps) + 1e-9) * step;
  fail(id, `${where}: ${value} ${unit} would read back as ${Number(read.toFixed(1))} (${why}); give ${step === 1 ? 'a whole number' : 'steps of 0.1'}`);
}
const WIDE_INDENT = 10;
function checkIndent(id, where, indent, doc) {
  const columns = indent.unit === 'columns';
  for (const key of ['start','end','firstLineStart','firstLineEnd']) if (indent[key] !== undefined) refuseRounded(id, `${where}.indent.${key}`, indent[key], columns ? 1 : 0.1, indent.unit, columns ? 'Ichitaro keeps column indents as whole numbers' : 'GetParagraphAttribute gives mm in steps of 0.1');
  const {start = 0, end = 0, firstLineStart = 0, firstLineEnd = 0} = indent;
  // Indents up to 10 columns compile as before, whatever the line.
  const wide = ['start','end','firstLineStart'].find(key => columns && indent[key] > WIDE_INDENT);
  if (!wide) return;
  const value = `${where}.indent.${wide}: ${indent[wide]} columns`;
  for (const key of ['columns','frames','pictures']) if (doc[key] !== undefined) fail(id, `${value} (over ${WIDE_INDENT}) with ${key}: ${key === 'columns' ? 'a body column is shorter than the line (19 characters in two columns, 12 in three)' : 'the room beside a frame is not checked'}, so only indents up to ${WIDE_INDENT} columns combine with it`);
  const characters = lineCharacters(doc);
  if (characters === undefined) fail(id, `${value} (over ${WIDE_INDENT}) needs style.chars here: the document's page, font size, scale or style changes the characters per line, and the room left for the text cannot be checked without them`);
  // A full-width character takes 2 half-width columns. firstLineEnd (0 or less) shortens the first line.
  const line = Math.floor(characters * 2), room = (used, what) => { if (used > line - 2) fail(id, `${where}.indent: ${what} = ${used} columns leave no room for a character on a line of ${characters} characters (${line} half-width columns; at most ${line - 2})`); };
  room(start + end, `start ${start} + end ${end}`);
  room(start + firstLineStart + end - firstLineEnd, `on the first line, start ${start} + firstLineStart ${firstLineStart} + end ${end} + the firstLineEnd shift ${Math.abs(firstLineEnd)}`);
}
// The cursor fields that are not the default, as written in the sample, for an error.
const cursorWords = (doc, fields = ['cursorColumn','cursorRow','columnLineCursors']) => fields.filter(key => doc[key] !== undefined && doc[key] !== {cursorColumn:'half-width',cursorRow:'normal'}[key]).map(key => `${key} ${JSON.stringify(doc[key])}`).join(' and ');
const reserved = /^(baseline|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// Places for error messages: a table cell by row and column (1-based) and a
// merge by its from and to cells.
const cellAt = ({row, column}) => `(row ${row}, column ${column})`;
const mergeAt = ({from, to}) => `${cellAt(from)}-${cellAt(to)}`;
const characters = text => { const count = [...text].length; return `${count} character${count === 1 ? '' : 's'}`; };

// Document-style column format; spacing is left to Ichitaro and recorded.
function columnFeature(format) {
  const result = {};
  if (format.gapMm !== undefined) Object.assign(result,{gap:format.gapMm,gapUnit:1});
  if (format.rule !== undefined) result.rule = format.rule;
  for (const [key,prefix] of [['twoColumn','two'],['threeColumn','three']]) if (format[key]) Object.assign(result,{[prefix+'Enabled']:1,[prefix+'Gap']:format[key].gapMm,[prefix+'Chars']:format[key].chars,gapUnit:1});
  return result;
}

const PAGE_POSITIONS = {none:0,'bottom-left':1,'bottom-center':2,'bottom-right':3,'top-left':4,'top-center':5,'top-right':6};
// CR-051: with 縦書き時漢数字 on, the same codes 1-6 mean the left and right positions (help t26m8o11, and the PDFs of
// tmp/pn-probe probe K).
const KANJI_POSITIONS = {none:0,'left-top':1,'left-middle':2,'left-bottom':3,'right-top':4,'right-middle':5,'right-bottom':6};
// The document font (DocumentStyleFont). CR-044 (0.53.0): the vertical and horizontal scale (縦拡大率, 横拡大率, %).
// CR-045 (0.54.0): the western font, a font name or 10 (the Japanese font).
const fontFeature = font => ({...(font.name ? {japaneseName:font.name} : {}),...(font.westernName !== undefined ? {westernName:font.westernName} : {}),...(font.sizePt !== undefined ? {size:font.sizePt,sizeUnit:3} : {}),
  ...(font.scaleYPercent !== undefined ? {scaleY:font.scaleYPercent} : {}),...(font.scaleXPercent !== undefined ? {scaleX:font.scaleXPercent} : {})});
// CR-050: GetDocumentStylePage gives the page number distance in whole mm (12.49 -> 12, 12.5 -> 13), and in inch
// (unit 2, which also turns the document margins into inch) in steps of 0.01 inch, so a decimal distance can never read back.
// CR-051: 縦書き時漢数字 (verticalKanji) is refused by Ichitaro in horizontal writing and the position codes change their
// meaning with it, so each set of position names goes with its own state of the switch; a sample that states the switch
// sets the writing mode before the page number (src/adapters/macro.mjs). A refused call makes the same Ichitaro unreliable
// for the next ones, so every combination Ichitaro refuses is refused here first.
// CR-052: marginInch, in steps of 0.01 inch. Ichitaro keeps the distance in 0.01 mm, cut down (tmp/pn-probe, the page
// number record of the JTD: 0.005 inch is kept as 0.12 mm, 0.125 inch as 3.17 mm), and reads it back in inch to the nearest
// 0.01, so a multiple of 0.01 inch reads back as given and nothing else does.
function pageFeature(id, pageNumber, doc) {
  const where = 'document.pageNumber', kanji = pageNumber.verticalKanji === true, vertical = doc.writingMode === 'vertical';
  if (kanji && !vertical) fail(id, `${where}.verticalKanji: true needs writingMode vertical (Ichitaro refuses 縦書き時漢数字 in horizontal writing)`);
  if (kanji && !Object.hasOwn(KANJI_POSITIONS, pageNumber.position)) fail(id, `${where}.position: ${pageNumber.position} is a top or bottom position; with verticalKanji true give none, left-top, left-middle, left-bottom, right-top, right-middle or right-bottom`);
  if (!kanji && !Object.hasOwn(PAGE_POSITIONS, pageNumber.position)) fail(id, `${where}.position: ${pageNumber.position} needs verticalKanji true (without it the codes 1-6 mean the top and bottom positions)`);
  if (pageNumber.unitOnly !== undefined) {
    for (const key of ['marginMm','marginInch','setLast']) if (pageNumber[key] !== undefined) fail(id, `${where}.unitOnly: cannot combine with ${key} (it turns the unit alone and keeps the distance, last of the document style)`);
    inchUnit(id, `${where}.unitOnly`, doc, 'unitOnly');
  }
  if (pageNumber.marginMm !== undefined && pageNumber.marginInch !== undefined) fail(id, `${where}: give marginMm or marginInch, not both`);
  if (pageNumber.marginMm !== undefined) refuseRounded(id, `${where}.marginMm`, pageNumber.marginMm, 1, 'mm', 'GetDocumentStylePage gives the page number distance in whole mm');
  if (pageNumber.marginInch !== undefined) inchDistance(id, pageNumber.marginInch, doc);
  if (pageNumber.setLast) {
    if (doc.kind !== 'text') fail(id, `${where}.setLast: only a text document (kind text) takes it, as for an inch distance; the order has not been checked in the other document kinds`);
    if (doc.columnFormat) fail(id, `${where}.setLast: cannot combine with columnFormat, as for an inch distance`);
  }
  const margin = pageNumber.marginMm !== undefined ? {margin:pageNumber.marginMm,marginUnit:1} : pageNumber.marginInch !== undefined ? {margin:pageNumber.marginInch,marginUnit:2} : {};
  return {position:(kanji ? KANJI_POSITIONS : PAGE_POSITIONS)[pageNumber.position],...margin,
    ...(pageNumber.distribution!==undefined?{distribution:Number(pageNumber.distribution)}:{}),...(pageNumber.verticalKanji!==undefined?{kanji:Number(kanji)}:{}),
    ...(pageNumber.start!==undefined?{start:pageNumber.start}:{}),...(pageNumber.decoration!==undefined?{decoration:pageNumber.decoration}:{})};
}
// CR-052: the page number unit is one setting for six document-style distances (page number, margins, page decoration,
// column gap, footnote, and the 区切りマージン of DocumentStyleRoman), so an inch page number turns them all into inch. The margins are compared in inch; a document
// whose other distances are set in mm, or whose readback has not been checked in inch, is refused.
function inchDistance(id, value, doc) {
  const where = 'document.pageNumber.marginInch', hundredths = value * 100;
  if (Math.abs(hundredths - Math.round(hundredths)) > 1e-9) {
    const read = Math.round(Math.floor(value * 2540 + 1e-9) / 25.4) / 100;
    fail(id, `${where}: ${value} inch would read back as ${read} (GetDocumentStylePage gives inch in steps of 0.01); give steps of 0.01`);
  }
  inchUnit(id, where, doc, 'an inch distance', 'an inch page number distance');
}
// CR-058: what an inch unit needs of the document, whether it comes with a distance (marginInch) or alone (unitOnly).
// The mm margins of document.style are set and checked in mm first and compared in inch after the unit is turned.
function inchUnit(id, where, doc, what, withWhat = what) {
  if (doc.kind !== 'text') fail(id, `${where}: only a text document (kind text) takes ${what}; the unit turns every document-style distance into inch, and the readback of the other document kinds has not been checked in inch`);
  if (doc.columnFormat) fail(id, `${where}: cannot combine with columnFormat (its column gap is set in mm, and the unit is one setting for both)`);
  for (const key of ['marginTop','marginBottom','marginLeft','marginRight']) if (doc.style?.[key] !== undefined && !Number.isInteger(doc.style[key]))
    fail(id, `${where}: document.style.${key} ${doc.style[key]} mm cannot be compared in inch; give whole mm with ${withWhat}`);
}
// APP-11. Dependencies observed on Ichitaro 2026: kinsoku off forces the
// three dependent switches off; hanging on and bracketOverlap off are rejected
// unless pushIn is off in the same call. Requests must state that explicitly.
function typesettingFeature(id, t) {
  const on = key => t[key] === true, off = key => t[key] === false;
  if (off('kinsoku') && ['hanging','pushIn','bracketOverlap'].some(on)) fail(id, 'typesetting: kinsoku false turns hanging, pushIn and bracketOverlap off');
  if (on('hanging') && !off('pushIn')) fail(id, 'typesetting: hanging true requires pushIn false');
  if (off('bracketOverlap') && !off('pushIn')) fail(id, 'typesetting: bracketOverlap false requires pushIn false');
  for (const key of ['lineStartForbidden','lineEndForbidden']) if (t[key] !== undefined && /[\s\p{C}\uD800-\uDFFF]/u.test(t[key])) fail(id, `typesetting: ${key} must be non-whitespace BMP characters`);
  return Object.fromEntries(Object.entries(t).map(([key, value]) => [key, typeof value === 'boolean' ? Number(value) : value]));
}

// CR-017: a frame of a paragraphs document in the internal codes of src/frames.mjs.
// Without placement, wrap, layer or decoration it is the fixed frame of 0.26.0 and earlier.
const FRAME_CODES = {anchor:{fixed:1,line:2,character:3},horizontal:{left:1,center:2,right:3},vertical:{top:1,center:2,bottom:3},
  basePosition:{standard:0,top:1,middle:2,bottom:3},wrap:{widest:1,both:2,left:3,right:4,overlap:5,none:6},
  layer:{front:1,back:2,'front-of-text':5,'behind-text':6},line:{solid:1,dotted:2},corner:{none:0,round:1,chamfer:2},
  // CR-040: FrameDecorationBackGradation kinds.
  gradation:{linear:1,radial:2,box:3,ellipse:4,rectangle:5}};
// CR-018: the character and line pitch (mm) of the body for distances in characters and
// lines: an A4 portrait document with the default 40x40 style, or a counts style that gives
// chars and lines (the body width or height divided by them).
function bodyPitch(id, where, doc, axis) {
  const style = doc.style, need = axis === 'x' ? 'chars' : 'lines';
  if (doc.page && !(doc.page.paper === 'A4' && doc.page.orientation === 'portrait')) fail(id, `${where}: a distance in ${need === 'chars' ? 'characters' : 'lines'} needs an A4 portrait document`);
  if (style && (style.layoutPriority !== 'counts' || style[need] === undefined)) fail(id, `${where}: a distance in ${need === 'chars' ? 'characters' : 'lines'} needs the default style or a style with layoutPriority counts and ${need}`);
  const [size, a, b] = axis === 'x' ? [210, style?.marginLeft ?? 30, style?.marginRight ?? 30] : [297, style?.marginTop ?? 30, style?.marginBottom ?? 30];
  return (size - a - b) / (style?.[need] ?? 40);
}
// CR-020: a picture of a paragraphs document as a frame of kind 'picture' (src/frames.mjs).
// Without widthPx/heightPx the image is made at the pixel size of width x height at 96 dpi.
function pictureRequest(id, picture, position, paragraphs, doc) {
  const {name, image, left, top, width, height, placement, wrap, layer} = picture, where = `pictures[${position}]`, g = image.generate;
  if ((g.widthPx === undefined) !== (g.heightPx === undefined)) fail(id, `${where}.image.generate: give widthPx and heightPx together, or neither`);
  const out = {kind:'picture', name, image:{widthPx:g.widthPx ?? picturePixels(width), heightPx:g.heightPx ?? picturePixels(height), color:g.color ?? 'R200G200B200', grid:Number(g.grid ?? true), gridPx:g.gridPx ?? 25, format:g.format ?? 'bmp'}};
  const anchor = placement?.anchor ?? 'fixed';
  if (anchor === 'fixed') {
    if (placement && (placement.paragraph !== undefined || placement.offset !== undefined || placement.basePosition !== undefined)) fail(id, `${where}.placement: a fixed picture takes no paragraph, offset or basePosition`);
    if (!(placement?.horizontal || placement?.vertical) && (left === undefined || top === undefined)) fail(id, `${where}: a fixed picture needs left and top, or an aligned placement`);
    if ((placement?.horizontal || placement?.vertical) && (left !== undefined || top !== undefined)) fail(id, `${where}: an aligned fixed picture takes no left or top (Ichitaro places it)`);
  } else {
    if (left !== undefined || top !== undefined) fail(id, `${where}: a ${anchor} picture is placed at its paragraph and takes no left or top`);
    if (placement.paragraph === undefined || placement.paragraph >= paragraphs.length) fail(id, `${where}.placement: a ${anchor} picture needs paragraph 0..${paragraphs.length - 1} (got ${placement.paragraph})`);
    if (['page','fromMargin'].some(key => placement[key] !== undefined)) fail(id, `${where}.placement: page and fromMargin are for fixed pictures`);
    if (anchor === 'line' && (placement.offset !== undefined || placement.basePosition !== undefined || placement.horizontal?.align === 'right' || placement.vertical && placement.vertical.align !== 'top')) fail(id, `${where}.placement: a line picture is left aligned (distanceMm) or centred, with an optional vertical distance below its line (align top), and takes no offset or basePosition`);
    if (anchor === 'line' && placement.horizontal?.align === 'center' && (placement.horizontal.distanceMm ?? placement.horizontal.distanceChars) !== undefined) fail(id, `${where}.placement: a centred line picture takes no distance`);
    if (anchor === 'character' && (placement.horizontal || placement.vertical)) fail(id, `${where}.placement: a character picture takes no horizontal or vertical placement`);
    if (anchor === 'character' && (placement.offset === undefined || placement.offset >= paragraphs[placement.paragraph].length)) fail(id, `${where}.placement: a character picture needs offset 0..${paragraphs[placement.paragraph].length - 1} in paragraph ${placement.paragraph} (got ${placement.offset})`);
  }
  let converted;
  if (placement) {
    const {page, paragraph, offset, horizontal, vertical, fromMargin, basePosition} = placement;
    if (anchor === 'fixed' && (horizontal?.align === 'center' && (horizontal.distanceMm ?? horizontal.distanceChars) !== undefined || vertical?.align === 'center' && (vertical.distanceMm ?? vertical.distanceLines) !== undefined)) fail(id, `${where}.placement: a distance does not apply to the center`);
    if (anchor === 'fixed' && (horizontal?.distanceChars !== undefined || vertical?.distanceLines !== undefined) && fromMargin !== true) fail(id, `${where}.placement: a distance in characters or lines counts from the body, so it needs fromMargin true`);
    // CR-018: a distance in characters or lines becomes mm (0.01mm) on the body grid.
    const axis = (value, codes, units, pitch) => {
      if (!value) return value;
      if (value.distanceMm !== undefined && value[units] !== undefined) fail(id, `${where}.placement: give distanceMm or ${units}, not both`);
      const distance = value[units] !== undefined ? Math.round(value[units] * bodyPitch(id, `${where}.placement`, doc, pitch) * 100) / 100 : value.distanceMm;
      return {align:codes[value.align],...(distance === undefined ? {} : {distance})};
    };
    converted = Object.fromEntries(Object.entries({anchor:FRAME_CODES.anchor[anchor],page,paragraph,offset,horizontal:axis(horizontal,FRAME_CODES.horizontal,'distanceChars','x'),vertical:axis(vertical,FRAME_CODES.vertical,'distanceLines','y'),
      fromMargin:fromMargin === undefined ? undefined : Number(fromMargin),basePosition:FRAME_CODES.basePosition[basePosition]}).filter(([,value]) => value !== undefined));
  }
  Object.assign(out, left !== undefined ? {left, top} : {}, {width, height}, converted ? {placement:converted} : {});
  if (wrap) out.wrap = {mode:FRAME_CODES.wrap[wrap.mode],...(wrap.gapMm === undefined ? {} : {gap:wrap.gapMm}),...(wrap.pattern === undefined ? {} : {pattern:WRAP_PATTERNS.indexOf(wrap.pattern)}),
    ...(wrap.similar === undefined ? {} : {similar:Number(wrap.similar)}),...(wrap.avoidPattern === undefined ? {} : {avoidPattern:Number(wrap.avoidPattern)})};
  if (layer) out.layer = FRAME_CODES.layer[layer];
  return out;
}
// CR-040: a background gradation in Ichitaro's own terms (FrameDecorationBackGradation): kind, the
// center in % of the frame from the left and the top, the angle in degrees, the center and end colors
// and the stops in % from the center. The Schema requires every value; the frame module checks them.
const gradationRecipe = g => ({kind:FRAME_CODES.gradation[g.kind] ?? g.kind, centerX:g.centerXPercent, centerY:g.centerYPercent, angle:g.angle, centerColor:g.centerColor, endColor:g.endColor,
  ...(g.stops ? {stops:g.stops.map(s => ({position:s.positionPercent, color:s.color}))} : {})});
function frameRequest(id, frame, position, paragraphs, doc) {
  const {writingMode, border, placement, wrap, layer, decoration, ...rest} = frame, where = `frames[${position}]`;
  if (decoration && border === false) fail(id, `${where}: a decoration needs border; border false with a decoration is refused`);
  const out = {...rest, writingMode:writingMode === 'vertical' ? 2 : 1, border:border || decoration ? 1 : 0};
  if (placement) {
    const {anchor, page, paragraph, offset, horizontal, vertical, fromMargin, basePosition} = placement;
    const fixedOnly = ['page','vertical','fromMargin'].filter(key => placement[key] !== undefined);
    if (anchor === 'fixed') {
      if (paragraph !== undefined || offset !== undefined || basePosition !== undefined) fail(id, `${where}.placement: a fixed frame takes no paragraph, offset or basePosition`);
      if (rest.left === undefined || rest.top === undefined) fail(id, `${where}: a fixed frame needs left and top`);
      if (horizontal?.align === 'center' && (horizontal.distanceMm ?? horizontal.distanceChars) !== undefined || vertical?.align === 'center' && (vertical.distanceMm ?? vertical.distanceLines) !== undefined) fail(id, `${where}.placement: a distance does not apply to the center`);
      if ((horizontal?.distanceChars !== undefined || vertical?.distanceLines !== undefined) && fromMargin !== true) fail(id, `${where}.placement: a distance in characters or lines counts from the body, so it needs fromMargin true`);
    } else {
      if (fixedOnly.length) fail(id, `${where}.placement: ${fixedOnly.join(', ')} ${fixedOnly.length > 1 ? 'are' : 'is'} for fixed frames`);
      if (rest.left !== undefined || rest.top !== undefined) fail(id, `${where}: a ${anchor} frame is placed at its paragraph and takes no left or top`);
      if (paragraph === undefined || paragraph >= paragraphs.length) fail(id, `${where}.placement: a ${anchor} frame needs paragraph 0..${paragraphs.length - 1} (got ${paragraph})`);
      if (anchor === 'line' && (offset !== undefined || basePosition !== undefined || horizontal && horizontal.align !== 'left')) fail(id, `${where}.placement: a line frame is left aligned (horizontal.align left with distanceMm) and takes no offset or basePosition`);
      if (anchor === 'character' && horizontal) fail(id, `${where}.placement: a character frame takes no horizontal placement`);
      if (anchor === 'character' && (offset === undefined || offset >= paragraphs[paragraph].length)) fail(id, `${where}.placement: a character frame needs offset 0..${paragraphs[paragraph].length - 1} in paragraph ${paragraph} (got ${offset})`);
    }
    // CR-018: a distance in characters or lines becomes mm (0.01mm) on the body grid.
    const axis = (value, codes, units, pitchAxis) => {
      if (!value) return value;
      if (value.distanceMm !== undefined && value[units] !== undefined) fail(id, `${where}.placement: give distanceMm or ${units}, not both`);
      const distance = value[units] !== undefined ? Math.round(value[units] * bodyPitch(id, `${where}.placement`, doc, pitchAxis) * 100) / 100 : value.distanceMm;
      return {align:codes[value.align],...(distance === undefined ? {} : {distance})};
    };
    out.placement = Object.fromEntries(Object.entries({anchor:FRAME_CODES.anchor[anchor],page,paragraph,offset,horizontal:axis(horizontal,FRAME_CODES.horizontal,'distanceChars','x'),vertical:axis(vertical,FRAME_CODES.vertical,'distanceLines','y'),
      fromMargin:fromMargin === undefined ? undefined : Number(fromMargin),basePosition:FRAME_CODES.basePosition[basePosition]}).filter(([,value]) => value !== undefined));
  }
  if (wrap) out.wrap = {mode:FRAME_CODES.wrap[wrap.mode],...(wrap.gapMm === undefined ? {} : {gap:wrap.gapMm}),...(wrap.avoidDecoration === undefined ? {} : {avoid:Number(wrap.avoidDecoration)})};
  if (layer) out.layer = FRAME_CODES.layer[layer];
  if (decoration) {
    const d = {}, {shape, line, corner, shadow, background} = decoration;
    if (shape !== undefined) d.shape = shape;
    if (line) d.line = {...(line.sides ? Object.fromEntries(['top','bottom','left','right'].map(side => [side,Number(line.sides.includes(side))])) : {}),
      ...(line.type ? {type:FRAME_CODES.line[line.type]} : {}),...(line.widthMm === undefined ? {} : {width:line.widthMm}),...(line.color ? {color:line.color} : {})};
    if (corner) d.corner = {style:FRAME_CODES.corner[corner.style],...(corner.corners ? Object.fromEntries(['topLeft','topRight','bottomLeft','bottomRight'].map(k => [k,Number(corner.corners.includes(k))])) : {}),
      ...(corner.radiusMm === undefined ? {} : {radius:corner.radiusMm})};
    if (shadow) d.shadow = {...(shadow.color ? {color:shadow.color} : {}),...(shadow.offsetYMm === undefined ? {} : {dy:shadow.offsetYMm}),...(shadow.offsetXMm === undefined ? {} : {dx:shadow.offsetXMm})};
    // Both are passed on when both are given, so the frame module refuses the pair.
    if (background) d.background = {...(background.color === undefined ? {} : {color:background.color}),...(background.gradation ? {gradation:gradationRecipe(background.gradation)} : {})};
    out.decoration = d;
  }
  return out;
}

// A range must name the exact text at half-open offsets. The message names the
// annotation by its index in the request, the text found there and the rule.
function checkRange(id, text, range, position) {
  const where = `annotations[${position}].range`, found = JSON.stringify(text.slice(range.start,range.end));
  const rule = `body length ${text.length}; start counts from 0 and end is exclusive`;
  if (range.end <= range.start) fail(id,`${where}: end ${range.end} must be greater than start ${range.start} (text ${JSON.stringify(range.text)}; ${rule})`);
  if (range.end > text.length) fail(id,`${where}: [${range.start},${range.end}) runs past the end of the body (text ${JSON.stringify(range.text)}; found ${found}; ${rule})`);
  if (range.text !== text.slice(range.start,range.end)) fail(id,`${where}: text ${JSON.stringify(range.text)} is not the text at [${range.start},${range.end}) (found ${found}; ${rule})`);
}

// Range annotations in a text (or, CR-033, paragraphs) document: one target per range and
// the final attribute operations, in the order of the ranges.
// CR-038: the pairs that may share exactly the same range, applied first (spacing, size) then second.
const SAME_RANGE_FIRST = {'character-spacing':'character-decoration','character-size':'emphasis-mark'};
const sameRange = (a, b) => a.range.start === b.range.start && a.range.end === b.range.end;
const sameRangePair = (a, b) => sameRange(a, b) && SAME_RANGE_FIRST[a.capability] === b.capability
  && (b.capability !== 'character-decoration' || Object.keys(b.parameters).every(key => key === 'underline' || key === 'color'));
// Annotations in range order; on the same range the first of a pair before the second (the order they are applied in).
export const annotationOrder = (a, b) => a.range.start - b.range.start || (SAME_RANGE_FIRST[b.capability] ? 1 : 0) - (SAME_RANGE_FIRST[a.capability] ? 1 : 0);
function compileAnnotations(sample, doc, recipe, variant, used, annotations) {
  for (const [index, annotation] of annotations.entries()) {
    const {capability,range,parameters:p,position} = annotation;
    used.add(capability);
    checkRange(sample.id,doc.text,range,position);
    // CR-035 ②: 縦中横 is for vertical text (Ichitaro also sets it in horizontal writing, which CR-035 does not ask for).
    if (capability === 'tate-chu-yoko' && doc.writingMode !== 'vertical') fail(sample.id,`annotations[${position}] (tate-chu-yoko): 縦中横 needs writingMode vertical`);
    if (index && annotations[index-1].range.end > range.start) {
      const named = item => `annotations[${item.position}] (${item.capability} [${item.range.start},${item.range.end}) ${quoteValue(item.range.text)})`;
      // CR-038: two annotations on exactly the same range for two pairs only (spacing then underline, size then
      // emphasis mark); a third on that range, a partial overlap or another pair is refused as before.
      const previous = annotations[index-1], pair = sameRangePair(previous, annotation);
      if (!pair || (index > 1 && sameRange(annotations[index-2], annotation)))
        fail(sample.id,`${named(annotation)} overlaps ${named(previous)}; annotations must not overlap even with different capabilities${sameRange(previous, annotation) ? ' (on the same range only character-spacing with character-decoration underline, and character-size with emphasis-mark)' : ''}`);
    }
    const target = `range-${index}`;
    recipe.targets.push({id:target,kind:'text',start:range.start,end:range.end,expected:range.text});
    if (capability === 'character-decoration' || capability === 'character-border') {
      // Final decoration state in a stable order. Ichitaro shares one
      // decoration color per character, so the same color goes on every call.
      const values = capability === 'character-border' ? {border:p.lineType} : {underline:p.underline,strikeThrough:p.strikeThrough,fill:p.fill};
      const set = Object.entries(values).filter(([,value])=>value!==undefined);
      if (!set.length) fail(sample.id,`annotations[${position}]: character-decoration requires underline, strikeThrough or fill`);
      for (const [attribute,value] of set) variant.operations.push({target,type:'character',attribute,mode:'set',value,...(p.color===undefined?{}:{color:p.color})});
      continue;
    }
    const op = {target,type:'character',attribute:REQUEST_BINDINGS[capability].attribute,mode:'set'};
    switch (capability) {
      case 'character-scaleX': op.value=p.percent; break;
      case 'character-size': op.value=p.points; break;
      case 'character-spacing': op.value=p.value; op.unit=units[p.unit]; break;
      case 'character-base-shift': op.value=p.value; op.unit=units[p.unit]; break;
      case 'closely-spacing': break;
      case 'tate-chu-yoko': break; // CR-035 ②: no values; 1..8 characters
      case 'character-font-style': op.value=p.style; break;
      case 'character-color': op.value=p.color; break;
      // CR-045: the western font of half-width characters (westernName), with the Japanese font only beside western 10.
      case 'character-font': if (p.westernName !== undefined) { op.attribute='westernFont'; op.value=p.westernName; if (p.name !== undefined) op.japaneseName=p.name; } else op.value=p.name; break;
      // CR-031: the kind, and optionally the text colour the dots are drawn in.
      case 'emphasis-mark': op.value=p.kind; if (p.color !== undefined) op.color=p.color; break;
      case 'evenly-spacing': op.value=p.width; op.unit=units[p.unit]; op.widthMode=1; break;
      case 'ruby': Object.assign(op,{reading:p.reading,placement:p.placement===undefined?null:p.placement==='below'?2:1,sizeMm:p.sizeMm??null,distanceMm:p.distanceMm??null,
        ...(p.alignment===undefined?{evenly:null,position:null}:{evenly:p.alignment==='distributed'?1:0,position:{distributed:1,left:1,center:2,right:3}[p.alignment]}),
        // CR-015: omitted furigana font and colour add no field, so earlier Catalogs compile to the same Recipe.
        ...(p.fontName===undefined?{}:{fontName:p.fontName}),...(p.color===undefined?{}:{color:p.color})}); break;
      default: fail(sample.id,`no compiler binding for ${capability}`);
    }
    variant.operations.push(op);
  }
}

function compileSample(sample) {
  const doc = sample.document;
  const recipe = {schemaVersion:1,name:sample.id,text:'',defaults:{...defaults},samples:[]};
  const variant = {id:sample.id,settings:{},features:{layout:{orientation:1}}};
  const used = new Set();
  if(doc.kind==='footnotes'){
    used.add('document-footnote');recipe.text=doc.text;delete variant.features;
    variant.footnote={steps:[...doc.notes].sort((a,b)=>a.paragraph-b.paragraph||a.offset-b.offset).map(n=>({action:'add',...n}))};
  } else if (doc.kind === 'paragraphs') {
    const paragraphs = doc.text.split('\n');
    // Tab characters are allowed only when paragraph formats are the only element:
    // the other elements compare GetString output, which renders a tab as a space.
    const tabsAllowed = doc.paragraphFormats && ['headerFooter','columns','frames','pictures','notes'].every(key => doc[key] === undefined);
    // CR-033: with only paragraphFormats and/or columns (and range annotations), a paragraph
    // may be up to 400 characters and the body up to 2000; other elements keep 24 and 199.
    const longAllowed = ['headerFooter','frames','pictures','notes','styles','pageStyles','sheets','pageBreaks'].every(key => doc[key] === undefined) && (doc.paragraphFormats !== undefined || doc.columns !== undefined);
    // CR-036: a columns document without paragraph formats and annotations may hold 4000 characters,
    // 1000 a paragraph, so that the body flows over two pages of two columns.
    const columnsLong = longAllowed && doc.columns !== undefined && doc.paragraphFormats === undefined && doc.annotations === undefined && doc.columnRange === undefined;
    const longest = columnsLong ? 1000 : longAllowed ? 400 : 24;
    if (!longAllowed && doc.text.length > 199) fail(sample.id,`text is at most 199 characters unless the document has only paragraphFormats and/or columns (and annotations); got ${doc.text.length}`);
    if (longAllowed && doc.text.length > (columnsLong ? 4000 : 2000)) fail(sample.id,`text is at most ${columnsLong ? 4000 : 2000} characters (got ${doc.text.length})`);
    if (doc.annotations && !longAllowed) fail(sample.id,'annotations in a paragraphs document combine with paragraphFormats and/or columns only');
    const badParagraph = paragraphs.findIndex(p => p.length > longest || !/^[^\s\p{C}\p{M}\uD800-\uDFFF\u{10000}-\u{10FFFF}]+$/u.test(tabsAllowed ? p.replaceAll('\t','') : p));
    if (paragraphs.length > 8 || badParagraph >= 0) fail(sample.id,`text must be 1..8 paragraphs separated by LF, each 1..${longest} non-whitespace BMP characters (tabs only with paragraphFormats alone); ${paragraphs.length > 8
      ? `got ${paragraphs.length} paragraphs` : `paragraph ${badParagraph} (counting from 0) is ${quoteValue(paragraphs[badParagraph])}, ${characters(paragraphs[badParagraph])}`}`);
    const elements = ['headerFooter','columns','paragraphFormats','frames','pictures','notes','styles','pageStyles','sheets'].filter(key => doc[key] !== undefined);
    if (!elements.length) fail(sample.id,'specify at least one of headerFooter, columns, paragraphFormats, frames, pictures, notes, styles, pageStyles or sheets');
    // CR-021: page styles and sheets are isolated trials; they combine with each other only.
    if ((doc.pageStyles || doc.sheets) && elements.some(key => !['pageStyles','sheets'].includes(key))) fail(sample.id,'pageStyles and sheets combine only with each other');
    if (!doc.pageStyles !== !doc.pageStyleSwitches) fail(sample.id,'pageStyles and pageStyleSwitches go together');
    if (doc.styles && elements.length > 1) fail(sample.id,'styles cannot combine with other elements');
    // Combinations verified on the real application (see docs/combinations.md).
    if (doc.notes && elements.some(key => !['notes','headerFooter'].includes(key))) fail(sample.id,'notes combine only with headerFooter');
    recipe.text = doc.text; delete variant.features;
    if (doc.pageBreaks && !doc.headerFooter) fail(sample.id,'pageBreaks requires headerFooter');
    if (doc.pageBreaks && elements.length > 1) fail(sample.id,'pageBreaks (three pages) cannot combine with other elements');
    if (doc.font || doc.page || doc.columnFormat || doc.pageNumber || doc.typesetting) {
      variant.features = {};
      if (doc.pageNumber) { used.add('document-page'); variant.features.page = pageFeature(sample.id, doc.pageNumber, doc); }
      if (doc.typesetting) { used.add('document-typesetting'); variant.features.typesetting = typesettingFeature(sample.id, doc.typesetting); }
      if (doc.columnFormat) { used.add('document-columns'); variant.features.columns = columnFeature(doc.columnFormat); }
      if (doc.font) { used.add('document-font'); variant.features.font = fontFeature(doc.font); }
      if (doc.page) { used.add('document-paper'); variant.features.paper = {name:`${doc.page.paper} 単票・${doc.page.orientation==='portrait'?'縦':'横'}方向`}; }
    }
    if (doc.style) {
      used.add('document-style');
      const {layoutPriority,...settings} = doc.style;
      variant.settings = settings; variant.layoutPriority = layoutPriority;
    }
    // CR-035 ③④: a vertical paragraphs document with paragraph formats (alignment, indent, spacing,
    // 改行幅), body columns, layout frames and range annotations. In vertical writing the cursor, the
    // paragraph and column getters work in document order (tmp/cr035-probe); a line or character frame
    // is created to the left of its line (src/frames.mjs).
    if (doc.writingMode !== undefined) {
      used.add('document-layout');
      if (doc.writingMode === 'vertical') {
        const other = elements.filter(key => !['paragraphFormats','columns','frames'].includes(key));
        if (other.length || doc.pageBreaks) fail(sample.id,`a vertical paragraphs document takes paragraphFormats, columns, frames and annotations only (got ${[...other, ...(doc.pageBreaks ? ['pageBreaks'] : [])].join(', ')})`);
        const format = (doc.paragraphFormats ?? []).findIndex(f => Object.keys(f).some(key => !['paragraph','alignment','indent','spacing','lineSpacing'].includes(key)));
        if (format >= 0) fail(sample.id,`paragraphFormats[${format}]: a vertical paragraphs document takes alignment, indent, spacing and lineSpacing (got ${Object.keys(doc.paragraphFormats[format]).filter(key => key !== 'paragraph').join(', ')})`);
      }
      variant.features = {...variant.features, layout:{orientation:doc.writingMode === 'vertical' ? 2 : 1}};
    }
    if (doc.styles) {
      used.add('named-styles');
      variant.namedStyles = {definitions:doc.styles.definitions.map(d=>({...d})),applications:(doc.styles.applications??[]).map(a=>({...a}))};
    }
    if (doc.notes) {
      used.add('document-footnote');
      variant.footnote = {steps:[...doc.notes].sort((a,b)=>a.paragraph-b.paragraph||a.offset-b.offset).map(n=>({action:'add',...n}))};
    }
    // CR-037: print false (付ける off, the strings kept) uses the header layout trial, which reads 付ける back.
    // CR-042: a side margin (left-margin, right-margin) takes top, center and bottom; marginMm, sizePt and
    // full-width spaces inside a string also use the header layout trial.
    // CR-053: a header and a footer together (an array of two) use the simple header trial at both positions.
    const pair = Array.isArray(doc.headerFooter) ? doc.headerFooter : null;
    const hf = pair ? null : doc.headerFooter, side = hf && ['left-margin','right-margin'].includes(hf.position);
    if (hf && side && (hf.text !== undefined || hf.right !== undefined)) fail(sample.id,'headerFooter in a side margin takes top, center and bottom (not text or right)');
    if (hf && !side && (hf.top !== undefined || hf.bottom !== undefined)) fail(sample.id,'headerFooter top and bottom are for left-margin or right-margin');
    const slotLayout = hf && (side || hf.center !== undefined || hf.right !== undefined || hf.evenPages !== undefined || hf.print === false || hf.marginMm !== undefined || hf.sizePt !== undefined
      || [hf.text, hf.center, hf.right, hf.top, hf.bottom].some(s => typeof s === 'string' && s.includes('　')));
    if (hf && hf.text === undefined && !slotLayout) fail(sample.id,'headerFooter needs text, center or right');
    if (slotLayout) {
      // Center/right slots, side margins and even pages use the final-state header layout trial.
      used.add('header-layout');
      if (elements.length > 1 || doc.pageBreaks) fail(sample.id,'headerFooter with center, right, a side margin, marginMm, sizePt or evenPages cannot combine with other elements or pageBreaks');
      if (side && hf.evenPages) fail(sample.id,'evenPages is for a header or footer, not a side margin');
      if (hf.sizePt !== undefined && (hf.print === false || hf.evenPages)) fail(sample.id,'sizePt needs an attached header or footer without evenPages');
      const slots = value => Object.fromEntries([['left',side?value.top:value.text],['center',value.center],['right',side?value.bottom:value.right]].filter(([,v])=>v!==undefined));
      variant.headerLayout = {position:{header:1,footer:2,'left-margin':3,'right-margin':4}[hf.position],odd:slots(hf),...(hf.evenPages?{even:slots(hf.evenPages)}:{}),...(hf.print === false ? {enabled:0} : {}),
        ...(hf.marginMm !== undefined ? {margin:hf.marginMm} : {}),...(hf.sizePt !== undefined ? {size:hf.sizePt} : {})};
      if (Object.keys(variant.headerLayout.odd).length === 0) fail(sample.id,'headerFooter needs at least one string for odd pages');
    } else if (pair) {
      used.add('document-header');
      if (pair[0].position === pair[1].position) fail(sample.id,`headerFooter: an array takes one header and one footer (got two ${pair[0].position}s)`);
      const other = [...elements.filter(key => key !== 'headerFooter'), ...['font','page','columnFormat','typesetting','writingMode'].filter(key => doc[key] !== undefined)];
      if (other.length) fail(sample.id,`headerFooter as an array (a header and a footer) combines only with pageNumber, pageBreaks and style (got ${other.join(', ')})`);
      if (paragraphs.length !== 3) fail(sample.id,`headerFooter requires exactly 3 paragraphs (got ${paragraphs.length})`);
      const text = position => pair.find(item => item.position === position).text;
      Object.assign(variant,{headerSteps:[text('header')],headerPosition:1,headerSecond:{position:2,text:text('footer')},headerPages:doc.pageBreaks?3:1});
    } else if (doc.headerFooter) {
      used.add('document-header');
      if (paragraphs.length !== 3) fail(sample.id,`headerFooter requires exactly 3 paragraphs (got ${paragraphs.length})`);
      Object.assign(variant,{headerSteps:[doc.headerFooter.text],headerPosition:doc.headerFooter.position==='footer'?2:1,headerPages:doc.pageBreaks?3:1});
    }
    if (doc.columns !== undefined) {
      used.add('document-columns-body');
      if (paragraphs.length < 3) fail(sample.id,`columns requires 3..8 paragraphs (got ${paragraphs.length})`);
      variant.documentColumns = [doc.columns];
      if (doc.columnRange) {
        if (doc.columnRange.to < doc.columnRange.from || doc.columnRange.to >= paragraphs.length || (doc.columnRange.from === 0 && doc.columnRange.to === paragraphs.length - 1)) fail(sample.id,`columnRange must lie inside the text and must not cover the whole document (from ${doc.columnRange.from}, to ${doc.columnRange.to}; the text has paragraphs 0..${paragraphs.length - 1})`);
        variant.columnRange = {from:doc.columnRange.from,to:doc.columnRange.to};
      }
    }
    if (doc.columnRange && doc.columns === undefined) fail(sample.id,'columnRange requires columns');
    // CR-036: column breaks (改段) and page breaks at paragraph starts in whole-document columns.
    if (doc.breaks) {
      if (doc.columns === undefined || doc.columnRange) fail(sample.id,'breaks require whole-document columns (no columnRange)');
      const sorted = [...doc.breaks].map((b, position) => ({...b, position})).sort((a, b) => a.beforeParagraph - b.beforeParagraph);
      for (const [i, b] of sorted.entries()) {
        if (b.beforeParagraph < 1 || b.beforeParagraph >= paragraphs.length) fail(sample.id,`breaks[${b.position}]: beforeParagraph must be 1..${paragraphs.length - 1} (a break starts that paragraph; counting from 0)`);
        if (i && sorted[i - 1].beforeParagraph === b.beforeParagraph) fail(sample.id,`breaks[${b.position}]: two breaks before paragraph ${b.beforeParagraph}`);
      }
      variant.columnBreaks = sorted.map(b => ({paragraph:b.beforeParagraph, kind:b.kind}));
    }
    if (doc.frames) {
      used.add('layout-frame');
      variant.frames = doc.frames.map((frame,position)=>frameRequest(sample.id,frame,position,paragraphs,doc));
    }
    if (doc.pageStyles) {
      used.add('page-style');
      variant.pageStyles = {definitions:doc.pageStyles.map(d => ({name:d.name,paper:d.paper,orientation:d.orientation === 'landscape' ? 2 : 1,margin:[d.marginsMm.top,d.marginsMm.bottom,d.marginsMm.left,d.marginsMm.right],...(d.chars === undefined ? {} : {chars:d.chars}),...(d.lines === undefined ? {} : {lines:d.lines})})),
        switches:doc.pageStyleSwitches.map(sw => ({paragraph:sw.paragraph,style:sw.style}))};
    }
    if (doc.sheets) {
      used.add('document-sheets');
      variant.sheets = {...(doc.sheets.mainCaption === undefined ? {} : {mainCaption:doc.sheets.mainCaption}),items:doc.sheets.added.map(sheet => ({caption:sheet.caption,text:sheet.text})),current:doc.sheets.current ?? 1};
    }
    // CR-020: pictures travel with the frames (kind 'picture'), after them, so frames keep their order and macros.
    if (doc.pictures) {
      used.add('picture-frame');
      const names = new Set((doc.frames ?? []).map(frame => frame.name));
      for (const [position, picture] of doc.pictures.entries()) { if (names.has(picture.name)) fail(sample.id, `pictures[${position}]: the name ${picture.name} is already used by a frame or picture`); names.add(picture.name); }
      variant.frames = [...(variant.frames ?? []), ...doc.pictures.map((picture,position)=>pictureRequest(sample.id,picture,position,paragraphs,doc))];
    }
    if (doc.paragraphFormats) {
      used.add('paragraph-attribute');
      if (paragraphs.length < 3) fail(sample.id,`paragraphFormats requires 3..8 paragraphs (got ${paragraphs.length})`);
      // position keeps the index in the request for error messages.
      const formats = doc.paragraphFormats.map((format,position)=>({...format,position})).sort((a,b)=>a.paragraph-b.paragraph);
      recipe.paragraphTargets = []; variant.paragraphOperations = [];
      for (const [index, format] of formats.entries()) {
        const where = `paragraphFormats[${format.position}]`;
        if (format.paragraph >= paragraphs.length) fail(sample.id,`${where}: paragraph index outside text (paragraph ${format.paragraph}; the text has paragraphs 0..${paragraphs.length - 1})`);
        if (index && formats[index-1].paragraph === format.paragraph) fail(sample.id,`${where}: duplicate paragraph format (paragraphFormats[${formats[index-1].position}] also formats paragraph ${format.paragraph})`);
        if (format.alignment === undefined && !format.indent && !format.spacing && !format.tabs && !format.lineSpacing && format.basePosition === undefined && !format.characterSize) fail(sample.id,`${where}: paragraph format requires alignment, indent, spacing, tabs, lineSpacing, basePosition or characterSize`);
        const target = `paragraph-${format.paragraph}`;
        recipe.paragraphTargets.push({id:target,index:format.paragraph+1,expected:paragraphs[format.paragraph]});
        const ops = variant.paragraphOperations;
        if (format.alignment !== undefined) ops.push({target,attribute:'alignment',mode:'set',value:{left:1,center:2,right:3,distributed:10}[format.alignment]});
        if (format.indent) {
          const {unit,start,end,firstLineStart,firstLineEnd} = format.indent;
          checkIndent(sample.id, where, format.indent, doc);
          const value = Object.fromEntries(Object.entries({start,end,firstStart:firstLineStart,firstEnd:firstLineEnd}).filter(([,v])=>v!==undefined));
          ops.push({target,attribute:'indent',mode:'set',value,unit:unit==='mm'?1:101});
        }
        if (format.spacing) {
          const {unit,before,after} = format.spacing;
          for (const [key,v] of Object.entries({before,after})) if (v !== undefined) refuseRounded(sample.id, `${where}.spacing.${key}`, v, unit === 'mm' ? 0.1 : 1, unit, unit === 'mm' ? 'GetParagraphAttribute gives mm in steps of 0.1' : 'Ichitaro keeps percent as whole numbers');
          ops.push({target,attribute:'paragraphSpacing',mode:'set',value:Object.fromEntries(Object.entries({before,after}).filter(([,v])=>v!==undefined)),unit:unit==='mm'?1:100});
        }
        // CR-022: the 改行幅 type code (100 for a free amount) and the ベース位置 code.
        if (format.lineSpacing) {
          const {type, amount, unit, basis} = format.lineSpacing;
          const given = ['unit','amount','basis'].filter(key => format.lineSpacing[key] !== undefined).map(key => `${key} ${JSON.stringify(format.lineSpacing[key])}`).join(', ');
          if (type !== 'free' && given) fail(sample.id,`${where}.lineSpacing: type ${type} takes no unit, amount or basis (got ${given})`);
          if (type === 'free' && (unit === undefined || amount === undefined)) fail(sample.id,`${where}.lineSpacing: type free needs unit (mm or percent) and amount${given ? ` (got ${given})` : ''}`);
          if (type === 'free' && unit === 'mm' && amount > 100) fail(sample.id,`${where}.lineSpacing: amount in mm must be 0..100 (got ${amount}; Ichitaro refused 176.4)`);
          if (type === 'free' && basis === 'total' && unit !== 'mm') fail(sample.id,`${where}.lineSpacing: basis total is mm only (Ichitaro refuses a total in percent)`);
          ops.push({target,attribute:'lineSpacing',mode:'set',value:LINE_SPACING_CODES[type],...(type === 'free' ? {amount,unit:units[unit],...(basis === 'total' ? {basis:2} : {})} : {})});
        }
        if (format.basePosition !== undefined) ops.push({target,attribute:'basePosition',mode:'set',value:{bottom:1,middle:2,top:3}[format.basePosition]});
        // CR-033: 段落文字サイズ (ParagraphAttribute's 19th argument).
        if (format.characterSize) ops.push({target,attribute:'characterSize',mode:'set',value:format.characterSize.points});
        if (format.tabs) {
          used.add('paragraph-tabs');
          // CR-030: the tab kinds (ParagraphAttribute's 23rd argument); omitted, every tab is left as before.
          if (format.tabs.kinds && format.tabs.kinds.length !== format.tabs.positions.length) fail(sample.id,`${where}.tabs: kinds needs one entry per position (${format.tabs.positions.length}; got ${format.tabs.kinds.length})`);
          for (const [i,v] of format.tabs.positions.entries()) refuseRounded(sample.id, `${where}.tabs.positions[${i}]`, v, 1, format.tabs.unit, 'Ichitaro keeps tab positions as whole numbers, in mm too');
          ops.push({target,attribute:'tabs',mode:'set',value:[...format.tabs.positions],unit:format.tabs.unit==='mm'?1:101,...(format.tabs.kinds ? {kinds:format.tabs.kinds.map(kind => ({left:1,center:2,right:3,decimal:4})[kind])} : {})});
        }
      }
    }
    // CR-033: range annotations (character-size, character-spacing) beside paragraphFormats and columns.
    // Ruby is left out: its base adds an empty cursor slot, which shifts the paragraph proof's
    // character walk (ruby-in-paragraphs, cr033-long-paragraphs-r1).
    if (doc.annotations) {
      const annotations = doc.annotations.map((annotation,position)=>({...annotation,position})).sort(annotationOrder);
      for (const a of annotations) if (!['character-size','character-spacing'].includes(a.capability)) fail(sample.id,`annotations[${a.position}]: a paragraphs document takes character-size or character-spacing (got ${a.capability})`);
      recipe.targets = []; variant.operations = [];
      compileAnnotations(sample, doc, recipe, variant, used, annotations);
    }
  } else if (doc.kind === 'keisen-table') {
    used.add('keisen-table');
    const heights = doc.rowHeights ?? Array(doc.rows).fill(2), widths = doc.columnWidths ?? Array(doc.columns).fill(4);
    if (heights.length !== doc.rows || widths.length !== doc.columns) fail(sample.id, `rowHeights/columnWidths need one entry per row/column (rowHeights has ${heights.length} for ${doc.rows} rows, columnWidths ${widths.length} for ${doc.columns} columns)`);
    // CR-048 (0.57.0): odd widths are allowed (a cell's text starts after its left line, whatever its parity; tmp/cr048-probe-r1).
    const sum = list => list.reduce((a, b) => a + b, 0);
    // CR-029: a table allowed to continue onto page 2 may be up to 24 lines high; since CR-034 a
    // table that stays on page 1 may be as high (it was 9 lines, the original observation canvas).
    if (sum(heights) > 24) fail(sample.id, `table exceeds the observation canvas: total row height <= 24 lines (got ${sum(heights)} lines)`);
    // CR-010: the table may be as wide as the body. Every rule sits at the centre of a
    // half-width column (x, from 1 at the body's left edge: (2x-1)/4 of a character from
    // it). leftOffset is the half-width column of the left line counted from 0, so x =
    // leftOffset + 1; omitted, the left line stays at x = 3 as before. The right line
    // must stay on the line (the document's characters x 2 half-width columns).
    const lineColumns = (doc.style?.chars ?? 40) * 2, left = (doc.leftOffset ?? 2) + 1;
    if (left + sum(widths) > lineColumns) fail(sample.id, `the table must stay on the line: leftOffset + 1 + total column width <= ${lineColumns} half-width columns (${doc.style?.chars ?? 40} characters; got ${doc.leftOffset ?? 2} + 1 + ${sum(widths)} = ${left + sum(widths)})`);
    const boundaries = (start, sizes) => sizes.reduce((list, size) => [...list, list.at(-1) + size], [start]);
    const rows = boundaries(2, heights), columns = boundaries(left, widths);
    // Larger, sized, merged, offset or gapped tables use the structured internal path,
    // which draws every rule explicitly and therefore needs explicit line type/color.
    // CR-047: a table drawn with another cursor position than half-width/normal takes the structured path too.
    // Combinations not yet tried with it are refused, naming the field, the cursor values and where in the sample.
    const cursor = keisenCursor(doc);
    // CR-048: a cursor per vertical line, left to right (columns + 1). It sets every line and the horizontal rules follow
    // the lines at their ends, so cursorColumn has nothing left to set. lineFull tells whether line i is drawn full-width.
    const lineFull = i => (cursor?.columnLines ? cursor.columnLines[i] : cursor?.column) === 1;
    if (doc.columnLineCursors) {
      if (doc.cursorColumn !== undefined) fail(sample.id, `document.cursorColumn ${JSON.stringify(doc.cursorColumn)} with columnLineCursors: columnLineCursors sets every vertical line, and the horizontal rules follow the lines at their ends, so cursorColumn has nothing left to set (omit cursorColumn)`);
      if (doc.columnLineCursors.length !== doc.columns + 1) fail(sample.id, `document.columnLineCursors has ${doc.columnLineCursors.length} entries for ${doc.columns} columns: one per vertical line, left to right (${doc.columns + 1})`);
      if (doc.ruleGaps !== undefined) fail(sample.id, `document.ruleGaps[0] (rule ${doc.ruleGaps[0]?.rule}) with columnLineCursors is not yet tried: a gap is erased with one cursor position, and its ends between lines of different cursors are not predicted yet (omit ruleGaps, or columnLineCursors)`);
      const last = doc.columnLineCursors.findIndex((value, i) => value === 'full-width' && columns[i] >= lineColumns);
      if (last >= 0) fail(sample.id, `document.columnLineCursors[${last}] "full-width" for the vertical line at half-width column ${columns[last]} (leftOffset ${doc.leftOffset ?? 2} + 1 + columnWidths): the full-width cursor cannot reach the line's last half-width column ${lineColumns} (Jump there lands on column ${lineColumns - 1}); draw that line half-width, or end the table at column ${lineColumns - 1} or before`);
    }
    if (cursor) {
      if (doc.allowPageBreak !== undefined) fail(sample.id, `document.allowPageBreak with ${cursorWords(doc)} is not yet tried: a table continuing onto page 2 is drawn by paragraph, and only with cursorColumn "half-width" and cursorRow "normal" (omit allowPageBreak, or the cursor fields)`);
      if (doc.lineSpacing !== undefined) fail(sample.id, `document.lineSpacing[0] (line ${doc.lineSpacing[0]?.line}) with ${cursorWords(doc)} is not yet tried: 改行幅 on the table's lines was tried only with cursorColumn "half-width" and cursorRow "normal" (omit lineSpacing, or the cursor fields)`);
      // The full-width cursor has no position at the line's last half-width column: Jump there lands on the one before
      // (CR-047 follow-up probe), so a horizontal rule ending there fails (始点が決定されていない) and a vertical one moves.
      if (!cursor.columnLines && cursor.column === 1 && left + sum(widths) >= lineColumns) fail(sample.id, `document.columnWidths (leftOffset ${doc.leftOffset ?? 2} + 1 + ${sum(widths)} = half-width column ${left + sum(widths)} for the right line) with ${cursorWords(doc, ['cursorColumn'])}: the full-width cursor cannot reach the line's last half-width column ${lineColumns} (Jump there lands on column ${lineColumns - 1}); leftOffset + 1 + total column width must be at most ${lineColumns - 1}`);
      if (cursor.row === 2 && doc.ruleGaps !== undefined) fail(sample.id, `document.ruleGaps[0] (rule ${doc.ruleGaps[0]?.rule}) with ${cursorWords(doc, ['cursorRow'])} is not yet tried: with the 行間 cursor the cell text around a gap on the outer rule read four lines, which the tool cannot predict yet (omit ruleGaps, or cursorRow)`);
    }
    const structured = cursor !== undefined || doc.rows > 2 || doc.columns > 2 || heights.some(h => h !== 2) || widths.some(w => w !== 4) || doc.merges !== undefined || doc.leftOffset !== undefined || doc.ruleGaps !== undefined || doc.allowPageBreak !== undefined || (doc.cells ?? []).some(cell => cell.sizePt !== undefined);
    if (structured && (doc.lineType === undefined || doc.color === undefined)) fail(sample.id, `tables larger than 2x2, with rowHeights/columnWidths, merges, leftOffset, ruleGaps${cursor ? `, allowPageBreak or ${cursorWords(doc)}` : ' or allowPageBreak'} require explicit lineType and color`);
    if (structured) {
      // A guard column right of the table, unless the table ends at the line's end.
      recipe.keisenCanvas = {rows: rows.at(-1) + 1, columns: Math.min(columns.at(-1) + 2, lineColumns), ...(doc.allowPageBreak ? {paged: true} : {}), ...(cursor ? {cursor} : {})};
      recipe.text = Array(recipe.keisenCanvas.rows).fill('　'.repeat(Math.ceil(recipe.keisenCanvas.columns / 2))).join('\r\n');
    } else {
      recipe.text = Array(7).fill('　'.repeat(7)).join('\r\n');
      recipe.keisenCanvas = {rows:7,columns:13};
    }
    // CR-008: an optional document style, as for text and paragraphs. The sample
    // sets and verifies it on the shared horizontal base (Yu Mincho 10.5pt, A4
    // portrait) before the table is drawn; without it the sample keeps the
    // baseline's default style exactly as before.
    if (doc.style) {
      used.add('document-style');
      const {layoutPriority,...settings} = doc.style;
      variant.settings = settings; variant.layoutPriority = layoutPriority;
      variant.features = structuredClone(COLUMN_BASE_FEATURES);
    }
    // CR-009: the document font (as for text) and body paragraphs before the table.
    // A leading paragraph may wrap over several page lines and have space before and
    // after; the table starts on the page line after the last one, read at run time
    // (src/keisen.mjs). Everything must stay on the first page.
    if (doc.font) {
      used.add('document-font');
      variant.features = {...variant.features, font:{...variant.features?.font,...fontFeature(doc.font)}};
    }
    // CR-034: a vertical table. The keisen commands and their getters work in document order in
    // vertical writing (tmp/cr035-probe, probe k1: the same grid and cells as horizontal), so the
    // table is described and drawn as in horizontal writing; its rows become bands from right to left.
    if (doc.writingMode !== undefined) {
      used.add('document-layout');
      variant.features = {...variant.features, layout:{orientation:doc.writingMode === 'vertical' ? 2 : 1}};
    }
    // CR-029: blank lines before the table are empty leading paragraphs after the given ones.
    const leadingList = [...(doc.leadingParagraphs ?? []), ...Array.from({length: doc.blankLinesBefore ?? 0}, () => ({text: ''}))];
    if (leadingList.length) {
      // An estimate in body lines (wrapped lines, larger sizes, spacing in mm at the
      // 10.5pt pitch of 5.93mm) refuses what clearly cannot leave the table on page 1.
      const lineWidthMm = 210 - (doc.style?.marginLeft ?? 30) - (doc.style?.marginRight ?? 30), pageLines = doc.style?.lines ?? 40;
      let estimate = recipe.keisenCanvas.rows;
      for (const [position, paragraph] of leadingList.entries()) {
        const size = paragraph.sizePt ?? doc.font?.sizePt ?? 10.5, {spacing} = paragraph;
        if (spacing?.unit === 'mm' && [spacing.before, spacing.after].some(v => v > 10)) fail(sample.id, `leadingParagraphs[${position}].spacing: leading paragraph spacing in mm must be 0..10 (got ${['before','after'].filter(key => spacing[key] !== undefined).map(key => `${key} ${spacing[key]}`).join(', ')})`);
        estimate += Math.max(1, Math.ceil(paragraph.text.length * size * 25.4 / 72 / lineWidthMm)) * Math.max(1, size / 10.5);
        if (spacing) estimate += ((spacing.before ?? 0) + (spacing.after ?? 0)) * (spacing.unit === 'mm' ? 1 / 5.93 : 1 / 100);
      }
      // With allowPageBreak the table may continue (or even start) on page 2, but the line above
      // it, the first line of the canvas, must be on page 1 (the leading readback checks it).
      if (doc.allowPageBreak) { if (estimate - recipe.keisenCanvas.rows + 1 > pageLines) fail(sample.id, `leading paragraphs and blank lines need about ${Math.ceil(estimate - recipe.keisenCanvas.rows)} lines; the line above the table must be on the ${pageLines} lines of the first page`); }
      else if (estimate > pageLines) fail(sample.id, `leading paragraphs and the table need about ${Math.ceil(estimate)} lines, more than the ${pageLines} lines of the first page${doc.blankLinesBefore ? ' (allowPageBreak lets the table continue onto page 2)' : ''}`);
      recipe.keisenCanvas = {...recipe.keisenCanvas, leading:leadingList.map(p => ({text:p.text,...(p.sizePt !== undefined ? {size:p.sizePt} : {}),...(p.spacing ? {spacing:{before:p.spacing.before ?? 0,after:p.spacing.after ?? 0,unit:p.spacing.unit === 'mm' ? 1 : 100}} : {})}))};
      recipe.text = [...leadingList.map(p => p.text), recipe.text].join('\r\n');
    }
    // CR-039: empty paragraphs after the table's last canvas line (the document end), and their pages.
    if (doc.blankLinesAfter) {
      if (!structured) fail(sample.id, 'blankLinesAfter needs a table on the structured path (explicit lineType and color, rowHeights, columnWidths or allowPageBreak)');
      recipe.text += '\r\n'.repeat(doc.blankLinesAfter); recipe.keisenCanvas = {...recipe.keisenCanvas, trailing:doc.blankLinesAfter}; variant.trailingParagraphs = doc.blankLinesAfter;
    }
    // CR-046: paragraphs with text after the table, typed with the body before the table is drawn (internally the
    // canvas's following paragraphs; CR-039's trailingParagraphs are the empty ones). They stay on page 1.
    if (doc.trailingParagraphs) {
      if (!structured) fail(sample.id, 'trailingParagraphs needs a table on the structured path (explicit lineType and color, rowHeights, columnWidths or allowPageBreak)');
      if (doc.blankLinesAfter || doc.allowPageBreak) fail(sample.id, 'trailingParagraphs does not combine with blankLinesAfter or allowPageBreak');
      const lineWidthMm = 210 - (doc.style?.marginLeft ?? 30) - (doc.style?.marginRight ?? 30), pageLines = doc.style?.lines ?? 40, size = doc.font?.sizePt ?? 10.5;
      const lines = list => list.reduce((n, p) => n + Math.max(1, Math.ceil(p.text.length * size * 25.4 / 72 / lineWidthMm)), 0);
      const total = recipe.keisenCanvas.rows + lines(doc.leadingParagraphs ?? []) + (doc.blankLinesBefore ?? 0) + lines(doc.trailingParagraphs);
      if (total > pageLines) fail(sample.id, `leading paragraphs, the table and trailingParagraphs need about ${total} lines, more than the ${pageLines} lines of the first page`);
      recipe.text += doc.trailingParagraphs.map(p => '\r\n' + p.text).join(''); recipe.keisenCanvas = {...recipe.keisenCanvas, following:doc.trailingParagraphs.map(p => ({text:p.text}))};
    }
    variant.keisenOperations = [{type:'table', rows, columns, lineType:doc.lineType??null, color:doc.color??null}];
    // Final-state merges: each requested rectangle becomes one merged cell.
    // owner is the top-left cell that a cell belongs to; for a merged cell also
    // the merge's index in the request (merge), as position is for error messages.
    const owner = Array.from({length:doc.rows}, (_, r) => Array.from({length:doc.columns}, (_, c) => ({row:r + 1, column:c + 1})));
    const merges = (doc.merges ?? []).map((merge, position) => ({...merge, position}));
    const table = `${doc.rows} rows and ${doc.columns} columns`;
    for (const merge of [...merges].sort((a, b) => a.from.row - b.from.row || a.from.column - b.from.column)) {
      const {from, to, position} = merge, where = `merges[${position}] ${mergeAt(merge)}`;
      if (to.row > doc.rows || to.column > doc.columns) fail(sample.id, `${where}: merge outside requested table of ${table}`);
      if (to.row < from.row || to.column < from.column || (to.row === from.row && to.column === from.column)) fail(sample.id, `${where}: merge needs from at the top-left and at least two cells`);
      for (let r = from.row; r <= to.row; r++) for (let c = from.column; c <= to.column; c++) {
        const covered = owner[r - 1][c - 1];
        if (covered.merge !== undefined) fail(sample.id, `${where}: merges overlap; ${cellAt({row:r, column:c})} is already in merges[${covered.merge}] ${mergeAt(merges[covered.merge])}`);
        owner[r - 1][c - 1] = {row:from.row, column:from.column, merge:position};
      }
      variant.keisenOperations.push({type:'cellMerge', from:{...from}, to:{...to}});
    }
    const cells=(doc.cells??[]).map((cell,position)=>({...cell,position})).sort((a,b)=>a.row-b.row||a.column-b.column);
    const cellWhere = cell => `cells[${cell.position}] ${cellAt(cell)}`;
    for(const [index,cell] of cells.entries()) {
      if(cell.row>doc.rows||cell.column>doc.columns)fail(sample.id,`${cellWhere(cell)}: cell outside requested table of ${table}`);
      if(index&&cells[index-1].row===cell.row&&cells[index-1].column===cell.column)fail(sample.id,`${cellWhere(cell)}: duplicate cell specification (cells[${cells[index-1].position}] has the same position)`);
      const top = owner[cell.row - 1][cell.column - 1];
      if (top.row !== cell.row || top.column !== cell.column) fail(sample.id, `${cellWhere(cell)}: a merged cell is addressed by its top-left position; this cell is inside merges[${top.merge}] ${mergeAt(merges[top.merge])}, so write ${cellAt(top)}`);
    }
    // Text after merges (capacity of the final cell), then attributes in a stable order.
    for (const cell of cells) if (cell.text !== undefined) {
      const merge = doc.merges?.find(m => m.from.row === cell.row && m.from.column === cell.column), right = merge?.to.column ?? cell.column;
      // CR-046: up to the cell's capacity, one line; before 0.55.0 also at most 4. CR-048: the text area is width - 1
      // half-width columns, one less after a full-width left line, two for each character (width/2-1 for even widths).
      const width = columns[right] - columns[cell.column - 1], full = lineFull(cell.column - 1), capacity = cellCapacity(width, full);
      if (cell.text.length > capacity || /[\s\p{M}\p{C}\uD800-\uDFFF]/u.test(cell.text)) fail(sample.id, `${cellWhere(cell)}: cell text must be non-whitespace BMP characters, at most ${capacity} for a ${merge ? 'merged ' : ''}cell of width ${width} half-width columns (${textArea(width, full)} columns of text${full ? ' after a full-width left line' : ''}, 2 per character); got ${quoteValue(cell.text)}, ${characters(cell.text)}`);
      // CR-034 ②: an optional character size of the cell text.
      if (cell.sizePt !== undefined && !cell.text) fail(sample.id, `${cellWhere(cell)}: sizePt needs text`);
      variant.keisenOperations.push({type:'tableText', cell:{row:cell.row, column:cell.column}, text:cell.text, ...(cell.sizePt === undefined ? {} : {size:cell.sizePt})});
    }
    // CR-046: evenly spacing of part of a cell's text, after every text (as the text documents' evenly-spacing annotation;
    // the range is in the cell's text and the width in half-width columns, unit "character").
    for (const cell of cells) for (const [position, annotation] of (cell.annotations ?? []).entries()) {
      const where = `${cellWhere(cell)}.annotations[${position}]`, {start, end, text} = annotation.range, {width, unit} = annotation.parameters;
      if (!structured) fail(sample.id, `${where}: evenly spacing in a cell needs a table on the structured path (explicit lineType and color, rowHeights, columnWidths or allowPageBreak)`);
      if (!cell.text || cell.sizePt !== undefined) fail(sample.id, `${where}: evenly spacing needs the cell's text, without sizePt`);
      if (end > cell.text.length || cell.text.slice(start, end) !== text || end - start < 2) fail(sample.id, `${where}: range must be 2 or more characters of the cell text ${quoteValue(cell.text)}; characters ${start}..${end} are ${quoteValue(cell.text.slice(start, end))}`);
      const merge = doc.merges?.find(m => m.from.row === cell.row && m.from.column === cell.column), cellWidth = columns[merge?.to.column ?? cell.column] - columns[cell.column - 1];
      if (unit !== 'character' || !Number.isInteger(width)) fail(sample.id, `${where}: width is whole half-width columns (unit "character") in a cell (got ${width} ${unit})`);
      // CR-048: within the text area (one column less after a full-width left line; Ichitaro stops a wider spacing at its end).
      const area = textArea(cellWidth, lineFull(cell.column - 1));
      if (2 * start + width + 2 * (cell.text.length - end) > area) fail(sample.id, `${where}: the spaced range (${width} half-width columns) and the characters before and after it need ${2 * start + width + 2 * (cell.text.length - end)} columns, more than the ${area} of text inside a cell ${cellWidth} wide${lineFull(cell.column - 1) ? ' after a full-width left line' : ''} (Ichitaro would stop the spacing there)`);
      variant.keisenOperations.push({type:'tableEvenly', cell:{row:cell.row, column:cell.column}, start, end, width, unit:units.character});
    }
    for (const cell of cells)
      // Final attributes use a stable order regardless of JSON key/array order.
      for(const attribute of ['alignment','textColor','bold','italic','fill','color'])if(cell.attributes?.[attribute]!==undefined)
        variant.keisenOperations.push({type:'tableAttribute',cell:{row:cell.row,column:cell.column},attribute,value:cell.attributes[attribute]});
    // CR-027: rule gaps erase part of a horizontal rule after everything else is drawn.
    // rule is 0 (top) .. rows (bottom); from and to are half-width columns from the left line.
    const span = o => o.merge === undefined ? [o.column, o.column] : [merges[o.merge].from.column, merges[o.merge].to.column];
    const gapped = new Map();
    for (const [position, gap] of (doc.ruleGaps ?? []).entries()) {
      const where = `ruleGaps[${position}]`, width = sum(widths);
      if (gap.rule > doc.rows) fail(sample.id, `${where}: rule ${gap.rule} is outside the table's horizontal rules 0 (top) .. ${doc.rows} (bottom)`);
      if (gap.from >= gap.to || gap.to > width) fail(sample.id, `${where}: from and to are half-width columns from the table's left line, 0 <= from < to <= ${width} (got from ${gap.from}, to ${gap.to})`);
      const taken = gapped.get(gap.rule) ?? [];
      const other = taken.find(g => g.from < gap.to && gap.from < g.to);
      if (other) fail(sample.id, `${where}: overlaps ruleGaps[${other.position}] on rule ${gap.rule}`);
      gapped.set(gap.rule, [...taken, {...gap, position}]);
      if (gap.rule > 0 && gap.rule < doc.rows) for (let x = gap.from; x < gap.to; x++) {
        const c = columns.findLastIndex(v => v <= left + x), above = owner[gap.rule - 1][c], below = owner[gap.rule][c];
        if (above.merge !== undefined && above.merge === below.merge) fail(sample.id, `${where}: rule ${gap.rule} has no line inside merges[${above.merge}] ${mergeAt(merges[above.merge])}`);
        const [a, b] = [span(above), span(below)];
        if (a[0] !== b[0] || a[1] !== b[1]) fail(sample.id, `${where}: a gap in an inner rule needs the cells above and below to span the same columns (${cellAt(above)} and ${cellAt(below)} do not)`);
      }
      variant.keisenOperations.push({type:'ruleGap', row:rows[gap.rule], from:left + gap.from, to:left + gap.to});
    }
    // CR-027: 改行幅 on single body lines (CR-022's types, and 広く/せまく).
    if (doc.lineSpacing) {
      // Leading paragraphs may wrap; their lines are estimated as for the page-1 check.
      // On a paged canvas (allowPageBreak) a line is a paragraph number.
      const chars = doc.style?.chars ?? 40, total = doc.allowPageBreak ? recipe.keisenCanvas.rows + (recipe.keisenCanvas.leading?.length ?? 0) : recipe.keisenCanvas.rows + (doc.leadingParagraphs ?? []).reduce((n, p) => n + Math.max(1, Math.ceil(p.text.length * (p.sizePt ?? doc.font?.sizePt ?? 10.5) / 10.5 / chars)), 0);
      recipe.keisenCanvas = {...recipe.keisenCanvas, lineSpacing:doc.lineSpacing.map((entry, position) => {
        const where = `lineSpacing[${position}]`, {line, type, unit, amount} = entry;
        if (doc.lineSpacing.findIndex(e => e.line === line) !== position) fail(sample.id, `${where}: line ${line} is already in lineSpacing[${doc.lineSpacing.findIndex(e => e.line === line)}]`);
        if (line > total) fail(sample.id, `${where}: line ${line} is after the document's last line (${doc.leadingParagraphs ? 'leading paragraphs and ' : ''}the table's canvas: about ${total} lines)`);
        const given = ['unit','amount'].filter(key => entry[key] !== undefined).map(key => `${key} ${JSON.stringify(entry[key])}`).join(', ');
        if (type !== 'free' && given) fail(sample.id, `${where}: type ${type} takes no unit or amount (got ${given})`);
        if (type === 'free' && (unit === undefined || amount === undefined)) fail(sample.id, `${where}: type free needs unit (mm or percent) and amount${given ? ` (got ${given})` : ''}`);
        if (type === 'free' && unit === 'mm' && amount > 100) fail(sample.id, `${where}: amount in mm must be 0..100 (got ${amount})`);
        if (type === 'wider' || type === 'narrower') return {line, control:type === 'wider' ? 1 : 2};
        return {line, value:LINE_SPACING_CODES[type], ...(type === 'free' ? {amount, unit:units[unit]} : {})};
      })};
    }
    const ruleByRule = doc.rows > 2 || doc.columns > 2 || doc.merges !== undefined || doc.ruleGaps !== undefined;
    if(!ruleByRule&&variant.keisenOperations.length>8)fail(sample.id,`at most seven cell texts and attributes in total for a table up to 2x2 without merges (got ${variant.keisenOperations.length - 1})`);
    if(ruleByRule&&variant.keisenOperations.length>16)fail(sample.id,`at most fifteen merges, cell texts, attributes and rule gaps in total (got ${variant.keisenOperations.length - 1})`);
  } else if (doc.kind === 'body-rules') {
    // CR-032: body rules (本文罫線) on a blank canvas of full-width spaces: each rule is a
    // horizontal or vertical line between two points (page lines and half-width columns of
    // page 1), drawn with Keisen in ruled-line mode, in the request's order. The canvas
    // keeps a guard line and column after the farthest point.
    used.add('body-keisen');
    const lineColumns = 80, rows = [], columns = [];
    for (const [position, rule] of doc.rules.entries()) {
      const where = `rules[${position}]`, {from, to} = rule;
      if ((from.row === to.row) === (from.column === to.column)) fail(sample.id, `${where}: a rule is horizontal (same row) or vertical (same column) and longer than a point (got from (row ${from.row}, column ${from.column}) to (row ${to.row}, column ${to.column}))`);
      if (Math.max(from.column, to.column) >= lineColumns) fail(sample.id, `${where}: column ${Math.max(from.column, to.column)} leaves no guard column on the 80 half-width columns of a 40-character line (at most 79)`);
      rows.push(from.row, to.row); columns.push(from.column, to.column);
    }
    // CR-047: the rules may be drawn with another cursor position (full-width, between lines); positions stay half-width columns and page lines.
    const cursor = keisenCursor(doc);
    recipe.keisenCanvas = {rows: Math.max(3, Math.max(...rows) + 1), columns: Math.max(5, Math.max(...columns) + 1), ...(cursor ? {cursor} : {})};
    recipe.text = Array(recipe.keisenCanvas.rows).fill('　'.repeat(Math.ceil(recipe.keisenCanvas.columns / 2))).join('\r\n');
    variant.keisenOperations = doc.rules.map(rule => ({type:'line', mode:'draw', from:{...rule.from}, to:{...rule.to}, lineType:rule.lineType, color:rule.color}));
  } else {
    used.add('plain-text');
    recipe.text = doc.text;
    // CR-001: keep the new document's style. The recipe has no defaults and the
    // variant no features, so neither the baseline nor the sample sets a style.
    if (doc.styleSource) {
      const setters = ['style','font','page','writingMode','columnFormat','pageNumber','typesetting'].filter(key => doc[key] !== undefined);
      if (setters.length) fail(sample.id,`styleSource cannot combine with ${setters.join(', ')}: each sets the document style`);
      used.add('document-style-source');
      recipe.styleSource = doc.styleSource;
      delete recipe.defaults;
      delete variant.features;
    }
    // Order: document style base (fixed font/paper) → font, paper and other
    // document overrides → range annotations (applied after the style in the macro).
    if (doc.style) {
      used.add('document-style');
      const {layoutPriority,...settings}=doc.style;
      variant.settings=settings;
      variant.layoutPriority=layoutPriority;
      variant.features=structuredClone(COLUMN_BASE_FEATURES);
    }
    if (doc.font) {
      used.add('document-font');
      variant.features.font = {...variant.features.font,...fontFeature(doc.font)};
    }
    if (doc.pageNumber) {
      used.add('document-page');
      variant.features.page = pageFeature(sample.id, doc.pageNumber, doc);
      // CR-057: an inch distance is set last anyway, so setLast adds nothing to its Recipe.
      if (doc.pageNumber.setLast && doc.pageNumber.marginInch === undefined) variant.pageNumberLast = true;
      // CR-058: the distance unit alone to inch, by the page number command or by the margin command.
      if (doc.pageNumber.unitOnly !== undefined) variant.pageNumberUnitOnly = doc.pageNumber.unitOnly;
    }
    if (doc.typesetting) {
      used.add('document-typesetting');
      variant.features.typesetting = typesettingFeature(sample.id, doc.typesetting);
    }
    if (doc.columnFormat) {
      used.add('document-columns');
      variant.features.columns = columnFeature(doc.columnFormat);
    }
    if (doc.page) {
      used.add('document-paper');
      variant.features.paper = {name:`${doc.page.paper} 単票・${doc.page.orientation==='portrait'?'縦':'横'}方向`};
    }
    if (doc.writingMode !== undefined) {
      used.add('document-layout');
      variant.features.layout = {orientation:doc.writingMode==='vertical'?2:1};
    }
    const textParagraphs = doc.text.split(String.fromCharCode(10));
    // CR-039: empty paragraphs after the text (the per-character walk reads them as empty paragraphs).
    if (doc.trailingBlankLines) {
      if (doc.text.length > LONG_TEXT_THRESHOLD) fail(sample.id, `trailingBlankLines needs a text of at most ${LONG_TEXT_THRESHOLD} characters`);
      recipe.text = doc.text + String.fromCharCode(10).repeat(doc.trailingBlankLines); variant.trailingParagraphs = doc.trailingBlankLines;
    }
    const emptyParagraph = textParagraphs.findIndex(p => !p.length);
    if (emptyParagraph >= 0) fail(sample.id,`paragraphs separated by LF must not be empty; paragraph ${emptyParagraph} (counting from 0) is empty`);
    // CR-003: a body over 2000 characters is horizontal text proven by joined
    // lines and a paragraph walk; annotations are read back character by
    // character only in the paragraphs that hold them (src/ranges.mjs).
    const longText = doc.text.length > LONG_TEXT_THRESHOLD;
    if (longText) {
      if (doc.writingMode === 'vertical') fail(sample.id,`vertical writing requires a text of at most ${LONG_TEXT_THRESHOLD} characters`);
      try { bodyParagraphs(doc.text); } catch (error) { fail(sample.id,error.message); }
      recipe.bodyCheck = 'paragraph-ends';
    }
    // Annotations are a set of non-overlapping final attributes, not an
    // instruction sequence. Sorting makes output independent of array order.
    // position keeps the index in the request for error messages.
    const annotations = (doc.annotations ?? []).map((annotation,position)=>({...annotation,position})).sort(annotationOrder);
    if (annotations.length) { recipe.targets=[]; variant.operations=[]; }
    // A multi-paragraph body without annotations still gets the per-character walk
    // (identity and paragraph ends): GetString lines cannot prove paragraph structure.
    if (!annotations.length && !longText && textParagraphs.length > 1) { recipe.targets=[{id:'body-check',kind:'text',start:0,end:1,expected:doc.text[0]}]; variant.operations=[]; }
    compileAnnotations(sample, doc, recipe, variant, used, annotations);
  }
  if (!used.has(sample.feature)) fail(sample.id,`feature ${sample.feature} is not present in document`);
  const capabilities = new Map(buildCapabilities().capabilities.map(item=>[item.id,item]));
  for (const id of used) if (capabilities.get(id)?.status !== 'implemented' || !capabilities.get(id)?.requestSupported) fail(sample.id,`capability ${id} is not available to requests`);
  recipe.samples.push(variant);
  // A control reopens the same baseline JTD and saves it unchanged under a new
  // name, so save-to-save byte noise can be measured against the requested sample.
  if (sample.control) {
    if (sample.id === 'control') fail(sample.id,'a sample with control:true cannot itself be named control');
    recipe.samples.push({id:'control',settings:{}});
  }
  // CR-019: the layout readback of the reopened document.
  if (sample.layoutReadback) {
    if (!['text','paragraphs','keisen-table'].includes(doc.kind)) fail(sample.id,`layoutReadback is for text, paragraphs and keisen-table documents (got ${doc.kind})`);
    for (const variant of recipe.samples.filter(item => item.id !== 'baseline' && item.id !== 'control')) variant.layoutReadback = sample.layoutReadback;
  }
  // Reuse execution validators for bounds, minimum target lengths and
  // combinations. Validation and compilation therefore have identical gates.
  try { expandExperiment(recipe); } catch (error) { fail(sample.id,error.message); }
  // CR-023: Ichitaro's own exports of the verified sample, made after the run from its JTD.
  // They are not part of the Recipe (an unchanged Recipe for every sample), only of the job.
  const references = sample.references ? normalizeReferences(sample.references,(where,message)=>fail(sample.id,`${where}: ${message}`)) : null;
  return {sampleId:sample.id,recipeFile:`${sample.id}.recipe.json`,outputSampleId:sample.id,
    baselineSampleId:'baseline',...(sample.control?{controlSampleId:'control'}:{}),capabilities:[...used],...(references?{references}:{}),recipe};
}

const MAX_JOBS = 200;
export function compileCatalog(input) {
  assertJsonData(input);
  validateSchema(input,SAMPLE_SCHEMA);
  // CR-018: a sample with variants stands for its combinations (and an optional control).
  // The expanded samples are validated against the Schema again, as ordinary samples.
  const {samples:expanded, origin} = expandVariants(input.samples, fail);
  if (expanded.length > MAX_JOBS) fail('catalog',`expands to ${expanded.length} samples; at most ${MAX_JOBS} (variants included)`);
  if (origin.size) validateSchema({...input,samples:expanded},SAMPLE_SCHEMA);
  const catalog = {...structuredClone(input),samples:structuredClone(expanded)};
  const ids = new Set();
  for (const sample of catalog.samples) {
    if (reserved.test(sample.id) || ids.has(sample.id)) fail(sample.id,'duplicate or reserved sample id');
    ids.add(sample.id);
  }
  if (reserved.test(catalog.id)) fail('catalog.id','reserved catalog id');
  for (const sample of catalog.samples) for (const related of sample.relatedSamples ?? []) {
    if (related === sample.id || !ids.has(related)) fail(sample.id,`relatedSamples must refer to a different sample in this catalog: ${related}`);
  }
  // repeat:n runs the same request n times as separate jobs (<id>-r1..rn), each
  // with its own baseline, to observe run-to-run variation.
  const jobs = catalog.samples.flatMap(sample => {
    const variant = origin.get(sample.id);
    const job = {...compileSample(sample),...(variant ? {variant} : {})}, count = sample.repeat ?? 1;
    if (count === 1) return [job];
    return Array.from({length:count},(_,k)=>({...job,sampleId:`${sample.id}-r${k+1}`,recipeFile:`${sample.id}-r${k+1}.recipe.json`,requestSampleId:sample.id,repeat:k+1,recipe:structuredClone(job.recipe)}));
  });
  if (jobs.length > MAX_JOBS) fail('catalog',`expands to ${jobs.length} jobs; at most ${MAX_JOBS} (repeats included)`);
  // request.json keeps the request as written; each job of a variant names where it came from.
  return {schemaVersion:1,compilerVersion:1,applicationVersion:APPLICATION_VERSION,catalog:origin.size?structuredClone(input):catalog,...(origin.size?{expandedCatalog:catalog}:{}),jobs};
}

export function validateCatalog(input) {
  const compiled = compileCatalog(input);
  return {ok:true,schemaVersion:input.schemaVersion,catalogId:input.id,sampleCount:compiled.jobs.length,
    executionSampleCount:compiled.jobs.reduce((n,job)=>n+(job.controlSampleId?3:2),0),capabilities:[...new Set(compiled.jobs.flatMap(job=>job.capabilities))],
    expectedEvaluation:'not-performed',prerequisiteEvaluation:'not-performed'};
}

export async function loadCatalog(filename) {
  try { return JSON.parse((await fs.readFile(filename,'utf8')).replace(/^\uFEFF/,'')); }
  catch (error) { throw Object.assign(new Error(`Cannot read Sample Catalog: ${error.message}`),{code:'ERR_SAMPLE_INPUT'}); }
}

const json = value => JSON.stringify(value,null,2)+'\n';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export async function writeCompilation(input,directory) {
  const compiled = compileCatalog(input); // Complete validation before any writes.
  const destination = path.resolve(directory);
  await fs.mkdir(destination); // Exclusive destination; never overwrite earlier work.
  const requestBytes = json(compiled.catalog);
  await fs.writeFile(path.join(destination,'request.json'),requestBytes,{flag:'wx'});
  // CR-018: with variants, the samples the request stands for, as compiled.
  const expandedBytes = compiled.expandedCatalog ? json(compiled.expandedCatalog) : null;
  if (expandedBytes) await fs.writeFile(path.join(destination,'expanded-request.json'),expandedBytes,{flag:'wx'});
  const jobs=[];
  for (const {recipe,...job} of compiled.jobs) {
    const bytes=json(recipe);
    await fs.writeFile(path.join(destination,job.recipeFile),bytes,{flag:'wx'});
    jobs.push({...job,recipeSha256:hash(bytes)});
  }
  const manifest={schemaVersion:compiled.schemaVersion,compilerVersion:compiled.compilerVersion,
    applicationVersion:compiled.applicationVersion,catalogId:compiled.catalog.id,
    requestFile:'request.json',requestSha256:hash(requestBytes),...(expandedBytes?{expandedRequestFile:'expanded-request.json',expandedRequestSha256:hash(expandedBytes)}:{}),jobs};
  await fs.writeFile(path.join(destination,'compilation.json'),json(manifest),{flag:'wx'});
  return {ok:true,directory:destination,manifestPath:path.join(destination,'compilation.json'),...validateCatalog(input)};
}
