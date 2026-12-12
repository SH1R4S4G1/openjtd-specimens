// CR-019: the laid-out position of the body text and of the frames, read from the
// document Ichitaro has laid out. GetPosition(1) and (2) give the top and bottom of the
// cursor in mm from the paper's top-left (help t26m9j1q); GetPage, GetRow and GetColumn
// give the page, line and column. In vertical writing x is the line (decreasing to the
// left) and y runs down it; top is the line's right side and bottom its left side.
// Observed on Ichitaro 2026 (tmp/cr019-probe): stepping to the next paragraph with
// NextParagraph(1) walks about 3ms per character (10000 characters in about 30s); in a
// frame's editing mode the cursor commands are refused, so frame text is not walked; a
// missing frame id selects nothing, so a frame exists when GetFramePosition is an array.
export const LAYOUT_MODES = Object.freeze(['lines', 'characters']);
// skips: the empty cursor slots skipped before one character (below); more than a whole line
// of the widest document style (Schema documentStyle.chars, at most 100) and the slots past its end.
export const LAYOUT_LIMITS = Object.freeze({ characters: 30000, frameIds: 30, skips: 128 });

// GetPosition is refused in draft editing (ドラフト編集画面では実行できません。, a PDF Catalog document
// that opened in it): the walk records the editing screen and switches to image editing (1).
const screen = ['%lscreen=GetEditingScreenType()', '%result.LinePrint("layout.screen=" & %lscreen)', 'if %lscreen <> 1 then', 'EditingScreenType(1)', 'end if'];
const position = q => [`%la=GetPosition(1)`, `%lb=GetPosition(2)`, `%lx=%la(${q('X方向位置')}) & "|" & %la(${q('Y方向位置')}) & "|" & %lb(${q('X方向位置')}) & "|" & %lb(${q('Y方向位置')})`];
const record = (key, q, character = 'GetCharacter()') => [...position(q), `%result.LinePrint(${key} & "=" & %ls & "|" & ${character} & "|" & GetPage() & "|" & GetRow() & "|" & GetColumn() & "|" & %lx)`];
// Where the text is known, an empty cursor slot before one of the paragraph's characters is
// not a character: skip it and count it (skippedSlots). A character frame's anchor is one
// such slot just before its character (CR-017), and it reads as character type 10 like a
// paragraph end. 0.34.1 (CR-028): the unfilled end of a line that is not justified is a run
// of them, character type 0 (justification off, a 40-character line that pushed 九、」。 to
// the next line kept 38 characters, and the cursor stepped through 4 empty slots, columns 39
// to 42, before 九; 0.34.0 stopped after 3 and read the fourth as a character). The walk of an
// unknown body (below) has no such limit and steps over type-0 slots with CursorRight.
const skipEmpty = ['%ls=0', 'do', `if %ls >= ${LAYOUT_LIMITS.skips} then`, 'exit do', 'end if', 'if GetCharacter() <> "" then', 'exit do', 'end if', 'CursorRight(1)', '%ls=%ls+1', 'loop'];
function frameIds(q, count) {
  const out = [];
  for (let id = 1; id <= count; id++) out.push('CancelMode()', 'CancelAllRange()', 'JumpStart()', `SelectFrameID(${id})`, '%lf=GetFramePosition()', 'if IsArray(%lf) then',
    `%result.LinePrint("layout.frame.${id}=" & GetFrameID() & "|" & %lf(${q('ページ番号')}) & "|" & %lf(${q('左端')}) & "|" & %lf(${q('上端')}) & "|" & %lf(${q('幅')}) & "|" & %lf(${q('高さ')}) & "|" & GetFrameName())`,
    'CancelSelectFrame()', 'end if');
  return out;
}

