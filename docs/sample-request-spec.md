# OpenJTD用 Sample Catalog v1

この仕様は、OpenJTDの解析器を改善・回帰検証するために、正規の一太郎で生成するJTD試料を要求する契約です。OpenJTD側AIは**必要な文書の最終状態とテスト意図**をJSONにします。一太郎の操作手順、マクロ、内部API、実行順序は書きません。Windows側が検証・変換・生成を担当します。

## 渡すもの

UTF-8 JSON（BOM可）のSample Catalogを1ファイルで渡します。JSON Schemaは [sample-catalog.schema.json](../schemas/sample-catalog.schema.json)、能力一覧は [capabilities.json](../capabilities.json)、正しい完成例は [examples/agent](../examples/agent) です。この3点と本書を同じリリースから取得してください。外部パッケージや一太郎をインストールせず、Node.js 22以上で検証できます。

能力ごとの一覧・document kind・指定場所・パラメータの型/必須性/enum/値域/制限は [自動生成Capability詳細表](generated/sample-capabilities.md) を参照してください。本書は共通概念と書き方を説明し、能力追加のたびに完全な一覧を追記しません。

`capabilities.json` の `status: "implemented"` **かつ** `requestSupported: true` の能力だけを要求できます。実装済みでもSample Catalogに公開していない能力があります。各 `parametersSchema` は正式Schema内の対応する定義を指し、`limitations` は検証の限界を説明します。実装済みは、全値域を実機検証済みという意味ではありません。

## Catalogと試料のフィールド

すべてのオブジェクトは未知フィールドを拒否します。必須以外は省略可能ですが、`null`での代用はできません（`expected[].value`だけはnull可）。

| 場所・フィールド | 必須 | 型・意味 |
|---|---|---|
| root.schemaVersion | ○ | 整数 `1`。要求契約のバージョン |
| root.id | ○ | Catalogの識別子 |
| root.samples | ○ | 試料要求の配列、1～200件 |
| sample.id | ○ | Catalog内で一意の試料識別子 |
| sample.title | ○ | 人間向けの名前、1～200文字 |
| sample.purpose | ○ | OpenJTDで何を確かめるか、1～2000文字 |
| sample.feature | ○ | 検証の中心となる能力IDを1つ。documentに実際に含まれている必要がある |
| sample.document | ○ | 下記の本文または罫線表 |
| sample.expected | ○ | `{ "property": "意味のある属性名", "value": 値 }` の配列、1～32件 |
| sample.testIntent | — | `parse` / `regression` / `boundary` / `comparison` |
| sample.tags | — | 重複しない文字列配列、0～20件、各1～80文字 |
| sample.prerequisites | — | フォント・対象環境等の前提条件を表す文字列配列、0～20件、各1～300文字 |
| sample.relatedSamples | — | 同じCatalog内の別試料IDの配列、重複・自己参照不可、0～20件 |

識別子は小文字英字で始まる1～60文字の小文字英数字・ハイフンです。`baseline`、Windowsの予約デバイス名（`con`、`nul`、`com1`等）は使用できません。

`expected[].property` は1～200文字の属性名、`value` は文字列・有限数値・真偽値・nullです。例の `range[2:4].ruby.reading` は比較対象を示すラベルで、実行可能な式や標準化済みのOpenJTDパス構文ではありません。`document` の項目を指すラベルは、`document` からの相対パスで書くことを勧めます（例：`style.chars`、`pageNumber.position`、`range[2:4].ruby.reading`。先頭に `document.` は付けません）。例には `table.rows`、`header.top.left.text` のように対象の名前で始まるラベルもあります。本ツールは `property` を解釈しないので、どの書き方も検査はしません。現在は値をそのまま保持し、解析後の比較器へ引き渡します。期待値と文書の整合は作成者が確認してください。検証コマンドは期待値の正しさ、前提条件の充足、OpenJTDのPASS/FAILを判定しません。

## 文書の指定

本文の基本形は `{ "kind": "text", "text": "甲乙対象丙丁" }` です。本文は最大60000字で、LF で区切った空でない段落を含められます。範囲注釈の start / end はLFを1文字として数える位置で、範囲は1つの段落の中に置きます。0.42.0 から、2000字までの本文は `writingMode: "vertical"` でも複数段落と範囲注釈を使えます（CR-035、[例 56](../examples/agent/56-vertical-text.json)）。0.44.0 から、縦書きの本文の範囲を縦中横にする `tate-chu-yoko`（1〜8 字、値はなし）を置けます。`paragraphs` の文書も `writingMode: "vertical"` にでき、段落の書式（行揃え・字下げ・段落間・改行幅）・本文の段組・レイアウト枠・範囲注釈を使えます（[例 58](../examples/agent/58-vertical-paragraphs.json)）。2000字を超える本文（CR-003、[例](../examples/agent/32-long-text.json)）は横書きだけで、段落は1000個までです。範囲注釈を置けますが、1文字ずつ読み戻すのは注釈を置いた段落だけで（合わせて2000字まで）、ほかの段落の文字の属性は読みません。本文全体は1文字ずつではなく、読み戻した行をつないだ文字列、各段落の終わりが行の区切りに一致すること、段落の先頭・末尾の文字と段落の数で確かめます。フォント等を指定する場合は詳細表の指定場所とSchemaに従います。フォント名を推測せず、Windows側で利用できることを前提条件に記します。未指定属性は環境に依存します。

0.49.0 から、`keisen-table` の `blankLinesAfter` と `text` の `trailingBlankLines`（どちらも 0〜5）で、表や本文の後ろに空の段落を置けます。その段落と文書の終わりのページ（一太郎が数えたページ数）を読み戻します（CR-039、[例 62](../examples/agent/62-trailing-blank-lines.json)）。

