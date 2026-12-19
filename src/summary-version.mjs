// The version text Ichitaro writes into a saved JTD (CR-012). The comments
// property (6) of the OLE property set /\x05SummaryInformation reads
// "一太郎 2026-8/Pro/Government 文書" ("圧縮文書" for a compressed document);
// the text between the two words is returned as it is. It seems to name the
// versions the saved form is for (every sample made here has the same one), so it
// does not identify the Ichitaro that was used: that is src/ichitaro-build.mjs.
import { readCfb } from './cfb.mjs';

const STREAM = JSON.stringify(['\x05SummaryInformation']);
const COMMENTS = 6, VT_LPSTR = 30;

/** The version text, or null when the JTD does not have one or cannot be read. Nothing is guessed. */
export function summaryVersionString(jtd) {
  try {
    const stream = readCfb(jtd)?.streams.get(STREAM)?.bytes;
    if (!stream) return null;
    const section = stream.readUInt32LE(44); // offset of the first property set
    for (let i = 0, count = stream.readUInt32LE(section + 4); i < count; i++) {
      if (stream.readUInt32LE(section + 8 + i * 8) !== COMMENTS) continue;
      const at = section + stream.readUInt32LE(section + 12 + i * 8);
      if (stream.readUInt32LE(at) !== VT_LPSTR) return null;
      const bytes = stream.subarray(at + 8, at + 8 + stream.readUInt32LE(at + 4));
      const text = new TextDecoder('shift_jis', { fatal: true }).decode(bytes).replace(/\0+$/, '');
      return /^一太郎 (.+) (?:圧縮)?文書$/.exec(text)?.[1] ?? null;
    }
    return null;
  } catch { return null; } // not a compound file, or a damaged one
}