/** The walk of a body whose paragraphs are known (a Sample Catalog sample), then the frames. */
// groups (CR-035 ②): 縦中横 ranges of the text, [start, end) in LF-separated character indices. Each is one
// cursor position whose GetCharacter is empty; it is recorded once for each of its characters.
export function layoutMacro({ text, q, frameIds: count = 10, groups = [] }) {
  const normalized = text.replace(/\r\n|\r/g, '\n'), paragraphs = normalized.split('\n');
  const out = ['%phase="layout"', ...screen, 'CancelMode()', 'CancelAllRange()', 'JumpStart()'];
  let base = 0;
  for (const [p, paragraph] of paragraphs.entries()) {
    if (p) out.push('NextParagraph(1)');
    const own = groups.filter(g => g.start >= base && g.end <= base + paragraph.length).map(g => [g.start - base, g.end - base]).sort((a, b) => a[0] - b[0]);
    base += paragraph.length + 1;
    if (!paragraph.length) continue;
    // CR-030: a tab reads as an empty slot of character type 9; in a paragraph with tabs it
    // is recorded as a tab character (Char(9)) rather than skipped. Other paragraphs keep the walk.
    const step = paragraph.includes('\t')
      ? ['if GetCharacterType() = 9 then', '%ls=0', ...record(`"layout.${p}." & %lk`, q, 'Char(9,5)'), 'else', ...skipEmpty, ...record(`"layout.${p}." & %lk`, q), 'end if']
      : [...skipEmpty, ...record(`"layout.${p}." & %lk`, q)];
    let from = 0;
    for (const [start, end] of [...own, [paragraph.length, paragraph.length]]) {
      if (start > from) out.push(`for %lk = ${from} to ${start - 1}`, ...step, 'CursorRight(1)', 'next');
      if (end > start) { out.push('%ls=0'); for (let k = start; k < end; k++) out.push(...record(`"layout.${p}.${k}"`, q, q(paragraph[k]))); out.push('CursorRight(1)'); }
      from = end;
    }
  }
  out.push(...frameIds(q, count), 'CancelMode()', 'CancelAllRange()', 'JumpStart()');
  return out;
}

/** The walk of a document whose text is not known (a PDF Catalog document), then the frames. */
export function layoutWalkMacro({ q, limit = LAYOUT_LIMITS.characters, frameIds: count = LAYOUT_LIMITS.frameIds }) {
  return ['%phase="layout"', ...screen, 'CancelMode()', 'CancelAllRange()', 'JumpEnd()', '%lep=GetPage()', '%ler=GetRow()', '%lec=GetColumn()', 'JumpStart()', '%lp=0', '%lk=0', '%ln=0', '%ls=0', 'do',
    'if GetPage() = %lep and GetRow() = %ler and GetColumn() = %lec then', 'exit do', 'end if',
    `if %ln >= ${limit} then`, '%result.LinePrint("layout.truncated=1")', 'exit do', 'end if',
    // An empty slot is a character frame's anchor (文字付き枠, skipped), a paragraph end (type 10:
    // go to the next paragraph, CursorRight would walk the blank line) or another blank slot.
    'if GetCharacter() = "" then', '%lci=GetCharacterInformation()', `if %lci(${q('文字付き枠')}) then`, 'CursorRight(1)', '%ls=%ls+1', 'else',
    'if GetCharacterType() = 10 then', 'NextParagraph(1)', '%lp=%lp+1', '%lk=0', '%ls=0', 'else', 'CursorRight(1)', '%ls=%ls+1', 'end if', 'end if', 'else',
    ...record('"layout." & %lp & "." & %lk', q), '%lk=%lk+1', '%ln=%ln+1', '%ls=0', 'CursorRight(1)', 'end if', 'loop',
    '%result.LinePrint("layout.count=" & %ln)', ...frameIds(q, count), 'CancelMode()', 'CancelAllRange()', 'JumpStart()'];
}

const median = list => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const round = v => Math.round(v * 100) / 100;
/**
 * The layout from the macro result. With text (a sample), every character read must be the
 * requested one; differences name the paragraph and offset. Lines group the characters of a
 * paragraph by page and row; a line splits into segments where the step to the next
 * character is more than 1.5 times the paragraph's usual step (a frame beside the line).
 */