0.47.0 から、ヘッダー・フッターに `print: false` を書くと、文字列を入れたまま「付ける」を外して保存します（印刷に出ない。CR-037、[例 60](../examples/agent/60-header-footer-print.json)）。PDF Catalog の文書に `headerFooterReadback: true` を書くと、開いた文書のヘッダー・フッターの設定を保存せずに読みます。0.50.0 から、`typesettingReadback: true` を書くと、開いた文書の体裁・書体・余白の設定（文書スタイル、ページスタイルごと、各ページの頭、枠ごと）を保存せずに読みます（CR-041、`execution-results.json` の文書の `typesetting`）。0.51.0 から、ヘッダー・フッターの `position` に `left-margin`・`right-margin`（文字列は `top`・`center`・`bottom`）、`marginMm`（距離）、`sizePt`（欄の字の大きさ）を書けます（CR-042、[例 63](../examples/agent/63-header-side-slots.json)）。0.53.0 から、文書の `font` に `scaleXPercent`（横拡大率）と `scaleYPercent`（縦拡大率）を書けます（50〜200%、CR-044、[例 64](../examples/agent/64-document-font-scale.json)）。0.54.0 から、文書の `font` に `westernName`（欧文フォントの書体の名前か 10）を、範囲の書体（`character-font`）に `westernName` を書けます（CR-045、[例 65](../examples/agent/65-character-western-font.json)）。

0.46.0 から、`paragraphs` の文書の本文の段組（`columns`、文書全体）は、段落の書式と範囲注釈がなければ本文を 4000 字（1 段落 1000 字）まで持てます。`breaks`（4 つまで）で段落の頭に改段（`kind: "column"`）か改ページ（`kind: "page"`）を置けます（CR-036、[例 59](../examples/agent/59-section-columns.json)）。`beforeParagraph` は区切りで始まる段落（0 から数える）です。

範囲属性は任意の `annotations` 配列に記述します。各要素は `capability`、`range`、`parameters` が必須です。`range` は `{ "start": 2, "end": 4, "text": "対象" }`。位置は0始まりのUTF-16単位、endは対象を含まない位置で、textは本文の該当部分と完全一致させます。現在の範囲本文はBMP限定のため通常の文字数と一致します。能力IDとparametersを推測せず、詳細表の同じ分岐から選びます。

意味上の注意として、密着割付と数値字間は別機能です。均等割付の有無を確認できても、幅の正しさまで検証できるとは限りません。ルビの読みは明示し、自動推測しません。各能力の省略時の扱いと検証の限界は詳細表のlimitationsを確認してください。下線・取消線・文字囲み・罫線表の線種（1〜15）と文字の塗りつぶし（1〜107）の番号は一太郎のもので、見た目は本ツールが同定しません。下線・文字の塗りつぶし・罫線表の線種は、[見本のCatalog](../examples/agent/36-decoration-swatches.json)を `ichitaro-request` に `--pdf` を付けて実行し、出力されたPDFで確かめてください（PDFの出方は一太郎と環境によるもので、本ツールは検証しません）。

ルビの文字揃え（alignment）と上下配置（placement）は別の属性です。均等配置では左右位置の指定は適用対象外になります。[文字揃えの完成例](../examples/agent/08-ruby-alignment.json)を参照してください。

ふりがなの書体（`fontName`）と色（`color`、`R255G0B0` の形）は 0.24.0 から指定できます（CR-015、[色と書体の例](../examples/agent/38-ruby-color-font.json)）。どちらも一太郎の `Ruby` の引数にそのまま渡し、`GetRubyDecoration` の読み戻しが同じ文字列であることを確かめます。省略すると引数も省き（一太郎の「標準」。読み戻しは書体が `標準`、色が空）、その値は記録しますが照合はしません。書体は Windows 機に入っている和文の書体を、一太郎が返す名前で書いてください（`ＭＳ ゴシック`。`MS Gothic` も受け付けられますが `ＭＳ ゴシック` と読み戻すので `READBACK_MISMATCH` になります）。入っていない書体や和文でない書体（`Arial` など）は一太郎が「引数の値が不適切です。」で受け付けず、その試料は `MACRO_ERROR` で止まります。ふりがなのスタイル（太字など）は指定できません。

文字の上下の位置（ベースシフト）は 0.26.0 から `character-base-shift` で指定できます（CR-022、[例 40](../examples/agent/40-line-spacing-base-shift.json)）。`parameters` は `{ "value": 33, "unit": "percent" }` の形で、正の値が上です。`mm` は -176.4〜176.4、`percent`（文字の大きさに対する割合）は -200〜200 の整数です（一太郎は -30.5% を -30% として保存するので、小数は受け付けません）。範囲のすべての文字で、`GetCharacterAttribute` のベースシフト量と単位を保存前と再読込後に照合します。上下付き文字・組み文字・縦中横は、文字の位置（カーソルの位置）を足したり1つにまとめたりするので、まだ公開していません（CR-022 の回答）。

範囲の重なりは属性が異なっても拒否します（0.48.0 から、まったく同じ範囲の `character-spacing` と `character-decoration` の下線、`character-size` と `emphasis-mark` の 2 組だけは重ねられます。字間・大きさを先に、下線・傍点を後に当てます。CR-038、[例 61](../examples/agent/61-two-annotations-same-range.json)）。たとえば同じ範囲に文字色（`character-color`）と塗りつぶし（`character-decoration` の `fill`）を重ねることもできないので、本文では塗りつぶしの上に文字色を指定した文字（たとえば濃度の高い塗りつぶしの上の白い文字）を要求できません。罫線表のセルでは、`cells[].attributes` の `textColor` と `fill` を併用できます。隣接範囲、別々の範囲属性、文書フォントと範囲属性の併用は可能です。annotationsの配列順序に操作順の意味はありません。要求は文書の最終状態を表し、解除・変更の操作履歴は内部Execution Recipeの責務です。未公開の能力を内部実装から推測して要求しないでください。

0.35.0 からは、範囲に傍点（`emphasis-mark`: `kind` 1＝｀・2＝・）を付けられます（CR-031、[例 49](../examples/agent/49-emphasis-marks.json)）。一太郎の傍点はこの 2 種類だけです。`color` は省けます。書くと範囲の文字色になり、傍点もその色で描かれます（`AsideDot` の色の引数は文字色で、飾り色ではない）。そのため、字と違う色の傍点は作れず、同じ範囲に `character-color` を重ねることもできません。

文書種別ごとに構造が異なります。たとえば空の罫線表の要求を、一般的な表編集や本文と自由に併用できる契約と解釈してはいけません。詳細表のdocument kindとSchemaの分岐を確認してください。

