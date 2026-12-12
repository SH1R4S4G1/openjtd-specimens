# 枠（レイアウトボックス）

一太郎2026で本文と独立した文字の入れ物は「レイアウトボックス」（レイアウト枠）です。公開マクロ `LayoutboxCreateMode`・`LayoutboxStart`・`LayoutboxEnd`・`CreateLayoutbox` で作成し、`FrameName` で名前を付け、`SelectFrameName` で選び直して読み戻します。実装は [frames.mjs](../src/frames.mjs) です。

## 外部要求API

`paragraphs` 文書の `frames`（`layout-frame`）に、枠を1..3個指定します。[公開例](../examples/agent/18-layout-frames.json)のように、各枠は名前、大きさ（mm）、短い枠内文字、枠内の縦書き・横書き、枠飾りの有無を持ち、固定の枠は用紙左上からの位置（mm）も持ちます。0.27.0 からは置き方（`placement`）、文字よけ（`wrap`）、前背面（`layer`）、枠飾り（`decoration`）も指定でき、枠どうしが重なってもよくなりました（下の節。0.26.0 までは7mm以上離した）。正確な値域は[公開能力表](generated/sample-capabilities.md)を参照してください。

## 実装上の知見（実機プローブ）

- `CreateLayoutbox` の直後は枠内の編集中です。そのまま `Insert` で枠内文字を入れ、`LayoutboxEditMode(2)` で編集を終えてから `SelectFrame()` で選択し、`FrameName` を呼びます。編集中に `FrameName` を呼ぶと名前は付かず、`LayoutboxEditMode(1)` はエラーになります（[プローブ1](../tmp/probe-frame-v1.mjs)、[プローブ2](../tmp/probe-frame-v2.mjs)）。
- 枠の辺はレイアウトのグリッドへ吸着します。基準文書（10.5pt、字間1%、行間60%）で実測した差は最大1.25mm（例：左端50→48.75mm、高さ30→31.08mm）でした。要求値は2mm以内であることを確認し、実測値は保存前と再読込後で完全一致することを確認します。
- 枠を置くと、`GetString` が本文の一部に空白を1つ余分に返します。`GetCharacter` で1文字ずつ読むと本文は変わっていません（[プローブ3](../tmp/probe-frame-v3.mjs)）。そのため枠の試料では本文を空白なしの段落に限り、全文字を `GetCharacter` で照合し、`GetString` の比較では空白を除きます。

## 検証内容と限界

保存前と再読込後に、各枠について次を照合します。

- 名前（`GetFrameName`）、ページ、位置・大きさ（`GetFramePosition`）
- 文字組（`GetFrameStyleLayout`）、基準位置が固定であること（`GetFrameAlignment`）、枠飾りの有無（`GetFrameDecoration`）
- 枠内文字（編集モードでの `GetString`）
- 本文の全文字（`GetCharacter`）

0.27.0 で `placement`・`wrap`・`decoration` を指定した枠は、さらに `GetFrameAlignment` の全項目と枠飾りの getter（`GetFrameDecorationLine`・`Corner`・`Shadow`・`BackColor`）を照合し、行・文字に付く枠は付いた位置（下の節）も照合します。文書内の枠の総数、枠内の文字書式、枠のフォント・字数・行数・余白（枠のスタイル）は検証していません。前背面（`layer`）は読み戻す getter がないので記録だけです。

## 置き方・文字よけ・前背面・枠飾り（CR-017、0.27.0）

[例 41](../examples/agent/41-frame-placement.json) を参照。どれも作った枠を選んだまま設定し、指定した項目だけを照合する。

