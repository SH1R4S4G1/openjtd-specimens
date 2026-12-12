# 一太郎自身の書き出し（references、CR-023、0.30.0）

保存した JTD を、一太郎自身の書き出し（Word・OpenDocument・RTF・HTML・テキスト・ページ画像・旧版の一太郎形式）でも返します。Sample Catalog では試料の `references`、PDF Catalog では文書の `references` で指定します。実装は [references.mjs](../src/references.mjs) です。

## 指定

```json
"references": ["word", "odt", "page-images", { "kind": "page-images", "scalePercent": 200, "format": "jpeg" }]
```

ただし同じ種類は 1 回だけです（上の例の `page-images` は、文字列か物のどちらか 1 つ）。

| 種類 | 一太郎の命令 | ファイル | 中身 |
|---|---|---|---|
| `word` | `SaveDocument` 保存形式 20（MS-Word形式） | `word/document.doc` | RTF（一太郎 2026 は MS-Word 形式で RTF を `.doc` に書く） |
| `odt` | 保存形式 22（OpenDocument形式） | `odt/document.odt` | ODF の zip（`mimetype` が `application/vnd.oasis.opendocument.text`） |
| `rtf` | 保存形式 15 | `rtf/document.rtf` | RTF |
| `html` | 保存形式 16、テキストコードセット `UTF8` | `html/document.html` | HTML（BOM つき UTF-8） |
| `text-utf8`・`text-sjis`・`text-jis`・`text-euc`・`text-unicode` | 保存形式 10、テキストコードセット `UTF8`・`ShiftJIS`・`JIS`・`EUC`・`Unicode` | `text-*/document.txt` | テキスト（UTF-8 は BOM つき、Unicode は UTF-16LE） |
| `page-images` | `SaveAsImageHTML`（画像形式保存）。対用紙比率 `scalePercent`（25〜400、既定 100）、画像ﾌｧｲﾙ形式 `format`（png・jpeg・gif、既定 png）。ページ送りボタンなし、クリッカブルマップなし | `page-images/page001.png` と `page001.htm`（ページごと） | 画像と、それを表示する HTML |
| `jtd-ver7`・`jtd-ver6`・`jtd-ver5`・`jtd-ver4` | 保存形式 70・60・50・40 | `jtd-ver7/document.jfw`・`.jbw`・`.jaw`・`.jsw` | Ver.7 は OLE の複合ファイル、Ver.4〜6 は `DOC` と NUL 5 つで始まる形式 |

- 一太郎は、Word（`.doc`）・PowerPoint（`.ppt`）・Ver.7（`.jfw`）・Ver.6（`.jbw`）・Ver.5（`.jaw`）・Ver.4（`.jsw`）では、渡した名前の拡張子をこれに置き換える。そこで、はじめからその拡張子で名前を付ける。
- DOCX はない。説明書の保存形式の一覧のほかの番号（2〜100）は「引数の値が不適切です。」で断られ、`Document.SaveAs` の保存形式も一太郎・テキスト・RTF・HTML だけだった。
- Ver.4〜6 は、固定の枠（または余白に置ける行に付く枠）のある文書を「固定枠または余白配置可能な行付き枠があるため、指定した形式では保存できません。」で、罫線枠の中の字があふれる文書を「1頁46行目で、罫線枠内の文字があふれるため指定した形式では保存できません。」で断る。
- 一太郎の ODT の zip は `Configurations2/` から始まり、`mimetype` は 6 番目にある（ODF の決まりの先頭ではない）。中身の確かめは中央ディレクトリから `mimetype` を探す。

## 書き出し方

