import { FOOTNOTE_BODY_FIELDS, FOOTNOTE_STEP_FIELDS } from './footnote-sequence.mjs';
import { FOOTNOTE_FIELDS } from './footnotes.mjs';
import { NAMED_STYLE_FIELDS } from './named-styles.mjs';
import { HEADER_FIELDS } from './headers.mjs';
import { DOCUMENT_COLUMNS_FIELDS } from './document-columns.mjs';
import { FRAME_ITEM_FIELDS, PICTURE_ITEM_FIELDS } from './frames.mjs';
import { HEADER_LAYOUT_ITEM_FIELDS } from './header-layout.mjs';
import { STYLE_ITEM_FIELDS } from './style-definitions.mjs';
import { MACRO_CAPABILITIES } from './macro-catalog.mjs';
import { CHARACTER_PARAMETER_FIELDS, TEXT_TARGET_FIELDS } from './ranges.mjs';
import { KEISEN_PARAMETER_FIELDS, KEISEN_CELL_FIELDS } from './keisen.mjs';
import { FEATURE_GROUPS } from './features.mjs';
import { STYLE_FIELDS, SAMPLE_FIELDS } from './experiment.mjs';
import { SAMPLE_SCHEMA } from './sample-schema.mjs';
import { PARAGRAPH_TARGET_FIELDS, PARAGRAPH_OPERATION_FIELDS } from './paragraphs.mjs';
import { PDF_EXPORT_FIELDS } from './pdf-catalog.mjs';
import { RESAVE_FIELDS } from './resave-catalog.mjs';
import { REFERENCE_FIELDS } from './references.mjs';
import { PAGE_STYLE_FIELDS } from './page-styles.mjs';
import { SHEET_FIELDS } from './sheets.mjs';

// Field inventory comes from the definitions consumed by recipe validators.
// Public policy is intentionally separate: new internal fields must NOT become
// public (or silently internal-only) merely because they exist.
export function internalParameterInventory() {
  const inventory={'plain-text':['text','trailingParagraphs']};
  const usedAttributes=new Set();
  for(const capability of MACRO_CAPABILITIES.filter(c=>c.implemented)) {
    if(capability.attribute || capability.attributes) {
      const attributes=capability.attributes ?? [capability.attribute];
      inventory[capability.id]=attributes.flatMap(attribute=>{
        usedAttributes.add(attribute);
        if(!CHARACTER_PARAMETER_FIELDS[attribute])throw new Error(`Missing parameter inventory for ${attribute}`);
        return CHARACTER_PARAMETER_FIELDS[attribute].map(field=>capability.attributes?`${attribute}.${field}`:field);
      });
    } else {
      const sources={
  'document-footnote':{trial:FOOTNOTE_FIELDS,body:FOOTNOTE_BODY_FIELDS,step:FOOTNOTE_STEP_FIELDS},
        'named-styles':{trial:NAMED_STYLE_FIELDS,styles:STYLE_ITEM_FIELDS},
        'document-header':{sample:HEADER_FIELDS},
  'document-columns-body':{sample:DOCUMENT_COLUMNS_FIELDS},
        'layout-frame':{frame:FRAME_ITEM_FIELDS},
        'picture-frame':{picture:PICTURE_ITEM_FIELDS},
        'layout-readback':{sample:['layoutReadback']},
        'reference-exports':{reference:REFERENCE_FIELDS},
        'page-style':{trial:['definitions','switches']},
        'document-sheets':{trial:['mainCaption','items','current']},
        'header-layout':{layout:HEADER_LAYOUT_ITEM_FIELDS},
        'paragraph-attribute':{target:PARAGRAPH_TARGET_FIELDS,operation:PARAGRAPH_OPERATION_FIELDS},
        'paragraph-tabs':{target:PARAGRAPH_TARGET_FIELDS,operation:PARAGRAPH_OPERATION_FIELDS},
        'paragraph-decoration':{target:PARAGRAPH_TARGET_FIELDS,operation:PARAGRAPH_OPERATION_FIELDS},
        'range-text':{target:TEXT_TARGET_FIELDS},
        'body-keisen':{canvas:KEISEN_PARAMETER_FIELDS.canvas,line:KEISEN_PARAMETER_FIELDS.line,point:KEISEN_PARAMETER_FIELDS.point,cursor:KEISEN_PARAMETER_FIELDS.cursor},
        'keisen-table':{canvas:KEISEN_PARAMETER_FIELDS.canvas,leading:KEISEN_PARAMETER_FIELDS.leading,lineSpacing:KEISEN_PARAMETER_FIELDS.lineSpacing,ruleGap:KEISEN_PARAMETER_FIELDS.ruleGap,table:KEISEN_PARAMETER_FIELDS.table,tableAttribute:KEISEN_PARAMETER_FIELDS.tableAttribute,tableRule:KEISEN_PARAMETER_FIELDS.tableRule,tableText:KEISEN_PARAMETER_FIELDS.tableText,tableEvenly:KEISEN_PARAMETER_FIELDS.tableEvenly,following:KEISEN_PARAMETER_FIELDS.following,cursor:KEISEN_PARAMETER_FIELDS.cursor,cell:KEISEN_PARAMETER_FIELDS.point,cellValue:KEISEN_CELL_FIELDS},
        'keisen-table-structure':{tableBand:KEISEN_PARAMETER_FIELDS.tableBand,cellMerge:KEISEN_PARAMETER_FIELDS.cellMerge,cellSplit:KEISEN_PARAMETER_FIELDS.cellSplit,cellAddress:KEISEN_PARAMETER_FIELDS.point},
        'keisen-table-resize':{tableResize:KEISEN_PARAMETER_FIELDS.tableResize},
        'keisen-table-topology':{tableDivide:KEISEN_PARAMETER_FIELDS.tableDivide,tableMerge:KEISEN_PARAMETER_FIELDS.tableMerge},
        'pdf-from-jtd':{export:PDF_EXPORT_FIELDS},
        'resave-jtd':{resave:RESAVE_FIELDS,export:PDF_EXPORT_FIELDS},
      }[capability.id];
      if(!sources)throw new Error(`Unclassified internal capability: ${capability.id}`);
      inventory[capability.id]=Object.entries(sources).flatMap(([group,fields])=>fields.map(field=>`${group}.${field}`));
    }
  }
  for(const attribute of Object.keys(CHARACTER_PARAMETER_FIELDS))if(!usedAttributes.has(attribute))throw new Error(`Unregistered character capability: ${attribute}`);
  for(const [group,definition] of Object.entries(FEATURE_GROUPS))inventory[`document-${group}`]=Object.keys(definition.fields);
  inventory['document-style-source']=['styleSource'];
  inventory['document-style']=[...STYLE_FIELDS,...[...SAMPLE_FIELDS].filter(field=>!['id','settings','features','operations','keisenOperations','paragraphOperations','documentColumns','columnBreaks','trailingParagraphs','headerSteps','headerPosition','headerPages','headerSecond','namedStyle','footnote','frames','headerLayout','namedStyles','columnRange','layoutReadback','pageStyles','sheets','pageNumberLast','pageNumberUnitOnly'].includes(field))];
  inventory['document-page'].push('pageNumberLast','pageNumberUnitOnly'); // CR-057, CR-058: sample-level switches of the page number (order, unit alone)
  return inventory;
}