罫線表の `cells` は、行・列を1始まりで指定したセルの最終属性集合です。同じセルの重複指定は拒否し、セルと属性の並び順はコンパイラが正規化します。指定しなかったセル属性は環境から継承し、設定操作による対象外セルへの漏れも読み戻しで検査します。`fill: 0` 等は最終状態の指定であり、設定後に解除する履歴を意味しません。[セル属性の完成例](../examples/agent/09-table-cell-attributes.json)と生成詳細表を参照してください。

表は最大4行10列です。`rowHeights`（通常行単位2〜4、合計9以下）と `columnWidths`（半角単位の2以上。0.57.0 より前は偶数の2〜40）は行・列ごとの最終寸法、`merges` は重ならない結合矩形（最大4、`from` が左上・`to` が右下）です。セルの `text` は結合後のセル幅から決まる 幅/2−1 字以内（0.55.0 より前は 4 字以内も）の、空白を含まない1行の文字です。0.55.0 から、セルの字に均等割付（`cells[].annotations` の `evenly-spacing`、幅は半角の桁）を付けられ、表の後ろに字のある段落（`trailingParagraphs`）を置けます（CR-046、[例 66](../examples/agent/66-keisen-cell-evenly.json)）。結合セルは左上の位置で指定し、内側の位置を指定すると拒否します。2×2以下で既定寸法・結合なしの表は従来の経路で処理し、線種・線色を省略できます。それ以外（3行・3列以上、寸法指定、結合）は線種・線色の明示が必要です。結合・文字・属性の合計は、3行・3列以上または結合を含む表で15、それ以外で7までです。読み戻しでは観測グリッド全点の8方向の罫線、全セルの属性、セルごとの物理行の文字を保存前と再読込後に照合します。分割・行列の追加削除の履歴は内部Recipeの責務です。[表の構造の完成例](../examples/agent/29-table-structure.json)を参照してください。

0.34.0 からは、表を本文の幅いっぱいまで広げられます（CR-010、[例 47](../examples/agent/47-wide-keisen-tables.json)）。罫線はどれも半角の桁の真ん中に引かれ、`leftOffset` は表の左の線の半角の桁（本文の左の端の桁が 0。線は端から (2×leftOffset+1)/4 字の所）です。省くと今までと同じ 2 です。表の右の線は行の中（文書の字数×2 の半角の桁まで）に収めます。本文の端そのものと、1/4 字の偶数の位置は、半角の桁の格子にないので作れません。幅 2 の列には字は入りません。

同じ版から、`ruleGaps` で横の線の一部を消せます（CR-027、[例 48](../examples/agent/48-keisen-rule-gaps-and-line-spacing.json)）。`rule` は横の線の番号（0 が上、`rows` が下）、`from`・`to` は表の左の線からの半角の桁です。ほかの操作をすべて終えた後に罫線モードの消去（`Keisen(0)`）で消し、線を区間に分けて描いたときと同じレコードになります。読み戻しは全点の 8 方向なので、消した区間の端の角の形も確かめます。内側の線を消すと上下のセルが 1 つの領域になり（列の範囲が同じセルだけ）、セルの字はその領域の行（間の線の行は空）として読みます。外側の線を消すと、その線の行もセルの字の行に入ります。セルの属性はセルごとのままです。

`lineSpacing` は、ページ 1 の本文の行（文書の頭から数える。表の前の段落、表の上の行、線の行、表の中の行）に改行幅を付けます。`type` は `wider`・`narrower`（［改行幅］の「広く」「せまく」。改行幅のない行から自由 % の 110%・90%）か、CR-022 の種類と `free`（`unit`・`amount`。行合計はない）です。1 行ずつ付けます（範囲で複数の行に付けると最後の行のレコードが半端になり、getter では見分けられないため）。表の前の段落と表のすべての行の改行幅を保存前と再読込後に照合し、送り（mm）は記録します。

0.36.0 からは、表ではない本文罫線を `document.kind: "body-rules"` で要求できます（CR-032、[例 50](../examples/agent/50-body-rules.json)）。`rules` は 8 本までの横か縦の線で、両端（ページ 1 の行 1〜11 と半角の桁 1〜79）と線種 1〜15・色を書きます。空の本文に要求の順に引き、後の線が前の線に重なるとその区間の線種と色が置き換わります。線種の番号は罫線表と同じ `Keisen` の番号です。読み戻しは、いちばん遠い点の後に 1 行・1 桁の余白を残したキャンバスの全点の 8 方向です。位置で置く罫線（作図の線・斜めの線・矢印）は、作るマクロの命令がないので要求できません。線の太さは線種で決まり、別には指定できません。

0.56.0 からは、罫線表（`keisen-table`）と本文罫線（`body-rules`）の文書に、罫線モードのカーソル位置を書けます（CR-047、[例 67](../examples/agent/67-keisen-cursor-position.json)）。`cursorColumn` は `half-width`（既定）か `full-width`、`cursorRow` は `normal`（既定）か `between-lines` で、`KeisenMode` の 1 つ目と 2 つ目の引数に当たります（3 つ目はいつも 1）。位置は今までどおり半角の桁と本文の行で数え、全角では縦の線が半角の桁の右の端（本文の左の端から 2x/4 字）、行間では横の線が行と次の行の間に来ます。全角ではセルの字が半角の桁 1 つ分、線と消した区間が半分だけ右へずれます。カーソル位置を選んだ表は線種・線色の明示が必要で、`allowPageBreak`・`lineSpacing`（どちらとも）と、`ruleGaps`（行間と）は、試していないので拒否します。全角のカーソルは行の最後の半角の桁（40 字の行で桁 80）に置けないので、全角の表の右の線は桁 79 までです。照合の結果に、使った 3 つの引数が残ります。数え方は [罫線表の Recipe](keisen-recipes.md) の「罫線モードのカーソル位置」にあります。