- 試料（または文書）とは別のマクロ実行を 1 回。Sample Catalog では試料が `VERIFIED` か `READBACK_MISMATCH` になった後（`--pdf` のときは PDF の後）、PDF Catalog では PDF が保存できた（`PDF_SAVED`）後。
- 書き出しごとに、`WarningMode(0)` → `OpenDocumentFile`（JTD を開き直す）→ 書き出し → `Close(3)`（保存せずに閉じる）。どれも自分の `try` の中で、一太郎が断った書き出しは理由（`message`）とともに `status: "failed"` になり、次の書き出しへ進む。開き直すのは、`SaveDocument` が開いている文書の名前を書き出したファイルに変えるため（前の書き出しの影響を次に持ち込まない）。
- マクロの前と後で JTD の SHA-256 を比べる（違えば Sample Catalog では `references.error`（`ERR_REFERENCES_JTD_CHANGED`）、PDF Catalog では `JTD_CHANGED`）。
- 書き出したファイルは中身の先頭を確かめる（上の表の「中身」）。違えば `failed`。ページ画像は画素の大きさを読み、`dpi`（96 × `scalePercent` / 100）と、その解像度での用紙の大きさ（`paperMm`）を記録する。
- 時間の上限は 60 秒 + 書き出し 1 つにつき 30 秒（300 秒まで）。

## 記録と受け渡し

`execution-results.json` の各試料（各文書）の `references`:

```json
{"directory":"…/references/deco-shape-4","method":"each reference from the saved JTD opened again …",
 "items":[{"kind":"word","method":"MS-Word形式 (SaveDocument format 20; …)","status":"saved","files":[{"path":"word/document.doc","bytes":6385,"sha256":"…","content":"rtf"}],"content":"rtf"},
  {"kind":"page-images","scalePercent":100,"format":"png","status":"saved","dpi":96,
   "files":[{"path":"page-images/page001.htm","bytes":362,"sha256":"…","content":"html"},{"path":"page-images/page001.png","bytes":11369,"sha256":"…","content":"png"}],
   "pages":[{"page":1,"path":"page-images/page001.png","widthPx":794,"heightPx":1123,"content":"png","paperMm":{"width":210.1,"height":297.1}}]}],
 "jtdSha256":"…","jtdSha256AfterClose":"…","jtdUnchanged":true,"durationMs":5123}
```

- Sample Catalog: 結果の隣の `references/<試料>/<種類>/…`。受け渡しでは `samples/<id>/references/<種類>/…`。頼んだ書き出しのどれかが `failed` か `references.error` なら、実行の `ok` は false（試料の `reasonCode` は変えない）。`references.error`（結果の分からない終わり方を含む）なら、そこで止まる。
- PDF Catalog: `references/<文書>/<種類>/…`、受け渡しでは `documents/<id>/references/<種類>/…`。`package-manifest.json` の文書に、書き出しごとの `status` と受け渡しのパス。断られた書き出しがあると `REFERENCE_FAILED`（`reasonCode` は `MACRO_ERROR`、次の文書へ進む）。時間切れは PDF と同じく止まる。
- 書き出しを選ばない試料・文書は、今までと同じ（Recipe・`compilation.json`・package）。

## 実機で確かめたこと（2026-11-21、一太郎2026）

- ダイアログ: `WarningMode(0)` を呼ばなくても、Word・OpenDocument・Ver.7・HTML の書き出しでダイアログは出なかった。断られた書き出しもダイアログではなく、マクロの誤りとして `try` で受けられた。
- ページ画像: ページごとに 1 枚、PDF のページ数と同じ数。A4 で 100% 794 × 1123、150% 1191 × 1684、200% 1587 × 2245、400% 3175 × 4490、25% 198 × 281 画素（96dpi × 比率。PNG に書かれる解像度は比率によらず 96dpi）。枠・枠飾り・ページ番号も描かれる。
- 枠飾りの形: ページ画像には種類ごとの形が描かれる（21 種類の見た目は [枠](frames.md) の表）。Word（RTF）と OpenDocument には形が残らず、どの種類も同じ四角のテキストボックス（OpenDocument は `draw:frame` と `draw:text-box`、黒の 0.04cm の線と背景の色。RTF は `shapeType` 202）になる。
- Word は RTF の書き出しと、版の数（`\version`）と時刻を除いて同じ（枠のある新規の文書では最後に空の段落が 1 つ多い）。
- 時間: 書き出し 3 つで約 3.5 秒、11 個で約 7.5 秒、14 ページの既存の文書で 10 個で約 13 秒。