// field may list several public fields when one internal value is fed by each of them.
const publicField=(definition,field,note='対応する最終属性を指定')=>({status:'public',definition,field,note});
const fixed=note=>({status:'fixed',note});
const internal=note=>({status:'internal-only',note});
const classify=(fields,decision)=>Object.fromEntries(fields.map(field=>[field,{...decision}]));
const setOnly=fixed('setのみ。変更・解除の操作履歴は外部要求に公開しない');
export const PARAMETER_EXPOSURE={
  // PDF Catalog (CR-006): its own schema; every exportPdf argument is derived by bin/ichitaro-pdf.mjs.
  'pdf-from-jtd':{'export.jtd':fixed('PDF Catalogのdocuments[].fileの写し（出力先のjtd/<document-id>.jtd）。写しのSHA-256はdocuments[].sha256と一致が必要'),'export.pdf':fixed('出力先のpdf/<document-id>.pdfに固定'),'export.workDir':fixed('出力先のpdf/<document-id>.macroに固定'),'export.existing':fixed('PDF Catalogでは常にtrue（WarningMode(0)、シート数・文書マクロ数の記録）。--pdfではfalse'),'export.sheetPdfPrefix':fixed('出力先のpdf/<document-id>.sheet-に固定。2シート以上の文書だけ、シートごとに<prefix><i>.pdfを保存（0.17.0）'),'export.layoutReadback':fixed('PDF Catalogのdocuments[].layoutReadback（lines・characters、schemas/pdf-catalog.schema.json）のとおり。PDFの後に本文の各字と枠の位置を読み、layout/<document-id>.json（CR-019）'),'export.headerFooterReadback':fixed('PDF Catalogのdocuments[].headerFooterReadback（true、schemas/pdf-catalog.schema.json）のとおり。開いた文書のヘッダー・フッターの設定（GetHeaderFooterEach(1..12)、GetHeaderFooterArrangement、ページスタイルの一覧、1〜3 ページの JumpHeaderFooter の先）を保存せずに読む（CR-037）'),'export.typesettingReadback':fixed('PDF Catalogのdocuments[].typesettingReadback（true、schemas/pdf-catalog.schema.json）のとおり。開いた文書の体裁・書体・余白の設定（文書スタイル、ページスタイルごと、各ページの頭、枠ごと）と、文書スタイルのページ番号の設定（0.52.0、CR-043）を保存せずに読む（CR-041）'),'export.timeoutMs':fixed('layoutReadbackのときだけ300000ms（最長）、ほかは既定')},
        // Resave Catalog (CR-014): its own schema; every resaveJtd argument, and the exportPdf arguments of the PDF of a resaved JTD, are derived by bin/ichitaro-resave.mjs.
  'resave-jtd':{'resave.jtd':fixed('Resave Catalogのdocuments[].fileの写し（出力先のjtd/<document-id>.jtd、提出したファイルの更新日時のまま）。写しのSHA-256はdocuments[].sha256と一致が必要'),'resave.output':fixed('出力先のresave/<document-id>.jtdに固定。SaveDocumentの保存形式0（通常）で、見出しとパスワードは省いて文書のものを保つ'),'resave.workDir':fixed('出力先のresave/<document-id>.macroに固定'),'resave.edits':fixed('Resave Catalogのdocuments[].edits（schemas/resave-catalog.schema.json、CR-024）の内部コード。枠はSelectFrameID・SelectFrameName、段落はNextParagraphで選び、FrameAlignment・MoveFrame・ResizeFrame・BringFrame・ParagraphAttributeで変える'),'export.jtd':fixed('再保存したresave/<document-id>.jtd。documents[].pdfがtrueのときだけ'),'export.pdf':fixed('出力先のpdf/<document-id>.pdfに固定'),'export.workDir':fixed('出力先のpdf/<document-id>.macroに固定'),'export.existing':fixed('常にtrue（PDF Catalogと同じ）'),'export.sheetPdfPrefix':fixed('出力先のpdf/<document-id>.sheet-に固定（PDF Catalogと同じ）'),'export.layoutReadback':internal('Resave CatalogではPDFの組版の読み戻しを公開していない（CR-019はPDF Catalogだけ）'),'export.headerFooterReadback':internal('Resave Catalog ではヘッダー・フッターの読み戻しを公開していない（CR-037 は PDF Catalog だけ）'),'export.typesettingReadback':internal('Resave Catalog では体裁の設定の読み戻しを公開していない（CR-041 は PDF Catalog だけ）'),'export.timeoutMs':fixed('既定')},
  'document-footnote':{'trial.text':internal('旧単独脚注Recipe互換のみ'),'trial.steps':publicField('footnoteDocument','notes','外部は最終脚注集合。履歴は内部Recipeのみ'),'body.text':publicField('footnoteDocument','text'),'step.action':fixed('外部集合からaddを構成。modify/removeは内部履歴のみ'),...Object.fromEntries(['id','paragraph','offset','text'].map(k=>['step.'+k,publicField('footnote',k)]))},
  'named-styles':{...classify(['trial.kind','trial.steps'],internal('定義・適用・直接指定・再定義・解除の履歴試験は内部Recipeのみ。外部は最終状態のstyles')),'styles.kind':publicField('styleDefinition','kind'),'styles.name':publicField('styleDefinition','name'),'styles.sizePt':publicField('styleDefinition','sizePt'),'styles.paragraph':publicField('styleApplication','paragraph'),'styles.style':publicField('styleApplication','style')},
  'document-header':{'sample.headerSteps':publicField('headerFooter','text','外部は最終文字列1個。設定・変更・解除の履歴は内部Recipeのみ'),'sample.headerPosition':publicField('headerFooter','position','header→1（上端）、footer→2（下端）'),'sample.headerPages':publicField('paragraphsDocument','pageBreaks','true→3ページ（各段落を別ページ）、省略→1ページ'),'sample.headerSecond':publicField('paragraphsDocument','headerFooter','配列（ヘッダーとフッター）のとき、フッターの文字列を位置 2 に（CR-053）。ヘッダーは headerSteps と headerPosition 1')},
  'header-layout':{'layout.position':publicField('headerFooter','position','header→1、footer→2、left-margin→3、right-margin→4（CR-042）'),'layout.odd':publicField('headerFooter',['text','center','right','top','bottom'],'text→左、center→中央、right→右（全ページまたは奇数ページ）。左右の余白では top→上、center→中央、bottom→下（CR-042）'),'layout.even':publicField('headerFooter','evenPages','偶数ページの文字列。2段落（各ページ1段落）が必要'),'layout.enabled':publicField('headerFooter','print','print false→0（HeaderFooterEach の付けるを外し、文字列は残す。CR-037）。省略・true→1'),'layout.margin':publicField('headerFooter','marginMm','HeaderFooterEach のマージン（mm）。省略→20（CR-042）'),'layout.size':publicField('headerFooter','sizePt','欄に移って字を選び CharacterAttribute で付ける大きさ（ポ）。HeaderFooterArrangement は使わない（CR-042）')},
  'picture-frame':{'picture.kind':fixed('pictures の要素から構成（kind picture）。frames と同じ並びで後ろに置く（CR-020）'),...Object.fromEntries(['name','left','top','width','height'].map(k=>['picture.'+k,publicField('picture',k,k==='left'||k==='top'?'固定でleft・topのときMoveFrame(1,left,top)':'対応する最終属性を指定')])),
    'picture.image':publicField('picture','image','generate の widthPx・heightPx（省略時は幅・高さの 96dpi の画素、指定時は ZoomFrame の整数％）、color、grid（true→1）、gridPx、format（bmp・png）。ツールが画像を作って InsertPicture'),
    'picture.placement':publicField('picture','placement','anchor fixed→1、line→2、character→3（InsertPicture の基準位置）。line の horizontal center→行中央 1、left と distanceMm→FrameAlignment(2,1,距離)、vertical の distanceMm→上下距離。fixed は FrameAlignment または MoveFrame。basePosition は枠と同じ'),
    'picture.wrap':publicField('picture','wrap','mode は枠と同じ（widest→1 … none→6）、gapMm→枠余白、pattern none→0、contour→1 … spiky→15（InsertPicture のパターン）、similar→相似形、avoidPattern→型よけ（true→1）'),
    'picture.layer':publicField('picture','layer','front→1、back→2、front-of-text→5、behind-text→6（BringFrame。getterなし、記録のみ）')},
  'layout-frame':{'frame.kind':fixed('レイアウト枠では使わない。pictures から作る図枠の印（kind picture、CR-020）'),'frame.image':fixed('レイアウト枠では使わない。図枠の画像（pictures[].image、CR-020）'),...Object.fromEntries(['name','left','top','width','height','text'].map(k=>['frame.'+k,publicField('frame',k)])),'frame.writingMode':publicField('frame','writingMode','horizontal→1、vertical→2'),'frame.border':publicField('frame','border','true→1、false/省略→0。decorationがあれば1'),
    'frame.placement':publicField('frame','placement','anchor fixed→1、line→2、character→3。horizontal/vertical align left/top→1、center→2、right/bottom→3、distanceMm→distance。fromMargin→0/1。basePosition standard→0、top→1、middle→2、bottom→3（CR-017）'),
    'frame.wrap':publicField('frame','wrap','mode widest→1、both→2、left→3、right→4、overlap→5、none→6。gapMm→gap、avoidDecoration→avoid（CR-017）'),
    'frame.layer':publicField('frame','layer','front→1、back→2、front-of-text→5、behind-text→6（BringFrame。getterなし、記録のみ。CR-017）'),
    'frame.decoration':publicField('frame','decoration','shape、line（sides→線位置、solid→1・dotted→2、widthMm、color）、corner（none→0・round→1・chamfer→2、corners、radiusMm）、shadow（color、offsetYMm、offsetXMm）、background（color（CR-017）か gradation（CR-040: kind linear→1・radial→2・box→3・ellipse→4・rectangle→5、centerXPercent、centerYPercent、angle、centerColor、endColor、stops の positionPercent・color））')},
  'document-columns-body':{'sample.documentColumns':publicField('paragraphsDocument','columns','外部は最終段数2または3。段数の変更・解除履歴は内部Recipeのみ'),'sample.columnRange':publicField('columnRange',['from','to'],'段組を適用する段落範囲（0始まり、両端を含む）。省略時は文書全体'),'sample.columnBreaks':publicField('paragraphsDocument','breaks','段落の頭の改段（column→InsertColumns）・改ページ（page→InsertPage）。beforeParagraph は 0 始まりの段落（CR-036）')},
  'paragraph-attribute':{'target.id':fixed('コンパイラが段落IDを生成'),'target.index':publicField('paragraphFormat','paragraph','0始まり→1始まりに変換'),'target.expected':fixed('本文の該当段落から導出'),'operation.target':fixed('コンパイラが構成'),
    'operation.attribute':fixed('alignment／indent／spacing／lineSpacing／basePositionの指定からalignment・indent・paragraphSpacing・lineSpacing・basePositionを構成。単成分の内部属性は履歴試験用'),'operation.mode':setOnly,
    'operation.value':publicField('paragraphFormat',['alignment','indent','spacing','lineSpacing','basePosition','characterSize'],'characterSize.points は段落文字サイズ（CR-033）。left→1、center→2、right→3、distributed→10。indent・spacingの各成分も同じ値へ対応。lineSpacing.type: 3/4→1、2/3→2、1/2→3、1/3→4、1/4→5、0→6、ruby→7、free→100（CR-022）。basePosition: bottom→1、middle→2、top→3（CR-022）'),'operation.unit':publicField('paragraphFormat',['indent','spacing','lineSpacing'],'indent: mm→1、columns→101／spacing・lineSpacing: mm→1、percent→100'),
    'operation.amount':publicField('paragraphFormat','lineSpacing','lineSpacing.amount（freeのときの改行幅、CR-022）'),'operation.basis':publicField('paragraphFormat','lineSpacing','lineSpacing.basis: total→2（行合計、mmのみ。LineSpacing(8,<mm>,2)）。per-lineと省略は1行（引数なし）'),'operation.kinds':fixed('タブ専用。段落の属性では使わない')},
  'paragraph-decoration':classify(['target.id','target.index','target.expected','operation.target','operation.attribute','operation.mode','operation.value','operation.unit','operation.amount','operation.kinds','operation.basis'],internal('段落飾りの線種・線色・塗り濃度／パターンを単属性の内部Recipeで試作。getterがなくsaved・要画面確認のまま保持し、検証済みにはしない。外部非公開')),
  'paragraph-tabs':{'target.id':fixed('コンパイラが段落IDを生成'),'target.index':publicField('paragraphFormat','paragraph','0始まり→1始まり'),'target.expected':fixed('本文の該当段落から導出'),'operation.target':fixed('コンパイラが構成'),'operation.attribute':fixed('tabs'),'operation.mode':setOnly,'operation.value':publicField('paragraphFormat','tabs','positions'),'operation.kinds':publicField('paragraphFormat','tabs','kinds（CR-030）: left→1、center→2、right→3、decimal→4。省略は左。getter がないので記録だけ'),'operation.unit':publicField('paragraphFormat','tabs','mm→1、columns→101'),'operation.amount':fixed('改行幅専用。タブでは使わない'),'operation.basis':fixed('改行幅専用。タブでは使わない')},
  'plain-text':{text:publicField('textDocument','text'),trailingParagraphs:publicField('textDocument','trailingBlankLines','本文の最後の段落の後ろの空の段落（CR-039、0〜5）。罫線表では canvas.trailing と同じ数。その段落と文書の終わりのページを読み戻す')},
  'page-style':{'trial.definitions':publicField('pageStyle',['name','paper','orientation','marginsMm','chars','lines'],'name→AddPageStyleMode、paper と orientation→PageStylePaper("<paper> 単票・縦方向／横方向")、marginsMm→PageStyleMargin(上,下,左,右,1)、chars と lines→PageStyleLayout(字数,行数,,,,1,1)、その後 AddPageStyle（CR-021）'),'trial.switches':publicField('pageStyleSwitch',['paragraph','style'],'paragraph（0始まり）から文書の終わりまでを段落の範囲にして、style の名前→PageStyle、null→CancelPageStyle')},
  'document-sheets':{'trial.mainCaption':publicField('sheets','mainCaption','メインシートで CurrentSheetItem(キャプション)'),'trial.items':publicField('sheets','added','text を UTF-8 のテキストファイルに書き AddSheet(<file>,"",10,"Auto")、caption→CurrentSheetItem'),'trial.current':publicField('sheets','current','保存の直前に ChangeCurrentSheet(current)。既定は 1（メインシート）')},
  'reference-exports':{'reference.kind':publicField('sample','references','文字列の種類→SaveDocumentの保存形式（word→20、odt→22、rtf→15、html→16、text-*→10とテキストコードセット、jtd-ver7/6/5/4→70/60/50/40）またはpage-images→SaveAsImageHTML。PDF Catalogのdocuments[].referencesも同じ（CR-023）'),'reference.scalePercent':publicField('sample','references','page-imagesのscalePercent→SaveAsImageHTMLの対用紙比率（25..400、既定100）'),'reference.format':publicField('sample','references','page-imagesのformat png→3、jpeg→2、gif→1（画像ﾌｧｲﾙ形式、既定png）')},
  'layout-readback':{'sample.layoutReadback':publicField('sample','layoutReadback','lines→lines、characters→characters。再読込後の本文の各字と枠の位置を layout.json に（CR-019）')},
  'range-text':{
    'target.id':fixed('コンパイラが範囲IDを生成'), 'target.kind':fixed('textのみ'),
    'target.start':publicField('range','start'),'target.end':publicField('range','end'),'target.expected':publicField('range','text'),
  },
  'character-scaleX':{mode:setOnly,value:publicField('scale','percent')},
  'character-size':{mode:setOnly,value:publicField('size','points')},
  'character-spacing':{mode:setOnly,value:publicField('spacing','value'),unit:publicField('spacing','unit','mm→1、percent→100')},
  'character-base-shift':{mode:setOnly,value:publicField('baseShift','value','上が正。percentは整数のみ（CR-022）'),unit:publicField('baseShift','unit','mm→1、percent→100')},
  'closely-spacing':{mode:setOnly},
  'tate-chu-yoko':{mode:setOnly},
  'evenly-spacing':{mode:setOnly,value:publicField('evenly','width'),unit:publicField('evenly','unit'),widthMode:fixed('絶対幅のみ。相対幅は未公開')},
  ruby:{mode:setOnly,reading:publicField('ruby','reading'),
    evenly:publicField('ruby','alignment','distributed→1、それ以外→0。省略時は一太郎APIの既定動作'),
    position:publicField('ruby','alignment','left→1、center→2、right→3。distributed時は適用対象外'),
    placement:publicField('ruby','placement','above→1、below→2'),sizeMm:publicField('ruby','sizeMm'),distanceMm:publicField('ruby','distanceMm'),
    fontName:publicField('ruby','fontName','ふりがなの書体名（Rubyの5番目の引数）。省略時は呼出から省き標準（CR-015）'),color:publicField('ruby','color','ふりがなの文字色RxxGxxBxx（Rubyの8番目の引数）。省略時は呼出から省き標準（CR-015）')},
  'character-decoration':{...Object.fromEntries(['underline','strikeThrough','fill'].flatMap(k=>[[k+'.mode',setOnly],[k+'.value',publicField('decoration',k,k==='fill'?'塗り濃度1..100／パターン101..107のコード':'線種コード1..15')],[k+'.color',publicField('decoration','color','範囲内の全装飾で共有する1色。同じ値を各呼出へ渡す')]]))},
  'character-font-style':{mode:setOnly,value:publicField('fontStyle','style','regular→標準、bold→太字、italic→斜体')},
  'character-color':{mode:setOnly,value:publicField('textColor','color')},
  'character-font':{'fontName.mode':setOnly,'fontName.value':publicField('fontName','name'),'westernFont.mode':setOnly,'westernFont.value':publicField('fontName','westernName','欧文の書体名、または 10（和文フォント）。半角の字の範囲だけ（CR-045）'),'westernFont.japaneseName':publicField('fontName','name','westernName 10 のときの和文の書体（Font(和文,,10)）（CR-045）')},
  'character-border':{mode:setOnly,value:publicField('border','lineType','線種コード1..15'),color:publicField('border','color','他の文字装飾と共有する飾り色')},
  'emphasis-mark':{mode:setOnly,value:publicField('emphasisMark','kind','傍点の種類 1（｀）・2（・）'),color:publicField('emphasisMark','color','範囲の文字色（傍点はこの色で描かれる。飾り色ではない）')},
  'body-keisen':{
    ...classify(['canvas.rows','canvas.columns'],fixed('空白観測キャンバスの大きさは、いちばん遠い点の後に余白 1 行・1 桁を残してコンパイラが決定')),
    ...classify(['canvas.leading','canvas.lineSpacing','canvas.paged','canvas.trailing','canvas.following'],internal('本文罫線の文書は表の前の段落と改行幅を持たない')),
    'line.type':publicField('bodyRulesDocument','rules','規則ごとに 1 つの line 操作へ変換'),'line.mode':fixed('draw（最終状態。変更・消去の履歴は内部 Recipe のみ）'),
    'line.from':publicField('bodyRule','from','線の端（ページ 1 の行と半角の桁）'),'line.to':publicField('bodyRule','to','線の端（from と同じ行か同じ桁）'),
    'line.lineType':publicField('bodyRule','lineType','罫線表と同じ Keisen の線種 1..15'),'line.color':publicField('bodyRule','color'),
    'point.row':publicField('bodyRulePoint','row'),'point.column':publicField('bodyRulePoint','column'),
    'canvas.cursor':publicField('bodyRulesDocument',['cursorColumn','cursorRow'],'罫線モードのカーソル位置（CR-047）。半角・通常（既定）のときは付けない。位置は全角でも半角の桁と本文の行で数える'),
    'cursor.column':publicField('bodyRulesDocument','cursorColumn','half-width→2、full-width→1（KeisenMode の 1 つ目の引数）。全角では縦の線が半角の桁の右の端に来る'),'cursor.row':publicField('bodyRulesDocument','cursorRow','normal→1、between-lines→2（KeisenMode の 2 つ目の引数）。行間では横の線が行の間に来る。3 つ目（引き方）はいつも 1（自由）'),
    'cursor.columnLines':internal('縦の線ごとのカーソル位置（CR-048）は罫線表だけ。本文罫線は文書全体の 1 つの位置で引く'),
  },
  'keisen-table':{
    'canvas.leading':publicField('tableDocument',['leadingParagraphs','blankLinesBefore'],'blankLinesBefore（CR-029）は空の段落として後ろに足す。表の前の本文の段落（CR-009）。表と座標を、段落が占める行の分（折り返しを含む。実行時に読む）だけ下へずらす'),'leading.text':publicField('leadingParagraph','text','段落の字（空なら空行。長ければ折り返す）'),'leading.size':publicField('leadingParagraph','sizePt','その段落の字の大きさ（pt）。省けば文書の大きさ'),'leading.spacing':publicField('leadingParagraph','spacing','その段落の前と後の空き（mm または ％）'),
    'canvas.following':publicField('tableDocument','trailingParagraphs','表の後ろの字のある本文の段落（CR-046）。本文と一緒に表より先に入れ、字ごとと文書の終わりを読み戻す。内部の trailingParagraphs（CR-039 の空の段落）とは別'),'following.text':publicField('trailingParagraph','text'),
    'canvas.cursor':publicField('tableDocument',['cursorColumn','cursorRow','columnLineCursors'],'罫線モードのカーソル位置（CR-047）。半角・通常（既定）のときは付けない。位置は全角でも半角の桁と本文の行で数える。columnLineCursors（CR-048）があれば、いつも付ける'),
    'cursor.columnLines':publicField('tableDocument','columnLineCursors','縦の線ごとの列位置（CR-048）。左から順に列の数 + 1 個、half-width→2、full-width→1（線ごとの KeisenMode の 1 つ目の引数）。column の代わり。横の線は両端の線のちょうど上で終わるように引く（両端が違えば 2 つに分ける）'),
    'cursor.column':publicField('tableDocument','cursorColumn','half-width→2、full-width→1（KeisenMode の 1 つ目の引数）。全角では縦の線が半角の桁の右の端に来る'),'cursor.row':publicField('tableDocument','cursorRow','normal→1、between-lines→2（KeisenMode の 2 つ目の引数）。行間では横の線が行の間に来る。3 つ目（引き方）はいつも 1（自由）'),
    'tableEvenly.type':fixed('tableEvenly'),'tableEvenly.cell':publicField('tableCell','annotations','均等割付を付けるセル（CR-046）。セルの字を入れた後に付ける'),'tableEvenly.start':publicField('range','start','セルの字の中の位置'),'tableEvenly.end':publicField('range','end','セルの字の中の位置'),
    'tableEvenly.width':publicField('evenly','width','半角の桁の整数。範囲の前後の字と合わせてセルの中に収まること'),'tableEvenly.unit':publicField('evenly','unit','character→101（カラム）だけ'),
    'tableText.type':fixed('tableText'),'tableText.cell':publicField('tableDocument','cells','文字を持つセル。結合セルは左上位置で指定'),
    'tableText.text':publicField('tableCell','text','最終状態のセル文字。結合後のセル幅から決まる文字数上限を検査。置換・消去の履歴は内部Recipeのみ'),
    'tableText.size':publicField('tableCell','sizePt','セル文字の文字サイズ（CR-034、6〜36pt）。打った後に範囲を選んで CharacterAttribute で付け、字ごとに読み戻す'),
    ...classify(['tableRule.type','tableRule.axis','tableRule.boundary','tableRule.lineType','tableRule.color'],internal('表境界単位の変更・復元履歴は内部Recipeのみ。外部の最終状態契約には未公開')),
    ...classify(['canvas.rows','canvas.columns'],fixed('空白観測キャンバスの大きさはコンパイラが決定')),
    'table.type':fixed('table'),'table.rows':publicField('tableDocument',['rows','rowHeights'],'行数と行高（通常行単位）から罫線境界列へ変換'),
    'table.columns':publicField('tableDocument',['columns','columnWidths','leftOffset'],'列数と列幅（半角単位・偶数）と左の線の半角の桁（CR-010、省略は今の桁 2）から罫線境界列へ変換'),
    'canvas.lineSpacing':publicField('tableDocument','lineSpacing','本文の行ごとの改行幅（CR-027）。表の行・表の外の段落のどちらにも付く'),
    'canvas.trailing':publicField('tableDocument','blankLinesAfter','表の最後の行（文書の終わり）の後ろの空の段落（CR-039、0〜5）。その段落と文書の終わりのページを読み戻す'),'canvas.paged':publicField('tableDocument','allowPageBreak','表が 2 ページ目へ続いてよい（CR-029）。表の行を段落としてたどる'),
    'lineSpacing.line':publicField('tableLineSpacing','line','ページ1の本文の行の番号（文書の頭から。行を含む段落に付く）'),
    'lineSpacing.value':publicField('tableLineSpacing','type','CR-022 の改行幅種類（1〜7、free は 100）'),'lineSpacing.amount':publicField('tableLineSpacing','amount'),'lineSpacing.unit':publicField('tableLineSpacing','unit','mm は 1、percent は 100'),
    'lineSpacing.control':publicField('tableLineSpacing','type','wider・narrower は LineSpacingControl の 1・2（［改行幅］の「広く」「せまく」）'),
    'ruleGap.type':publicField('tableDocument','ruleGaps','横の線の一部を消す（CR-027）。ほかの操作の後に罫線モードの消去で'),'ruleGap.row':publicField('tableRuleGap','rule','横の線の番号（0 が上）から境界の行へ'),
    'ruleGap.from':publicField('tableRuleGap','from','表の左の線からの半角の桁'),'ruleGap.to':publicField('tableRuleGap','to','表の左の線からの半角の桁'),
    'table.lineType':publicField('tableDocument','lineType','省略時は一太郎の現在の設定値'),'table.color':publicField('tableDocument','color','省略時は一太郎の現在の設定値'),
    'tableAttribute.type':fixed('tableAttribute'),
    'tableAttribute.attribute':fixed('cells.attributesのキーから導出。全表一括指定は未公開'),
    'tableAttribute.value':fixed('cells.attributesの値から導出'),
    'tableAttribute.cell':publicField('tableDocument','cells','最終状態を持つセル集合。順序は正規化'),
    'cell.row':publicField('tableCell','row'),'cell.column':publicField('tableCell','column'),
    ...Object.fromEntries(KEISEN_CELL_FIELDS.map(field=>['cellValue.'+field,publicField('cellAttributes',field)])),
  },
  'keisen-table-resize':classify(['tableResize.type','tableResize.axis','tableResize.index','tableResize.delta'],internal('寸法変更の操作履歴は未公開')),
  'keisen-table-structure':{
    ...classify(['tableBand.type','tableBand.axis','tableBand.mode','tableBand.index','tableBand.size','cellSplit.type','cellSplit.cell','cellSplit.rows','cellSplit.columns'],internal('行列の追加・削除と分割の操作履歴は内部Recipeのみ。外部は最終状態の行列数・寸法・結合で表す')),
    'cellMerge.type':publicField('tableDocument','merges','結合矩形ごとに1つのcellMergeへ変換。重なりは拒否'),'cellMerge.from':publicField('tableMerge','from','最終状態の結合矩形の左上'),'cellMerge.to':publicField('tableMerge','to','最終状態の結合矩形の右下'),
    'cellAddress.row':publicField('tableAddress','row'),'cellAddress.column':publicField('tableAddress','column'),
  },
  'keisen-table-topology':classify(['tableDivide.type','tableDivide.axis','tableDivide.parts','tableMerge.type','tableMerge.axis','tableMerge.boundary'],internal('分割・結合の操作履歴は未公開')),
  'document-font':{
    japaneseName:publicField('font','name'),size:publicField('font','sizePt'),sizeUnit:fixed('ポイント単位3のみ'),
    scaleY:publicField('font','scaleYPercent','縦拡大率（%、50〜200。CR-044）'),scaleX:publicField('font','scaleXPercent','横拡大率（%、50〜200。CR-044）'),
    westernName:publicField('font','westernName','欧文フォント名（書体名、または 10＝和文フォント。CR-045）'),
    ...classify(['japaneseStyle','westernStyle','digitFont'],internal('文書フォントのこの属性は未公開')),
  },
  'document-typesetting':{
    justification:publicField('typesetting','justification','true→1（必ず行末まで揃える）、false→0。2は一太郎が拒否'),kinsoku:publicField('typesetting','kinsoku','true→1、false→0'),
    lineStartForbidden:publicField('typesetting','lineStartForbidden','文字列全体を置換'),lineEndForbidden:publicField('typesetting','lineEndForbidden','文字列全体を置換'),
    hanging:publicField('typesetting','hanging','true→1。追い込み0の明示が必要'),pushIn:publicField('typesetting','pushIn'),bracketOverlap:publicField('typesetting','bracketOverlap','false→0。追い込み0の明示が必要'),
    westernSpace:publicField('typesetting','westernSpace','和欧文間スペース。true→1、false→0。全角と半角英数字の連なりの間の空きの有無で、量は指定できない（CR-016）'),
    westernTight:publicField('typesetting','westernTight','欧文密着。true→1、false→0（CR-016）'),
    japaneseFontHalfAlnum:publicField('typesetting','japaneseFontHalfAlnum','和文フォント半角英数字。true→1、false→0。欧文フォントが和文フォントのままの文書では空きにも効く（CR-016）'),
    spreading:internal('設定値が反映されないため未公開（記録のみ）'),
    ...classify(['wordWrap','hyphenation','separatorMargin','separatorMarginUnit','halfBracketsJapanese','basePosition','lineStartShift','keisenLineStretch','wordRuleApprox'],internal('ワードラップ・ベース位置等の体裁は未公開（全項目を保存前後で記録・比較）')),
  },
  'document-page':{position:publicField('pageNumber','position','none→0、bottom-left→1、bottom-center→2、bottom-right→3、top-left→4、top-center→5、top-right→6。verticalKanji のとき left-top→1、left-middle→2、left-bottom→3、right-top→4、right-middle→5、right-bottom→6'),margin:publicField('pageNumber',['marginMm','marginInch'],'marginMm は整数の mm、marginInch は 0.01 インチの倍数（CR-052）'),marginUnit:fixed('mm（1）。marginInch と unitOnly のときインチ（2）。単位は文書スタイルの6つの距離で共通'),decoration:publicField('pageNumber','decoration','保存される文字列。印字結果は未検証（縦書き時漢数字では印刷されない）'),start:publicField('pageNumber','start'),distribution:publicField('pageNumber','distribution','true→1、false→0（CR-051）'),kanji:publicField('pageNumber','verticalKanji','true→1、false→0。縦組の文書だけ。位置は left-top〜right-bottom（CR-051）'),pageNumberLast:publicField('pageNumber','setLast','true→ページ番号を文書スタイルの最後に設定（インチの試料と同じ順番）。命令の順番だけを変える（CR-057）'),pageNumberUnitOnly:publicField('pageNumber','unitOnly','距離を渡さずに単位だけをインチにする。inch→DocumentStylePage(,,2)、inch-by-margins→DocumentStyleMargin(,,,,2)。文書スタイルの最後（CR-058）')},
  'document-paper':{name:publicField('page',['paper','orientation'],'「<paper> 単票・縦方向／横方向」の用紙名へ変換。実機確認済みの10名のみ')},
  'document-style-source':{styleSource:publicField('textDocument','styleSource','new-document→設定しない（基準試料・試料とも文書スタイルのsetterを呼ばない）。読み戻し値を記録')},
  'document-layout':{orientation:publicField('textDocument','writingMode','horizontal→1、vertical→2。0.42.0 から縦書きでも複数段落と範囲注釈（CR-035、2000 字まで）、0.43.0 から罫線表も縦書きに（CR-034、keisen-table の writingMode）')},
  'document-columns':{gap:publicField('columnFormat','gapMm','mm（gapUnit=1）'),rule:publicField('columnFormat','rule'),
    twoEnabled:publicField('columnFormat','twoColumn','指定時に1'),twoGap:publicField('columnFormat','twoColumn','gapMm'),twoChars:publicField('columnFormat','twoColumn','chars'),
    threeEnabled:publicField('columnFormat','threeColumn','指定時に1'),threeGap:publicField('columnFormat','threeColumn','gapMm'),threeChars:publicField('columnFormat','threeColumn','chars'),
    twoSpacing:fixed('一太郎が字数から計算した値を読み戻して記録。要求値にしない'),threeSpacing:fixed('一太郎が字数から計算した値を読み戻して記録。要求値にしない'),
    gapUnit:fixed('mm（1）に固定'),spacingUnit:fixed('設定しない。読み戻した単位を記録')},
  'document-style':Object.fromEntries([...STYLE_FIELDS,'layoutPriority'].map(field=>[field,publicField('documentStyle',field,'優先側と余白は必須、従属側は任意。明示値を保存・再読込で照合。字間・行間は%、余白はmm')])),
};