0.57.0 からは、罫線表の縦の線ごとに列のカーソル位置を選べます（CR-048、[例 68](../examples/agent/68-keisen-line-cursors.json)）。`columnLineCursors` は、左から順に縦の線の数（列の数 + 1）だけの `half-width` か `full-width` の並びで、線ごとの `KeisenMode` の 1 つ目の引数になります。数え方は CR-047 と同じです。横の線は、隣り合う線の間ごとに、両方の線のちょうど上で終わるように引きます（両方が違うときは、全角の部分と半角の 1 桁に分けます）。`cursorColumn` とは一緒に書けません（`cursorRow` は書けます）。セルの字は左の線の後ろから始まり、右の線の 1 つ前の桁まで入るので、字の入る広さは幅 − 1 桁（左の線が全角なら幅 − 2 桁）、容量はそこに入る全角の字の数です（偶数の幅では今までどおり幅/2 − 1 字）。均等割付もこの広さに収めます（`cursorColumn` が `full-width` の表でも、0.56.0 より 1 桁狭くなります）。0.57.0 から `columnWidths` は奇数でも、40 を超えてもよく、行に収まることが上限です。全角の線を行の最後の半角の桁に置く並びと、`ruleGaps`・`allowPageBreak`・`lineSpacing` との組み合わせは拒否します。照合の結果に、線ごとの引数と、横の線の引き方が残ります。

0.40.0 からは、罫線表の前に空の行（`blankLinesBefore`）を置いて表を押し下げ、`allowPageBreak: true` で表を 2 ページ目へ続けられます（CR-029、[例 54](../examples/agent/54-table-across-pages.json)）。行の高さは 8 行まで、合計 24 行まで（0.43.0 からは `allowPageBreak` がなくても 24 行、CR-034）です。一太郎は行を 1 行ずつ詰め、行の枠（改行幅の分）が入らないときだけその行から次のページへ出すので、表の行は高さによらずページの下で分かれます。このとき表の各行とセルが組まれたページと行を記録し、`lineSpacing` の `line` は段落の番号になります。

0.43.0 からは、`writingMode: "vertical"` で縦書きの罫線表を作れます（CR-034、[例 57](../examples/agent/57-vertical-keisen-table.json)）。行・列・行の高さ・列の幅・結合・セルの字・`leftOffset`・線種・`ruleGaps`・`lineSpacing` は横書きと同じ文書の並びで書きます。一太郎は表の行を右から左への縦の帯にし、列を上から下へ並べ、セルの字を縦に書きます（`leftOffset` は行の頭、つまり上からの位置）。罫線表にも `layoutReadback` を付けられます（罫線だけの行には字がないので出ず、字のある行の位置が出ます）。0.45.0 から、セルの字の大きさ（`cells[].sizePt`、6〜36pt）を指定でき、縦書きの表も `allowPageBreak` で 2 ページ目へ続けられます。

## 正しい完成例

最小の本文試料:

```json
{
  "schemaVersion": 1,
  "id": "text-catalog",
  "samples": [{
    "id": "text-only",
    "title": "本文のみ",
    "purpose": "OpenJTDが本文を復元できることを確認する",
    "feature": "plain-text",
    "expected": [{"property": "text", "value": "解析用の本文"}],
    "document": {"kind": "text", "text": "解析用の本文"}
  }]
}
```

ルビ試料:

```json
{
  "schemaVersion": 1,
  "id": "ruby-catalog",
  "samples": [{
    "id": "ruby-reading",
    "title": "範囲付きルビ",
    "purpose": "読みと本文範囲の対応を解析する",
    "feature": "ruby",
    "expected": [{"property": "range[2:4].ruby.reading", "value": "たいしょう"}],
    "document": {
      "kind": "text",
      "text": "甲乙対象丙丁",
      "annotations": [{
        "capability": "ruby",
        "range": {"start": 2, "end": 4, "text": "対象"},
        "parameters": {"reading": "たいしょう"}
      }]
    }
  }]
}
```

Few-shot用の完成ファイルは [examples/agent](../examples/agent) にあります。公開能力ごとの例の存在とvalidationはcheckで検査します。

## 間違った要求

以下は不正な断片です。完成例への追加や置換をしてはいけません。

| 断片 | 不正な理由 |
|---|---|
| `"feature": "auto-ruby"` | 存在しない能力を推測している |
| 一覧で `requestSupported: false` のIDをfeatureに指定 | 内部実装の有無にかかわらず外部要求には使えない |
| `"macro": "Ruby(...)"` | Schemaにない実行手順のフィールド |
| `"document": {"kind":"text","text":"本文","operations":[]}` | Execution Recipeの内部フィールドを混入している |
| 詳細表のmaximumを超える値を指定 | Schemaの値域外 |
| `"range": {"start":2,"end":4,"text":"別物"}` | 本文の該当部分と不一致（意味的検証で拒否） |

## Validationと受け渡し

```sh
node bin/ichitaro.mjs validate examples/agent/03-ruby.json
```

成功時は標準出力に `ok: true` のJSON、終了コード0。失敗時は標準エラーに `ok: false` と `error.code`、`message`、可能なら `path` を出し、終了コード1にします。Schemaの誤り（`ERR_SAMPLE_SCHEMA`）の `path` は `$.samples[0].document.annotations[1].parameters` のようなJSON上の場所です。`kind`・`capability` のように分岐を決めるフィールドの値が既知なら、その分岐の中の誤りをその場所で示し（例：`$.samples[0].document.annotations[1].parameters: unknown field bold`）、未知なら受け付ける値を列挙します（例：`unknown capability "Bold"; supported: character-scaleX, …`）。そのフィールドがない値や、どの分岐とも決まらない値は `must match exactly one supported structure` で示します。数値の範囲、文字列の長さ、配列の件数の誤りは受け付ける範囲と実際の値を、文字列の形式の誤りは受け付ける形と実際の値を示します（例：`$.samples[0].document.rows: must be between 1 and 4 (got 5)`、`$.samples[0].title: string length 0 is outside 1..200 (got "")`、`$.samples[0].document.annotations[1].parameters.color: does not match the required form: Color as R<0-255>G<0-255>B<0-255> in decimal without leading zeros or spaces, for example R0G0B0 or R255G0B0 (got "red")`。形はSchemaの `description` の最初の文で、`description` がなければ正規表現で示します。文字列の値は先頭40字までを示します）。文は `pattern` の要約なので、文に合う値が拒否されたときは細部をSchemaの `pattern` で確かめてください。試料ごとの意味的検証の誤り（`ERR_SAMPLE_SEMANTIC`）は試料IDで始まります。範囲の誤りは、注釈の添字（配列での順番、0始まり）、要求した `text`、その位置にある実際の文字（終端が始端以前のときを除く）、本文の長さを示します（例：`annotations[2].range: text "重要" is not the text at [5,7) (found "注意"; body length 24; start counts from 0 and end is exclusive)`）。JSON解析 → Schema検証 → ID・参照・本文範囲・能力・組合せの意味的検証 → 内部計画の検証まで行います。一太郎は起動しません。成功したCatalogをWindows側へ渡してください。