| 項目 | 一太郎の関数 | 値 |
|---|---|---|
| `placement.anchor: "fixed"` | `FrameAlignment(1, 左右位置, 左右距離, 上下位置, 上下距離, , 固定枠マージン基準)` | `horizontal`（left・center・right と `distanceMm`）、`vertical`（top・center・bottom と `distanceMm`）、`fromMargin`（余白を基準にする）、`page`（1〜3） |
| `placement.anchor: "line"` | 段落の頭の `GetPosition` の位置に固定の枠を作り、`FrameAlignment(2)` | `paragraph`（0 始まり）、`horizontal: {align: "left", distanceMm}`（本文の左端からの距離） |
| `placement.anchor: "character"` | 文字の升目の真ん中に固定の枠を作り、`FrameAlignment(3)`、続けて `FrameAlignment(,,,,,ベース位置)` | `paragraph`・`offset`（0 始まり）、`basePosition`（standard・top・middle・bottom） |
| `wrap` | `FrameAlignment(,,,,,,,文字配置, 枠余白, 枠飾り, 1)` | `mode`（widest・both・left・right・overlap・none）、`gapMm`、`avoidDecoration` |
| `layer` | `BringFrame` | front（1）・back（2）・front-of-text（5）・behind-text（6）。getter がないので記録だけ |
| `decoration` | `FrameDecoration(1[,1])`・`FrameDecorationLine`・`FrameDecorationCorner`・`FrameDecorationShadow`・`FrameDecorationBackColor` | `shape`（種類 1〜21）、`line`（`sides`・solid/dotted・`widthMm`・`color`）、`corner`（none・round・chamfer、`corners`、`radiusMm`）、`shadow`（`color`・`offsetYMm`・`offsetXMm`）、`background`（`color` か、0.41.0 から `gradation`。下の「背景のグラデーション」）。枠飾りがあると `border` は on |

作者の機械で調べたこと（2026-11-21、`tmp/cr017-probe`）:

- `FrameAlignment` で揃えた固定の枠の距離はグリッドに吸着せず、指定どおりに読み戻す（余白基準の左 7.5mm・上 14.8mm → 左端 37.5mm・上端 44.8mm）。右・下に揃えると距離は右端・下端から（左端 = 210 − 距離 − 幅）。中央に揃えると距離は使われず、読み戻しは前の値のまま。
- 枠の基準を変える呼び出しと同じ呼び出しで渡した左右・上下・ベース位置の値は効かない。ベース位置は基準を変えた後の別の呼び出しで効く。行に付く枠の左右の位置は `FrameAlignment` では変わらず、枠を作った位置（本文の左端からの距離）のまま左揃え。
- `LayoutboxCreateMode` の枠種類 10（文字付き）で作ると枠ができなかった（`SelectFrame` が「選択できる枠が存在しません。」）。固定の枠を作ってから `FrameAlignment(3)` で文字に付けると、枠の左の辺がある升目の文字に付く（作ると左の辺が升目の頭へ吸着するので、升目の真ん中に作る）。
- 行・文字に付く枠は、`GetString` で付いた文字の直前に空白が1つ出る（行に付く枠は段落の頭）。文字に付く枠は、さらにその位置にカーソルの空き（`GetCharacter` が空）が1つできるので、本文を1字ずつ読むときはそこを飛ばし、飛ばした位置が付いた文字と同じかを照合する。
- 枠飾りの種類（`FrameDecorationLine` の 1 番目）は 1〜21 を受け付けて読み戻し、0・25・30・50 は「引数の値が不適切です。」。見た目は、CR-023 の回（2026-11-21、`cr023-references`）で一太郎自身のページ画像（`SaveAsImageHTML`、背景の黄、線は既定）から見た（下の表）。名前は見た目からの呼び方で、一太郎の画面の名前とは限らない。