function schemaFields(node,schema) {
  if(node.$ref)node=schema.$defs[node.$ref.split('/').at(-1)];
  if(!node)throw new Error('Missing publication schema definition');
  return new Set([...Object.keys(node.properties ?? {}),...(node.oneOf ?? []).flatMap(branch=>[...schemaFields(branch,schema)])]);
}

export function buildParameterExposure({inventory=internalParameterInventory(),policy=PARAMETER_EXPOSURE,schema=SAMPLE_SCHEMA}={}) {
  const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
  if(!same(Object.keys(inventory),Object.keys(policy)))throw new Error('Parameter exposure capability inventory/policy mismatch');
  const parameters=[];
  for(const [capability,fields] of Object.entries(inventory)) {
    if(!same(fields,Object.keys(policy[capability])))throw new Error(`Unclassified or obsolete internal parameter: ${capability}`);
    for(const parameter of fields) {
      const decision=policy[capability][parameter];
      if(!['public','fixed','internal-only'].includes(decision.status)||!decision.note?.trim())throw new Error(`Invalid parameter exposure: ${capability}.${parameter}`);
      if(decision.status==='public') {
        if(!schema.$defs[decision.definition]||![].concat(decision.field).every(field=>schemaFields(schema.$defs[decision.definition],schema).has(field)))throw new Error(`Missing public parameter: ${capability}.${parameter}`);
      } else if(decision.definition || decision.field)throw new Error(`Nonpublic parameter has a public mapping: ${capability}.${parameter}`);
      parameters.push({capability,parameter,...decision});
    }
  }
  return {schemaVersion:1,parameters};
}