validate成功は生成時の成功保証ではありません。フォント、既定スタイル、属性による折り返しなどの環境依存があり、保存前・再読込後の本文や属性が一致しなければWindows側は失敗として報告します。

Node APIは `validateCatalog(catalog)`（検証要約）と `compileCatalog(catalog)`（独立した要求コピーとRecipe群）です。いずれも [src/sample-catalog.mjs](../src/sample-catalog.mjs) からimportできます。純粋なJSONデータを受け付け、入力は変更しません。

Schemaだけを使う外部検証器はJSON Schema Draft 2020-12、ECMAScript Unicode正規表現に対応させてください。Schema単独ではID参照や本文との一致などを判定できないため、受け渡し前には上記CLIによる検証も必要です。

`schemaVersion` とアプリケーションの `applicationVersion` は別です。前者は要求の互換性、後者は実装リリースを識別します。Schemaが未対応のバージョンなら拒否し、推測で移行しません。能力を増減した場合は同じ配布物のSchema・能力一覧で再検証します。既存のExecution Recipeも `schemaVersion: 1` ですが別形式であり、このvalidateの入力ではありません。

## 文書スタイルの要求

[文書スタイルの例](../examples/agent/10-document-style.json) は `document.style` に設定を置きます。名前付き文字・段落スタイルとは別の、文書全体のレイアウトです。横書き・A4単票縦・游明朝（標準）10.5ポイントを基準とし、`font`（名前・`sizePt`）の上書きやannotationsと組み合わせられます。`font.sizePt` は文書スタイルの文字サイズで、文字書式ではありません。

`layoutPriority` が `counts` なら字数・行数、`spacing` なら字間・行間が必須です。四辺の余白も必須です。字間・行間はパーセント、余白はmmで指定します。字数は 0.5 字単位です（Schema の `multipleOf: 0.5`）。一太郎は 39.5・40.5 などを設定して保存・再読込後も保ちますが、39.25・39.75・39.9 などほかの端数は `DocumentStyleLayout` が「引数の値が不適切です」で受け付けないため、検証で拒否します（どちらの優先でも同じ。2026-11-08 の実機）。字間は整数で指定してください。一太郎は小数のパーセントも受け付けますが、字の送りを丸めて保存し、getterは整数のパーセントしか返さないため、小数の指定は照合できず `READBACK_MISMATCH` になります。従属する側の数値は省略すると一太郎が計算し、観測値として記録します。明示した数値は基準値と同じ値でも照合し、一太郎が補正した場合は成功扱いにしません。実際の値域は用紙・フォントなどに依存するため、Schema内の値でも組合せによって実機で不一致になることがあります。

用紙選択、縦書き、見開き印刷、袋とじはこの公開APIの指定対象外です。設定値の読み戻しと本文一致を検証しますが、物理的な配置や画面の再現を保証するものではありません。

一太郎の新規文書の形をそのまま使うときは、`style` の代わりに `document.styleSource: "new-document"` を置きます（[例](../examples/agent/31-new-document-style.json)、CR-001）。基準試料・試料のどちらでも文書スタイルのsetterと `SetDocumentStyle()` を呼ばないので、画面上の値が同じでも、`style` で既定値を明示した文書とは保存値が違うことがあります。`kind: text` だけで、`style`・`font`・`page`・`writingMode`・`columnFormat`・`pageNumber`・`typesetting` とは組み合わせません。範囲の注釈は使えます。文書スタイルのgetterの値は保存前と再読込後に記録して両者の一致だけを確かめ、要求値とは照合しません。結果は一太郎の環境（新規文書のテンプレート）に依存します。

## 省略したルビ・罫線属性とページ番号

[省略と明示指定の例](../examples/agent/11-application-defaults.json) のように、ルビの `placement`・`sizeMm`・`distanceMm`・`alignment`、罫線表の `lineType`・`color` を省略すると、対応するマクロ引数も省略します。一太郎の公開APIの既定動作を利用し、このアプリの値を補いません。罫線は一太郎の現在の設定に依存するため、試料の再現条件を固定したい場合は明示してください。

省略したルビサイズはgetterで空値（NIL）になる場合があります。その場合、数値に変換せず自動設定状態として記録し、保存・再読込での保持を確認します。具体的なサイズが数値で検証できたとは扱いません。罫線は描画位置・線の存在と観測値の保持を検証します。明示した属性の値との照合、範囲外への漏れの検査は継続します。

従来の外部要求で省略していた属性の結果は変わる可能性があります。以前の値を再現する場合はルビ `placement: above`・`sizeMm: 3`・`distanceMm: 0`・`alignment: distributed`、表 `lineType: 1`・`color: R0G0B0` を明示してください。

`text`・`paragraphs` 文書で `pageNumber` を省略すると、一太郎の新規文書のページ番号の既定がそのまま入ります。このアプリは値を補いません。ページ番号の設定値（位置・余白・開始番号・飾り文字列など）は保存前と再読込後に読み戻して記録し、両者の一致だけを確かめます（要求値がないので照合はしません）。一太郎 2026 でPDFを目視した例では、ページの下に「- 1 -」が印字されました。印字される文字そのものにはgetterがなく、本ツールは検証しません。ページ番号が要らない試料には `"pageNumber": {"position": "none"}` を書いてください（[ページ番号の例](../examples/agent/24-page-number.json) の `no-page-number`）。`keisen-table`・`footnotes` 文書と `styleSource: "new-document"` の文書には `pageNumber` を書けないので、一太郎の既定のままになります。

