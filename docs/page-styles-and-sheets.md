# ページスタイルとシート（CR-021、0.32.0）

段落の文書に、名前付きのページスタイルと、その切り替え（`pageStyles`・`pageStyleSwitches`）、メインシートのほかのシート（`sheets`）を書けます。例は [例 45](../examples/agent/45-page-styles-and-sheets.json)、実装は [page-styles.mjs](../src/page-styles.mjs) と [sheets.mjs](../src/sheets.mjs) です。どちらも、ほかの要素（ヘッダー・段組・段落書式・枠・図枠・脚注・スタイル）とは組み合わせず、互いにだけ組み合わせられます。文書全体の用紙・字数行数・フォントなど（`page`・`style`・`font`）は使えます。

## ページスタイル

```json
"pageStyles": [ { "name": "横", "paper": "A4", "orientation": "landscape", "marginsMm": { "top": 20, "bottom": 20, "left": 20, "right": 20 } },
                { "name": "行送り", "paper": "A4", "orientation": "portrait", "marginsMm": { "top": 25, "bottom": 25, "left": 25, "right": 25 }, "chars": 36, "lines": 30 } ],
"pageStyleSwitches": [ { "paragraph": 1, "style": "行送り" }, { "paragraph": 3, "style": null } ]
```

| 項目 | 一太郎の命令 |
|---|---|
| 定義（3 つまで） | `AddPageStyleMode(名前)` → `PageStylePaper("<用紙> 単票・縦方向／横方向")` → `PageStyleMargin(上,下,左,右,1)` → `PageStyleLayout(字数,行数,,,,1,1)`（`chars`・`lines` のとき）→ `AddPageStyle()` |
| 切り替え（4 つまで） | 段落（0 始まり、1 以上）の頭から文書の終わりまでを段落の範囲にして（`RangeMode(3)`・`RangeStart()`・`JumpEnd()`・`RangeEnd(1,1)`）、`PageStyle(名前)`。`style: null` は `CancelPageStyle()`（文書のスタイルに戻す）。後の切り替えは、その段落から上書きする |
| 読み戻し（保存前と再読込後） | `GetPageStyleList(1)` に定義した名前がすべてあること。各段落の頭の字で `GetPage()` と、名前を省いた `GetPageStylePaper()`・`GetPageStyleMargin()`・`GetPageStyleLayout()`（カーソルの位置のページスタイル。ページスタイルのない段落では文書のスタイル） |

- 切り替えた段落は新しいページから始まります。照合では、各段落のページが「1 + それまでの切り替えの数」であることも確かめます。
- `GetString` は、切り替えた段落の前と文書の終わりに空の行（切り替えの行）を返します。本文はこの空の行を除いて比べます（`bodyComparison` は `page-style-body-without-switch-lines`）。`NextParagraph` は切り替えの行を段落に数えません。
- 段落の途中から始まる範囲にページスタイルを設定すると、一太郎はその段落の頭から適用しました。そこで切り替えは段落ごとにしか書けません。
- `chars`・`lines` を省いたページスタイルは、一太郎が付ける字数・行数のまま（A4 横・余白 20mm では 40 字 40 行）で、照合しません。
- ページスタイルの段組（`PageStyleColumns`、段組の書式）・フォント・ページ飾り・袋とじは作っていません。

## シート

```json
"sheets": { "mainCaption": "本文", "added": [ { "caption": "別紙一", "text": "別紙一の本文です。\n二行目です。" } ], "current": 2 }
```

- 空のシートを足す命令はありません。足すシートごとに、ツールが本文を UTF-8（BOM つき）のテキストファイルに書き、`AddSheet(<ファイル>,"",10,"Auto")`（テキスト形式で読み込む一太郎シート）で足して、`ChangeCurrentSheet(i)` → `CurrentSheetItem(キャプション)` で名前を付けます。本文は書式のない行だけです（8 行・各 60 字まで）。
- `current` は保存するときのカレントシート（左から 1、2、…。既定は 1 のメインシート）です。保存の直前に `ChangeCurrentSheet(current)` し、開き直した文書がそのシートで開くことを確かめてから、ほかの読み戻しのためにメインシートに戻ります。
- 読み戻し（保存前と再読込後）: `GetSheetCount()`、各シートの種類（1 メイン、2 一太郎シート）とキャプション（`GetCurrentSheetItem()`）、足したシートの本文の行（`GetString(1)`）。
- `--pdf` では、シートのある試料は PDF Catalog と同じく、シートごとの PDF も作ります（受け渡しの `samples/<id>/sheet-<i>.pdf`）。既定の `document.pdf` と CR-023 のページ画像は、保存したときのカレントシートのものです。

## 実機で確かめたこと（2026-11-21、一太郎2026）

- 試料 9 件（`cr021-page-styles-r1`、`--pdf`、ページ画像つき）はすべて `VERIFIED`。文書と同じ値のページスタイル・字数行数の違い・A4 横・3 回の切り替え（A4 横 → B5 縦 → 文書のスタイル）・シート 1〜3 枚（カレントシートはメイン・2 枚目・いちばん右）・ページスタイルとシートの組み合わせ。
- ページ画像の大きさで用紙が分かる: A4 縦 794 × 1123、A4 横 1123 × 794、B5 縦 688 × 971（96dpi）。PDF のページ数は切り替えの数 + 1。