export function checkPublicParameterCoverage(bindings,schema=SAMPLE_SCHEMA) {
  const {parameters}=buildParameterExposure({schema});
  for(const binding of Object.values(bindings)) {
    for(const field of schemaFields(schema.$defs[binding.definition],schema)) {
      // Structural containers/discriminators are not capability parameters.
      const property=schema.$defs[binding.definition].properties?.[field];
      if(field==='kind'&&property?.const)continue;
      if(property?.$ref && Object.values(bindings).some(b=>property.$ref===`#/$defs/${b.definition}`))continue;
      if(property?.items?.$ref==='#/$defs/annotation')continue;
      if(!parameters.some(p=>p.status==='public'&&p.definition===binding.definition&&[].concat(p.field).includes(field)))throw new Error(`Public parameter has no internal mapping: ${binding.definition}.${field}`);
    }
  }
}

export function renderParameterExposure(exposure=buildParameterExposure()) {
  const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('|','&#124;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('`','&#96;').replace(/\r?\n/g,'<br>');
  return ['# 内部パラメータと外部公開の対応（自動生成）','',
    '<!-- Generated by node scripts/generate-capabilities.mjs. DO NOT EDIT. -->','',
    '直接編集禁止。[保守手順](../developer-guide.md) / [機械可読版](../../parameter-exposure.json) / [外部パラメータ詳細](sample-capabilities.md)','',
    'publicは外部の意味ベースの指定へ対応、fixedはコンパイラが固定/導出（自由指定不可）、internal-onlyは未公開です。対応は同じ値域の全面公開を意味しません。外部値域は正式Schemaに従います。範囲のtarget/type/attribute等の参照・識別子はコンパイラが構成します。表は各操作/セル属性を展開しています。未実装の能力には実行パラメータがありません。','',
    '| 内部Capability | 内部パラメータ | 公開区分 | 外部Schema / field | 対応・未公開理由 |','|---|---|---|---|---|',
    ...exposure.parameters.map(p=>`| ${escape(p.capability)} | ${escape(p.parameter)} | ${p.status} | ${p.status==='public'?`[${escape([].concat(p.field).map(field=>p.definition+'.'+field).join(', '))}](../../schemas/sample-catalog.schema.json#/$defs/${p.definition})`:'—'} | ${escape(p.note)} |`),''].join('\n');
}
