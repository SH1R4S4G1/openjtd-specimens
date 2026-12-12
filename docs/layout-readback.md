# 組版の読み戻し（layout.json、CR-019、0.29.0）

一太郎が組んだ後の本文の各字と枠の位置を読み、`layout.json` に書きます。Sample Catalog では試料の `layoutReadback`、PDF Catalog では文書の `layoutReadback`（どちらも `lines` か `characters`）で指定します。実装は [layout-readback.mjs](../src/layout-readback.mjs) です。

## 読み方

- Sample Catalog: 保存して開き直した文書で、本文の段落を `NextParagraph(1)` で順に進み、各字で `GetPage`・`GetRow`・`GetColumn`・`GetPosition(1)`（カーソルの上端）・`GetPosition(2)`（下端）を読みます。要求した本文と同じ字であることも確かめ、違えば `READBACK_MISMATCH`（差分の `phase` は `layout`）。`text`・`paragraphs` の文書（タブなし、30000 字まで）で使えます。
- PDF Catalog: PDF を保存した後、同じマクロの中で、文書の頭から字を順に読みます（本文は分からないので、照合はしません）。段落の終わりでは `NextParagraph(1)` で次の段落へ進みます（`CursorRight` は行の空いたところを進んでしまう）。読み戻しは自分の `try` の中で、失敗しても PDF とシートの PDF は残り、`layoutError` に理由を書きます。文書は最も長い時間（300 秒）を持ちます。
- 罫線表の文書（CR-034、0.43.0）: セルの字でキャンバスの本文が変わるので、Sample Catalog でも PDF Catalog と同じく、要求の本文を使わずに文書の頭から終わりまで読みます。罫線だけの行には字がないので出ません。
- どちらも、読む前に編集画面のタイプを記録して、イメージ編集（`EditingScreenType(1)`）にします。ドラフト編集の画面では `GetPosition` が「ドラフト編集画面では実行できません。」で止まるためです（既存の文書には、ドラフト編集で開くものがある）。文書は保存せずに閉じます。
- 文字に付く枠（CR-017）の位置には、カーソルの空きが 1 つあり、字の種類は段落の終わりと同じ 10 です。本文が分かるときは段落の最後の字より前の空きを、分からないときは `GetCharacterInformation` の文字付き枠が TRUE の空きを飛ばします。
- ジャスティフィケーションなしの文書では、字を追い出した行の終わりの空いた升目と行の先が、カーソルの空きの並びになります（字の種類は 0、文字付き枠ではない。CR-028）。40 字の行が 38 字で止まった `line-ends-no-justify` では、次の行の頭の字の前に空きが 4 つ続いた。本文が分かるときは、1 つの字の前の空きを 128 まで飛ばし（0.34.1。最も広い文書スタイル 100 字の 1 行と行の先の空きより多い。0.34.0 までは 3 で、4 つ目の空きを字として読み、後ろの字がずれた）、飛ばした数を `skippedSlots` に残します。本文が分からない読み方は、種類 0 の空きを `CursorRight` で進むので、もともと上限がありません（同じ文書で 295 字すべてを読んだ）。実機の回は [line-ends-no-justify](../runs/2026-11-23T06-59-35-994Z-016cf1d3/index.html)（0.34.1、組版を確かめる 43 ジョブの回で、すべて `VERIFIED`）。
- 枠は `SelectFrameID` で ID 1 から順に選び（Sample Catalog は枠の数 + 5 まで、10 以上、PDF Catalog は 30 まで）、`GetFramePosition` が配列を返した ID の枠の名前・ページ・左端・上端・幅・高さを記録します（ない ID を選ぶと何も選ばれない）。

## layout.json の形

```json
{"schemaVersion":1,"mode":"lines","unit":"mm","origin":"paper top-left; …","writingMode":"horizontal","editingScreen":{"opened":1,"walked":1},
 "paragraphs":[{"index":2,"characters":20,"stepMm":3.75,"lines":[{"page":1,"row":3,"offset":0,"length":20,"top":[30,41.84],"bottom":[30,45.54],
   "segments":[{"offset":0,"length":2,"startMm":30,"lastMm":33.75,"endMm":37.5},{"offset":2,"length":18,"startMm":67.5,"lastMm":131.25,"endMm":135}]}]}],
 "characters":[{"paragraph":2,"offset":0,"char":"丙","page":1,"row":3,"column":1,"top":[30,41.84],"bottom":[30,45.54]}],
 "frames":[{"id":1,"name":"frame-a","page":1,"left":37.5,"top":44.81,"width":30,"height":25.16}]}
```

- 座標は用紙の左上からの mm。`top` はカーソルの上端、`bottom` は下端の `[x, y]`。縦書きでは `x` が行の位置（左へ減る）、`y` が行の中の位置で、`top` が行の右側、`bottom` が左側です。
- `lines` は段落ごとの行（ページと行番号が同じ字のまとまり）。1 つの行は、字の送りがその段落のふつうの送り（`stepMm`、送りの中央値）の 1.5 倍を超えて空くところで `segments` に分かれます（枠の横で行が 2 つに分かれるとき）。`endMm` は最後の字の位置にふつうの送りを足したもので、最後の字の幅の見積もりです。
- `characters` は `mode: "characters"` のときだけ。飛ばしたカーソルの空きの数は `skippedSlots`。
- 本文の外（枠の中の字、ヘッダー・フッター、脚注）は読みません。枠の編集モードでは一太郎がカーソルの命令を受け付けない（「レイアウトボックス編集中は、実行できません。」）ためです。表（罫線）の中の字は本文の字として読みます。

渡し方: Sample Catalog は結果の隣の `layout/<試料>.json`（`execution-results.json` の `layout` にハッシュ）、受け渡しの `samples/<id>/layout.json`。PDF Catalog は `layout/<文書>.json`、受け渡しの `documents/<id>/layout.json`。

## 実機で確かめたこと（2026-11-21、一太郎2026）

- 時間: 1 字あたり約 3ms（10000 字の新規文書を `NextParagraph(1)` で進んで約 30 秒）。段落ごとに文書の頭から `NextParagraph(p)` で行くと、後ろの段落ほど遅くなる（10000 字で 124 秒）。既存の文書では、19055 字の文書がマクロ全体で約 75 秒、5527 字の文書が約 51 秒。
- 枠（両側、本文の左から 2 字、幅 30mm）の横の 5 行は、どれも 2 つに分かれた（左は 30〜37.5mm、右は 67.5mm から。枠は 37.5〜67.5mm）。
- 記録した字の位置（`top` の x）は、一太郎が保存した PDF の同じ字の位置と、比べた 453 字（行の頭の字と枠の文書の全字）すべてで 0.2mm 以内（最大 0.021mm）。PDF のベースラインは、カーソルの下端より 0.39〜0.47mm 上。
- 文字に付く枠の文書と、両側の枠の文書を、本文を知らない読み方（PDF Catalog）で読んでも、本文を知る読み方と同じ 160 字・同じ枠になった。