0.60.0 から（CR-051）、縦組の文書（`writingMode: "vertical"`）では `pageNumber.verticalKanji: true` で番号を漢数字にできます。位置は `left-top`・`left-middle`・`left-bottom`・`right-top`・`right-middle`・`right-bottom` か `none` です。一太郎は漢数字のオン・オフで位置の番号 1〜6 の意味を入れ替えるので、このアプリが名前を番号に直します。横書きの文書の漢数字、漢数字に上下の位置、漢数字なしに左右の位置は、作る前に断ります（断られた直後の一太郎は当てにならないため）。`verticalKanji` を書いた試料（`false` も）は、文字組をページ番号より先に設定し、`GetDocumentStyleFootnote` の「縦組脚注マーク表示」も読みます（漢数字をオンにすると 0 から 1 に変わったため）。`pageNumber.distribution: true` はページ振り分けで、偶数ページの位置が左右反対になります（どの位置でも一太郎は受け付けました。中央の位置では印刷は変わりません）。PDF で見た限り、漢数字は 1 桁ずつ印刷され（12 は 一二）、飾りの文字列は保存されても印刷されません。

0.60.0 から（CR-052）、`pageNumber.marginInch` で距離をインチで書けます。単位は文書スタイルの距離（ページ番号・余白・ページ飾り・段間・脚注・体裁の区切りマージン）で 1 つの設定なので、文書の余白などもインチで読み戻されます。そのため、ページ番号は文書スタイルの最後（余白と字数・行数の後）に設定し、余白は mm の値を 0.01 インチ単位の近いほうに直して比べます（0〜100 mm の整数で、一太郎の読み戻しと一致を確かめました）。インチの試料では、基準の余白も 4 つとも確かめ、6 つの単位がすべて 2 になったことも確かめます。`kind: "text"` の文書だけで、`columnFormat` とは組み合わせられず、`style` の余白は整数の mm に限ります。

0.61.0 から（CR-054）、`pageNumber.decoration` に全角の字（BMP の字。制御文字・書式文字・私用領域・未割り当て・結合文字・空白類は除き、全角の空白は使えます）を書けます。長さは 17 字までです。一太郎は 18 字以上の飾りを、全角でも ASCII でも、エラーを出さずに無視して既定の「- ? -」のままにするので、作る前に断ります。全角の字は `GetDocumentStylePage` がそのまま返しました。PDF で見た限り、番号に置き換わるのは半角の `?` だけで、全角の「？」はそのまま印刷されました（印刷は検証しません）。

0.61.0 から（CR-057）、`pageNumber.setLast: true` で、mm の距離のページ番号もインチの試料と同じ順番（文書スタイルの最後、余白と字数・行数の後）に設定できます。文書の値は変えず、命令の順番だけを変える指定です。インチの試料と単位だけが違う対照を作るためのもので、余白は 4 つとも整数の mm で確かめ、6 つの単位がすべて 1 であることも確かめます。マクロは、インチの試料と単位の引数（とエラー報告用の段階の名前）だけが違います。`kind: "text"` の文書だけで、`columnFormat` とは組み合わせられません。`marginInch` と一緒に書いても何も変わりません。

0.62.0 から（CR-058）、`pageNumber.unitOnly` で、距離の値を渡さずに単位だけをインチにできます。`"inch"` はページ番号の命令（`DocumentStylePage(,,2)`）、`"inch-by-margins"` は余白の命令（`DocumentStyleMargin(,,,,2)`）を使います。単位は 6 つの距離で 1 つの設定なので、どちらでも 6 つともインチになり、保存される文書スタイルは同じです。違うのは命令だけです。ページ番号は今までと同じ場所で設定し、単位の命令は文書スタイルの最後（余白と字数・行数の後）に置きます。確かめるのは、ページ番号の距離が基準文書の mm の値をインチに直した値（18 mm なら 0.71）と同じこと、余白 4 つが mm の値を 0.01 インチ単位に直した値と同じこと、6 つの単位がすべて 2 であることです。保存の前と再読込後の両方で確かめます。

`unitOnly` は `marginMm`・`marginInch`・`setLast` と一緒に書けません。`style` の余白とは一緒に書けます。余白は mm のまま先に設定して mm で確かめ、その後で単位だけを変え、読み戻しはインチに直して比べます。単位の命令は余白の値を渡さないので、`style` に書いた余白は変わりません。余白は整数の mm に限ります。`kind: "text"` の文書だけで、`columnFormat` とは組み合わせられません。単位を mm に戻す指定はありません。戻した文書は、`unitOnly` を書かない試料と同じになるためです。

## 脚注の最終状態

脚注は [公開例](../examples/agent/12-footnotes.json) の document.kind: footnotes と notes 配列で指定します。本文位置は脚注番号を挿入する前の本文に対する、0始まりの段落番号・文字offsetです。脚注IDは重複させず、同じ本文位置への重複指定も拒否します。詳細な範囲・型は正式Schemaと生成一覧を参照してください。

notesは最終状態の集合です。変更後・削除後の集合を要求できますが、過去文書を編集した履歴の証拠にはなりません。実際のadd / modify / remove履歴を保存・再読込して調べる場合は [脚注の内部Recipe](footnotes.md) を使います。内部番号と数字表示は再採番のタイミングが異なる場合があるため、それぞれの観測値と対応ジャンプの結果を記録します。

## 複数段落の文書と構造要素

ヘッダー／フッター、段組、段落属性、枠、脚注を含む文書は document.kind: paragraphs で指定します。text はLF区切りの短い段落です。headerFooter・columns・paragraphFormats・frames・notes を1つ以上書き、許可された組合せなら同じ文書に同時に書けます。font・page・style は文書全体に適用されます。各要素の最終状態を書き、作成手順は書きません。組合せの可否と実機での検証範囲は [機能の組合せ](combinations.md)、例は [公開例](../examples/agent/19-combinations.json) を参照してください。脚注だけの文書は従来の footnotes でも指定できます。

0.61.0 から（CR-053）、`headerFooter` に 2 つの要素の配列（`[{"position": "header", "text": …}, {"position": "footer", "text": …}]`、順は問いません）を書くと、ヘッダーとフッターを両方入れた文書を作れます。どちらも左の欄で、マージンは 20 mm です。ヘッダー、フッターの順に設定し、保存前と再読込後に両方を読み戻して確かめます（左右の余白の位置と配置の設定が変わらないことも確かめます）。本文は 3 段落で、組み合わせられるのは `pageNumber`・`pageBreaks`（3 ページ。各ページで両方を確かめます）・`style` だけです。