| 種類 | 見た目 | 種類 | 見た目 | 種類 | 見た目 |
|---|---|---|---|---|---|
| 1 | 四角 | 8 | 円 | 15 | 上の辺が傾いた四角 |
| 2 | 左右が半円（角の丸い長円） | 9 | ひし形 | 16 | 角を内側へ丸く欠いた四角 |
| 3 | 三角 | 10 | 上下の辺が波打つ四角 | 17 | ずれて重なった 2 つの四角 |
| 4 | 五角形（家形） | 11 | 太線と右下の影 | 18 | 上下の辺がふくらんだ四角 |
| 5 | 四角（1 と同じに見える） | 12 | 外が太線・内が点線の二重 | 19 | 左上に尖った先が出た四角（吹き出しに見える） |
| 6 | 外が細線・内が点線の二重 | 13 | 外が太線・内が細線の二重 | 20 | 上の辺の右側が下がった形（タブに見える） |
| 7 | 細線の二重 | 14 | 楕円 | 21 | 台形 |
- `BringFrame` の 1・2・5・6 は誤りなく通るが、どの getter の値も変わらない。
- 枠のスタイル（`FrameStyleLayout`・`FrameStyleMargin`）は、枠を選んだままでは値が変わらず、枠の編集中に呼ぶと後で枠を選べなくなった。0.27.0 では作っていない。
- 文書スタイルで行数を減らすと（1 ページ 4 行など）グリッドが粗くなり、枠の辺はそのグリッドへ吸着する。大きさの許容は、その向きのグリッドの 1 升（字送り・行送り）が既定の 40 字・40 行より大きければ 1 升に広げる（`checks[].toleranceMm` に記録）。

## 背景のグラデーション（CR-040、0.41.0）

`decoration.background` は、単色の `color` の代わりに `gradation` を受けます（[例 55](../examples/agent/55-frame-gradation.json)）。項目は一太郎の `FrameDecorationBackGradation` のままです。`color` と `gradation` は同時に指定できません（枠の背景はどちらか一方）。

| 項目 | 一太郎の命令・値 | 指定 |
|---|---|---|
| 背景の設定 | `FrameDecoration(1,2)`（背景設定 2 ＝グラデーション） | `gradation` を書けば付く |
| 種類 | 1 線状・2 放射状・3 箱状・4 楕円・5 長方形 | `kind`: `linear`・`radial`・`box`・`ellipse`・`rectangle` |
| 中心 | 中心X・中心Y（枠の左・上からの %） | `centerXPercent`・`centerYPercent`（整数 0〜100） |
| 角度 | 角度（度） | `angle`（整数 0〜359） |
| 色 | 中心色・終点色 | `centerColor`・`endColor` |
| 途中の色 | 追加位置（中心からの %）・追加色（どちらも配列） | `stops`: `positionPercent`（整数 1〜99、増える順）・`color`、30 個まで |

- 読み戻し: `GetFrameDecoration` の背景設定が 2、`GetFrameDecorationBackGradation` の種類・中心・角度・2 色と、途中の色の位置と色（並びのまま）を、保存前と再読込後に照合する。
- 調べ（`tmp/cr040-probe`、2026-11-25）:
  - 種類の 0・6、中心の 101、角度の 360・−45・400、途中の色の位置 101 と、0 と 100 を含む組は「引数の値が不適切です。」。途中の位置と色の数が違う組も同じ。
  - 小数は丸められる（角度 22.5 → 23、中心 33.3 → 33）。なので整数だけを受ける。
  - 途中の色は 30 個まで読み戻した（それより多くは試していない）。位置を減る順に渡すと getter はその順で返すが、描くのは位置の順。このツールは増える順だけを受ける。
  - `FrameDecoration(1)`（背景設定なし）のままグラデーションを設定すると、保存前の getter には値が出るが、背景設定は 0 で、再読込後は消える。グラデーションの後に `FrameDecoration(1,2)` を呼んでも残る。このツールは `FrameDecoration(1,2)` を先に呼ぶ。
  - グラデーションの枠でも `GetFrameDecorationBackColor` は値を返す（既定の R128G128B128）。単色の枠では、グラデーションの getter は種類 0（再読込後）か既定の値を返す。
- 見え方（一太郎のページ画像、200%）:
  - 線状は、中心の線から両側の辺へ向かって中心色から終点色に変わる（中心を 50% に置くと、真ん中が中心色で両端が終点色の帯）。角度 0 は左右、90 は上下、45 は左上から右下への帯、22.5 は縦に近い帯。中心を辺（0%）に置くと、その辺から反対の辺へ 1 方向に変わる（例 55 の `gradation-down` は、中心Y 0・角度 90 で上が白・下が青）。
  - 放射状と楕円は中心から丸く、箱状と長方形は中心から四角く広がる。放射状では角度の 45 は見た目を変えなかった。箱状では変えた。
  - 枠飾りの種類（`shape`）の形の中だけが塗られる（種類 2 の左右が半円の形で確かめた）。

