// CR-039: empty paragraphs after a table or a text, and the page Ichitaro counts. The empty
// paragraphs are part of the body text (the last `count` paragraphs). Before save and after
// reopen each of them is reached with NextParagraph and its page, line and position recorded,
// and so is the document end (JumpEnd): the last of them must be the document end, which
// proves they are there; the page of the end is the page count Ichitaro has laid out.
export const TRAILING_LIMITS = Object.freeze({ count: 5 });
const check = (ok, message) => { if (!ok) throw new Error('Trailing paragraphs: ' + message); };

export function trailingParagraphIndexes(text, count) {
  check(Number.isInteger(count) && count >= 1 && count <= TRAILING_LIMITS.count, `count must be 1..${TRAILING_LIMITS.count}`);
  const paragraphs = text.replace(/\r\n|\r/g, '\n').split('\n');
  check(paragraphs.length > count && paragraphs.slice(-count).every(p => p === ''), 'the text must end with that many empty paragraphs');
  return Array.from({ length: count }, (_, i) => paragraphs.length - count + i);
}

export function trailingMacro({ text, count, q }) {
  const indexes = trailingParagraphIndexes(text, count);
  const line = (key, expr) => `%result.LinePrint(${q(key + '=')} & ${expr})`;
  const where = 'GetPage() & "/" & GetRow() & "|" & %tp(' + q('X方向位置') + ') & "," & %tp(' + q('Y方向位置') + ')';
  function snapshot(stage) {
    const out = ['%phase="trailing-' + stage + '"'];
    for (const p of indexes) out.push('CancelMode()', 'CancelAllRange()', 'JumpStart()', `NextParagraph(${p})`, '%tp=GetPosition(1)', line(`trailing.${stage}.${p}`, `GetCharacterType() & "|" & ${where}`));
    out.push('CancelMode()', 'CancelAllRange()', 'JumpEnd()', '%tp=GetPosition(1)', line(`trailing.${stage}.end`, where), 'JumpStart()');
    return out;
  }
  return { snapshot };
}

export function verifyTrailing(meta, { text, count }) {
  const indexes = trailingParagraphIndexes(text, count), differences = [], snapshots = {};
  for (const stage of ['before-save', 'reopened']) {
    const read = key => { const v = meta[`trailing.${stage}.${key}`]; check(typeof v === 'string', 'missing readback ' + key); return v; };
    const paragraphs = indexes.map(p => { const [type, at, xy] = read(p).split('|'); return { paragraph: p, characterType: type, at, position: xy }; });
    const [endAt, endXy] = read('end').split('|');
    // An empty paragraph reads no character: its slot is the paragraph end (type 10) or, for the last, the document end.
    for (const item of paragraphs.slice(0, -1)) if (item.characterType !== '10') differences.push({ phase: stage, field: `trailing.${item.paragraph}.characterType`, expected: '10', actual: item.characterType });
    if (paragraphs.at(-1).at !== endAt || paragraphs.at(-1).position !== endXy) differences.push({ phase: stage, field: 'trailing.end', expected: `the last empty paragraph at the document end (${endAt})`, actual: paragraphs.at(-1).at });
    snapshots[stage] = { paragraphs, end: { at: endAt, position: endXy }, pages: Number(endAt.split('/')[0]) };
  }
  if (JSON.stringify(snapshots['before-save']) !== JSON.stringify(snapshots.reopened)) differences.push({ phase: 'reopened', field: 'trailing', expected: snapshots['before-save'], actual: snapshots.reopened });
  return { snapshots, differences, proof: { version: 1, count, paragraphs: indexes, pages: snapshots.reopened.pages, passed: !differences.length,
    scope: 'Each empty paragraph after the body reached with NextParagraph (page, line, position) and the document end (JumpEnd), before save and after reopen; the last empty paragraph must be the document end. pages is the page of the document end, the page count Ichitaro has laid out.',
    limitations: ['Whether a page that holds only empty paragraphs is printed is read from the PDF, not from a getter'] } };
}