`frames` の各枠には、0.27.0 から置き方（`placement`: 固定・行・文字の基準、揃えと距離、余白基準、2・3 ページ目、文字に付く枠のベース位置）、文字よけ（`wrap`: 6 通り・余白・枠飾りをよけるか）、前背面（`layer`）、枠飾り（`decoration`: 種類・線・角・影・背景）を書けます（CR-017、[例 41](../examples/agent/41-frame-placement.json)）。行・文字に付く枠は `left`・`top` を書かず、`placement.paragraph`（と `offset`）で置き場所を指定します。揃えた枠や行・文字に付く枠の位置は一太郎が決めるので、左端・上端は記録だけで照合しません。前背面は一太郎に読み戻す getter がないので記録だけです。枠どうしは重なってもかまいません。詳しくは [枠](frames.md) を参照してください。

枠飾りの背景は、0.41.0 から単色の `color` の代わりにグラデーションの `gradation`（`kind`・`centerXPercent`・`centerYPercent`・`angle`・`centerColor`・`endColor`・`stops`）を書けます（CR-040、[例 55](../examples/agent/55-frame-gradation.json)、[枠の説明](frames.md)）。項目は一太郎の枠飾りグラデーションのままで、向きは種類・中心・角度で表します（線状は中心の線から両側へ変わり、角度 0 が左右、90 が上下）。

0.32.0 からは、名前付きのページスタイル（`pageStyles`: 用紙・向き・余白・字数・行数）と、それを段落から文書の終わりまで適用する切り替え（`pageStyleSwitches`: 段落と名前、`null` で文書のスタイルに戻す）、メインシートのほかのシート（`sheets`: キャプションと本文の行、保存時のカレントシート）を書けます（CR-021、[例 45](../examples/agent/45-page-styles-and-sheets.json)）。切り替えた段落は新しいページから始まり、各段落のページと、そこで効いているページスタイルの値を保存前と再読込後に読み戻します。シートはツールが書くテキストファイルから足します。どちらもほかの要素とは組み合わせず、互いにだけ組み合わせられます。詳しくは [ページスタイルとシート](page-styles-and-sheets.md) を参照してください。

0.31.0 からは、`pictures` に図枠（画像）を 3 つまで書けます（CR-020、[例 44](../examples/agent/44-picture-frames.json)）。画像はツールが作る格子の絵（`image.generate`: 画素の大きさ・色・格子・BMP か PNG）で、写真は使いません。置き方（固定・行・文字、揃えと距離、行の中央）・文字よけ（6 通り・余白・16 種類の文字よけパターン・相似形・型よけ）・前背面は枠と同じ書き方です。画像は 96dpi で入るので、画素の大きさを書かなければ幅・高さにちょうど合う画素で作り、書けば一太郎の枠ズームで幅・高さに縮めます。詳しくは [枠](frames.md) の「図枠」を参照してください。

`paragraphFormats` の各段落には、0.26.0 から改行幅（`lineSpacing`）とベース位置（`basePosition`: `bottom`・`middle`・`top`）も書けます（CR-022、[例 40](../examples/agent/40-line-spacing-base-shift.json)）。改行幅はその段落の行と行の送りで、段落が 1 行のときは見た目が変わりません（段落は 24 字までなので、行を折り返すには `style.chars` を小さくします）。`{ "type": "1/2" }` のような種類（`3/4`・`2/3`・`1/2`・`1/3`・`1/4`・`0`・`ruby`）か、`{ "type": "free", "unit": "mm", "amount": 8 }` の自由指定です。自由指定の `mm`（0〜100）は送りそのもの、`percent`（0〜200）は文書の行送りに対する割合です。`"basis": "total"`（行合計、mm だけ）は段落の行の合計の高さで、一太郎が設定の時点で 1 行の値に直して保存する（2 行の段落で 8mm → 4.3mm）ので、その値は記録だけで照合しません。照合するのは `GetParagraphAttribute` の改行幅の種類・値・単位とベース位置で、改行幅を指定した試料ではすべての段落の `GetLineSpacing`（送りの mm）も記録します。

0.37.0 からは、段落文字サイズ（`characterSize.points`: 3〜72pt、0.1 刻み）も書けます（CR-033、[例 51](../examples/agent/51-paragraph-character-size.json)）。一太郎はその段落の字を段落文字サイズで描きますが、字の送りは文書の字の送りのままで、字の大きさの getter（`GetCharacterAttribute`）は字の大きさを返し続けます。行の高さは段落文字サイズに従います。照合は、ほかの段落の属性と同じ getter の欄（段落文字サイズ）で行います。

0.38.0 からは、タブ位置に揃え（`tabs.kinds`: `left`・`center`・`right`・`decimal`、位置ごと）も書けます（CR-030、[例 52](../examples/agent/52-tab-kinds.json)）。揃えを読む getter がないので、揃えは書いて記録するだけで照合しません。組版の読み戻しで、タブの後の字の位置を確かめられます。リーダー（点線など）はマクロで付けられません。

0.39.0 からは、`paragraphFormats` と `columns` だけ（と範囲注釈）の段落の文書で、1 段落 400 字・全体 2000 字までの長い段落を書けます（ほかの要素の文書は 1 段落 24 字・全体 199 字のまま）。同じ文書に範囲注釈（`annotations`: `character-size`・`character-spacing`）も置けます（CR-033、[例 53](../examples/agent/53-long-paragraphs-and-annotations.json)）。ふりがなは、親字の後にカーソルの空きが増えて段落の照合とぶつかるので、段落の文書には置けません。

0.58.0 からは、カラム単位の字下げ（`indent` の `start`・`end`・`firstLineStart`）を 100 まで書けます（CR-049、[例 69](../examples/agent/69-wide-paragraph-indents.json)）。1 カラムは半角 1 桁で、全角の字は 2 カラムです。`mm` は 10 まで、`firstLineEnd` は -10〜0 のままです。どれかが 10 カラムを超えるときは、全角の字が 1 つ入る余りがあるかを作る前に確かめます。`start` + `end` も、先頭行の `start` + `firstLineStart` + `end` +（`firstLineEnd` の大きさ。先頭行を短くします）も、「1 行の字数 × 2 − 2」まで（40 字なら 78、20 字なら 38）です。1 行の字数は `style.chars` で、書かなければ 40 字とします。ただし、字数が変わる指定（用紙の A5・B5（横書きの横置きは除く）、10.5pt を超える字、横に広げる倍率、字間・行間で決める `style`）があって `style.chars` がない文書は断ります。縦書きでも同じです。10 カラムを超える字下げは、ほかの段落の書式・ヘッダー／フッターとは一緒に使えますが、`columns`・`frames`・`pictures` とは一緒に使えません（段や枠の横は行が短いため）。範囲注釈のある文書では、字下げで行の折り返しが変わると `READBACK_MISMATCH` になります（10 カラムまででも、0.57.0 まででも同じ）。範囲の位置を段落の書式より前に読むためで、折り返しが変わらない長さの段落なら使えます。10 カラムまでの試料は、今までと同じです。