## 縦書きの文書の枠（CR-035 ④、0.44.0）

`paragraphs` の文書の `writingMode: "vertical"` で、縦書きの文書に枠を置けます（[例 58](../examples/agent/58-vertical-paragraphs.json)）。枠の中の文字組（枠の `writingMode`）は横書き・縦書きのどちらでもよい。

- 固定の枠: 位置（`left`・`top`）と `FrameAlignment` の揃え・距離は、横書きの文書と同じ用紙の軸（左上からの mm）。
- 行・文字に付く枠: 縦書きではカーソルの `x` が行の右側なので、枠を行の左に作る（右へはみ出す枠は本文の右の端で切られ、調べでは幅が 3.75mm になった）。行に付く枠は、行の頭（上）から距離だけ下に、文字に付く枠は、その字の升目の上下の真ん中に作ってから付ける。付いた行・字は、横書きと同じく `GetString` の印で確かめる。
- 行に付く枠の `GetFrameAlignment` の左右距離は、縦書きでは本文の上からの距離（行の向き）、上下距離は行から左への距離になる。一太郎は行の向きに半字の升目（40 字で 2.96mm）へ吸着させるので（5mm が 2.96mm になった）、縦書きでは 3mm の許容で照合する（横書きは 2mm）。
- 調べ（`tmp/cr035-probe` の probe f1・f2）と実機の回（`cr035-vertical-rest`）で、固定・右上に揃えた縦書きの枠・行に付く枠・文字に付く枠が保存前・再読込後に指定どおり。図枠（`pictures`）は縦書きでは作らない。

## 字数・行数での距離（CR-018、0.28.0）

固定の枠の `horizontal.distanceChars`・`vertical.distanceLines`（`fromMargin: true` が要る）と、行に付く枠の `horizontal.distanceChars`（本文の左端から）は、文書の字送り・行送りを単位にした距離です。コンパイルの時に mm（0.01mm）に直します。字送りは本文の幅 ÷ 字数、行送りは本文の高さ ÷ 行数で、既定の 40 字・40 行・余白 30mm では 3.75mm と 5.925mm です（0.5 字 → 1.88mm、2.5 行 → 14.81mm）。A4 縦の文書で、既定の形か、`layoutPriority: "counts"` で字数・行数を書いた `style` のときに使えます。揃えた固定の枠と行に付く枠では、余白と距離から求めた端の位置と、一太郎が置いた `GetFramePosition` の端の位置と、その差を `checks[].edges` に記録します（照合はしない）。作者の機械の回（2026-11-21）では、試したすべての枠で差は 0.00mm でした。

## 図枠（CR-020、0.31.0）

段落の文書の `pictures`（3 つまで、枠と合わせて名前は重ねない）は、ツールが作る画像の図枠です（[例 44](../examples/agent/44-picture-frames.json)、実装は [pictures.mjs](../src/pictures.mjs) と [frames.mjs](../src/frames.mjs)）。中では枠の並びの後ろに `kind: "picture"` の枠として入り、枠と同じ組み合わせの決まりと本文の照合を通ります。