export function buildLayout(meta, { mode, text = null, vertical = false }) {
  const differences = [], paragraphs = [], characters = [];
  const expected = text === null ? null : text.replace(/\r\n|\r/g, '\n').split('\n');
  const keys = Object.keys(meta).filter(key => /^layout\.\d+\.\d+$/.test(key)).map(key => key.split('.').slice(1).map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const count = expected ? expected.length : (keys.length ? keys.at(-1)[0] + 1 : 0);
  for (let p = 0; p < count; p++) {
    const chars = keys.filter(([q]) => q === p).map(([, k]) => {
      const [skipped, char, page, row, column, tx, ty, bx, by] = meta[`layout.${p}.${k}`].split('|');
      return { offset: k, char, skipped: Number(skipped), page: Number(page), row: Number(row), column: Number(column), top: [Number(tx), Number(ty)], bottom: [Number(bx), Number(by)] };
    });
    if (expected) {
      if (chars.length !== expected[p].length) differences.push({ phase: 'layout', field: `paragraph.${p}.characters`, expected: expected[p].length, actual: chars.length });
      for (const c of chars) if (c.char !== expected[p][c.offset]) differences.push({ phase: 'layout', field: `paragraph.${p}.${c.offset}`, expected: expected[p][c.offset], actual: c.char });
    }
    const along = c => vertical ? c.top[1] : c.top[0];
    const steps = chars.slice(1).map((c, i) => c.page === chars[i].page && c.row === chars[i].row ? along(c) - along(chars[i]) : null).filter(v => v !== null && v > 0);
    const step = median(steps) ?? 0;
    const lines = [];
    for (const c of chars) {
      const line = lines.at(-1);
      if (!line || line.page !== c.page || line.row !== c.row) lines.push({ page: c.page, row: c.row, offset: c.offset, length: 1, top: c.top, bottom: c.bottom, segments: [{ offset: c.offset, length: 1, startMm: round(along(c)), lastMm: round(along(c)) }] });
      else {
        const segment = line.segments.at(-1), gap = along(c) - segment.lastMm;
        if (step && gap > step * 1.5) line.segments.push({ offset: c.offset, length: 1, startMm: round(along(c)), lastMm: round(along(c)) });
        else { segment.length++; segment.lastMm = round(along(c)); }
        line.length++;
      }
    }
    // The end of a segment: its last character's start plus the usual step (an estimate for the last character's advance).
    for (const line of lines) for (const segment of line.segments) segment.endMm = round(segment.lastMm + step);
    paragraphs.push({ index: p, characters: chars.length, stepMm: round(step), lines });
    if (mode === 'characters') for (const c of chars) characters.push({ paragraph: p, offset: c.offset, char: c.char, page: c.page, row: c.row, column: c.column, top: c.top, bottom: c.bottom, ...(c.skipped ? { skippedSlots: c.skipped } : {}) });
  }
  const frames = Object.keys(meta).filter(key => /^layout\.frame\.\d+$/.test(key)).map(key => {
    const [id, page, left, top, width, height, ...name] = meta[key].split('|');
    return { id: Number(id), name: name.join('|'), page: Number(page), left: Number(left), top: Number(top), width: Number(width), height: Number(height) };
  }).sort((a, b) => a.id - b.id);
  const layout = { schemaVersion: 1, mode, unit: 'mm', origin: 'paper top-left; GetPosition(1) is the top of the cursor and GetPosition(2) its bottom',
    writingMode: vertical ? 'vertical' : 'horizontal', ...(meta['layout.screen'] !== undefined ? { editingScreen: { opened: Number(meta['layout.screen']), walked: 1 } } : {}), ...(meta['layout.truncated'] === '1' ? { truncated: true } : {}),
    paragraphs, ...(mode === 'characters' ? { characters } : {}), frames,
    limitations: ['Frame text, headers, footers and footnotes are not walked; a frame\'s editing mode refuses the cursor commands', 'endMm of a segment is its last character\'s position plus the paragraph\'s usual step, an estimate of that character\'s advance', 'Segments split where the step to the next character is more than 1.5 times the usual step; a wide character or a large space can also split'] };
  return { layout, differences, summary: { mode, paragraphs: paragraphs.length, lines: paragraphs.reduce((n, p) => n + p.lines.length, 0), characters: paragraphs.reduce((n, p) => n + p.characters, 0), frames: frames.length, passed: !differences.length } };
}