一太郎が丸める値は、0.58.0 から作る前に断ります（CR-049）。読み戻しが指定と一致することがないためです。カラム単位の字下げと、`percent` の段落間と、タブ位置（`mm` も `columns` も）は整数だけ、`mm` の字下げと `mm` の段落間は 0.1 刻みです。0.59.0 から、ページ番号の距離（`pageNumber.marginMm`）も整数の mm だけです（CR-050）。`GetDocumentStylePage` は距離を整数の mm で返します（12.49 は 12、12.5 は 13）。0.60.0 から、距離をインチで書く `pageNumber.marginInch` もあります（CR-052）。0.01 インチの倍数だけで（0〜1.96）、それ以外は作る前に断ります。

試料に `layoutReadback`（`lines` か `characters`）を書くと、0.29.0 から、保存して開き直した文書で本文の各字と枠が組まれた位置（用紙の左上からの mm）を読み、`layout/<試料>.json`（受け渡しでは `samples/<id>/layout.json`）に書きます（CR-019）。行は枠の横で分かれた切れ端（`segments`）に分けて記録します。`text`・`paragraphs` の文書（30000 字まで。0.38.0 からタブのある段落も読み、タブはタブの字として記録する）で使え、1 字あたり約 3ms かかります。PDF Catalog の文書にも同じ指定があります。詳しくは [組版の読み戻し](layout-readback.md) を参照してください。

試料に `references` を書くと、0.30.0 から、`VERIFIED`（か `READBACK_MISMATCH`）になった試料の JTD を、一太郎自身の書き出しでも返します（CR-023、[例 43](../examples/agent/43-reference-exports.json)）。選べるのは `word`（一太郎の MS-Word 形式。中身は RTF の `.doc` で、マクロからは DOCX を作れない）・`odt`・`rtf`・`html`（UTF-8）・`text-utf8`・`text-sjis`・`text-jis`・`text-euc`・`text-unicode`・`page-images`（ページごとの画像。`{ "kind": "page-images", "scalePercent": 200, "format": "jpeg" }` で大きさ 25〜400%・形式 png/jpeg/gif）・`jtd-ver7`〜`jtd-ver4`（旧版の一太郎形式）です。試料とは別のマクロ実行で、書き出しごとに JTD を開き直して書き、保存せずに閉じます。JTD のハッシュは前後で同じであることを確かめます。書き出したものは結果の隣の `references/<試料>/<種類>/`（受け渡しでは `samples/<id>/references/<種類>/`）に入り、`execution-results.json` の `references` に各ファイルのハッシュと、ページ画像の画素の大きさ・解像度が入ります。一太郎が断った書き出し（固定の枠のある文書の Ver.4〜6 など）は、その理由とともに `failed` として記録され、次の書き出しへ進みますが、実行の `ok` は false になります。書き出しを選ばない試料は、今までと同じです。PDF Catalog の文書にも同じ指定があります。詳しくは [一太郎自身の書き出し](reference-exports.md) を参照してください。

0.28.0 からは、試料に `variants` を書くと、その試料は軸の値の組み合わせの数だけの試料を表します（CR-018、[例 42](../examples/agent/42-variants.json)）。`axes` の各軸は `name`・`path`（`document.frames[0].placement.horizontal.distanceChars` のような document の下の道筋）・`values` を持ち、各組み合わせは試料のその場所に値を入れたもので、`id` は `idPattern` の `{name}` を値の名札に置き換えたものです（数は 0.5 → `0p5`・-2 → `m2`、真偽値は on/off、id に使える文字列はそのまま、そのほかは `labels` を書く）。各試料の `expected` に `variant.<name>` が足されます。`control` は、試料のいくつかの場所を `set`・`remove` したものを 1 件足します（段落の文書から要素をすべて除くと、同じ本文の `text` の文書になる）。組み合わせた試料も、普通の試料と同じく Schema と意味の検査を通します。`request.json` は書いたとおりの要求を残し、組み合わせた試料は隣の `expanded-request.json` に、各ジョブの元の試料と軸の値は `compilation.json` と `execution-results.json` の `variant` に残ります。組み合わせた試料も 200 件に数えます。

1つのカタログには200件までの試料を書けます。試料の `repeat: n`（1..10）は同じ要求を n 回、別々のジョブ（`<id>-r1`〜`-rn`、それぞれ独自のbaseline）として作ります。`control: true` は、同じbaselineのJTDを開いて変更なしで別名保存した対照も同じrunに作り、保存ごとのバイトの違いを見積もれるようにします。repeat展開後のジョブも200件までです。

段組には2つの指定場所があります。columns は本文を実際に段組にする段数、columnFormat は文書スタイルに保存される段組の書式（段間・段間罫線・字数）です。columnFormat だけでは本文は段組になりません。両方を指定した場合も、本文の段組区間がその書式で描画されたかは読み戻せないため検証していません。

## 禁則・ジャスティフィケーション

`text` / `paragraphs` 文書の `typesetting` で、ジャスティフィケーション、禁則処理、行頭・行末禁則文字、ぶら下げ、追い込み、括弧類の重なり処理、0.25.0 からは和欧文間スペース（`westernSpace`）・欧文密着（`westernTight`）・和文フォント半角英数字（`japaneseFontHalfAlnum`）を最終状態として指定できます（CR-016、[例](../examples/agent/39-latin-spacing.json)）。和欧文間スペースは有無だけで、空きの量の引数はありません。ぶら下げを有効にする場合と括弧類の重なり処理を無効にする場合は `pushIn: false` を明示してください。禁則処理を無効にすると、ぶら下げ・追い込み・括弧類の重なり処理は一太郎が無効にします。値と制約の根拠は[禁則・ジャスティフィケーションの設定](typesetting.md)を参照してください。