| 項目 | 一太郎の命令 | 指定 |
|---|---|---|
| 画像 | ツールが作り、マクロの隣に書く（BMP か PNG）。一太郎は文書に埋め込む | `image.generate`: `widthPx`・`heightPx`（省けば幅・高さの 96dpi の画素）、`color`、`grid`（格子の線）、`gridPx`、`format` |
| 作成 | `InsertPicture`（パターン・相似形・型よけ・基準位置・行中央・枠余白）→ `SelectFrameID` → `FrameName` | 段落（と字）の位置で作る |
| 大きさ | 画像は 96dpi で入る（画素 × 25.4 / 96 mm）。違うときは `ZoomFrameMode(1)` → `ZoomFrame`（縦横それぞれ整数の %） | `width`・`height` |
| 置き方 | 固定: `MoveFrameMode()` → `MoveFrame(1,左,上)`、または `FrameAlignment(1,…)`（右・下・中央と距離、余白基準）。行: `FrameAlignment(2,1,左からの距離,1,行の上からの距離)`、行中央は `InsertPicture` の行中央。文字: ベース位置 | `left`・`top`・`placement`（枠と同じ書き方。行の画像は `horizontal.align` が `left` か `center`、`vertical` は行の上からの距離。1 ページ目だけ） |
| 文字よけ | `FrameAlignment` の文字配置・枠余白、`InsertPicture` の文字よけパターン（0〜15）・相似形・型よけ | `wrap`: `mode`・`gapMm`・`pattern`・`similar`・`avoidPattern` |
| 前背面 | `BringFrame` | `layer`（記録だけ） |

読み戻すもの（保存前と再読込後）: 名前・ページ・大きさ（2mm 以内）・基準位置と `GetFrameAlignment` の値（そのまま）・`GetPicture` の文字よけパターン（0・1 は数、2〜15 は形の WMF のファイル名で返るので番号に直す）・相似形・型よけ・画像のファイル名。行・文字に付く画像は、本文の `GetString` に出る印（直前の空白）で付いた位置を確かめます。文字に付く画像の行では、カーソルが画像の幅だけ空きを進む（106mm の画像で 11 個）ので、本文を 1 字ずつ読むときに空きの続きを飛ばして数えます。画像の中身は読み戻しません（CR-023 のページ画像で見えます）。

作者の機械で調べたこと（2026-11-21、`tmp/cr020-probe`）:

- `InsertPicture` は作った枠の ID を返すが、枠は選ばれていない。`SelectFrameID` で選べ、`FrameName`・`SelectFrameName` は枠と同じに使える。
- 画像はファイルの解像度によらず 96dpi で入る（300 × 250 画素 → 79.38 × 66.15mm。254dpi と書いた BMP も同じ）。
- `ResizeFrame` は `ResizeFrameMode` の後で枠の大きさを変えるが、画像は切り取られる（縮まない）。`ZoomFrame` は枠と画像を縮め、% は整数に丸められ（37.8 → 38%）、縦横の比は保たない（50%・200% も効く）。
- `MoveFrame` は固定の画像を動かすが、行に付く画像は別の段落に付け直してしまう。行に付く画像の左右の距離と上下の距離は `FrameAlignment` で決まり、そのまま読み戻る（レイアウト枠では左右の位置が変わらなかった）。
- BMP と PNG はどちらも入り、画像のファイルを消した後に開き直しても表示される（文書に埋め込まれる）。
- 文字よけパターンは画像も切り抜く（円なら画像が円に描かれる）。3〜15 は形のとおりに切り抜き、文字はその形をよける。2（三角形）だけは、`GetPicture` がパスのない `Sankak.wmf` を返し、画像は四角のまま、画像の右の文字が消えた（`cr020-pictures` の回のページ画像）。
- `MoveFrame` で置いた固定の画像は、本文の升目の半字（1.875mm）と 1/4 行（1.48mm）に吸着する（左 70・上 55mm → 69.37・53.68mm）。照合は 2mm 以内で、置いた値を記録する。
- 縦書きの文書の画像は作っていない（枠と同じく横書きだけ）。

## 実機確認

内部Recipe [layout-frames.json](../examples/layout-frames.json) の4試料（枠なしの基準、1枠、縦書き＋枠飾り、3枠）がverified（[run](../runs/2026-10-14T02-30-13-122Z-630f932b/index.html)）。外部要求の3要求・6試料もverified（[結果](../tmp/public-frames-20261014/execution-results.json)）。

最初の内部実行（[run](../runs/2026-10-14T02-25-57-266Z-ef7ee9c5/index.html)）は、枠自体の検証は通ったものの、`GetString` の余分な空白で本文が不一致となりsavedで停止しました。上記の文字単位照合へ変更して再実行しています。
