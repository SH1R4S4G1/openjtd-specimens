// Public help: Columns t26m9otv, CancelColumns t26m48hf, GetColumns t26m3d2r.
export const DOCUMENT_COLUMNS_FIELDS=['documentColumns','columnRange','columnBreaks'];
// Partial range (probe tmp/probe-columns-range-v2.mjs): Columns(n) at the start of
// the first paragraph opens a section to the document end; CancelColumns() at the
// start of the next paragraph closes it. A selected range is not used.
export function validateColumnRange(range,steps,text){
 if(range===undefined)return undefined;const p=columnParagraphs(text);
 if(!range||Object.getPrototypeOf(range)!==Object.prototype||Object.keys(range).some(k=>!['from','to'].includes(k))||!Number.isInteger(range.from)||!Number.isInteger(range.to)||range.from<0||range.to<range.from||range.to>=p.length||(range.from===0&&range.to===p.length-1))throw Error('Column range needs zero-based from<=to inside the text and must not cover the whole document');
 if(!Array.isArray(steps)||steps.length!==1||![2,3].includes(steps[0]))throw Error('A column range takes exactly one step of 2 or 3 columns');
 return {from:range.from,to:range.to};
}
export const COLUMN_BASE_FEATURES={font:{japaneseName:'游明朝',japaneseStyle:'標準',westernName:10,digitFont:11,size:10.5,sizeUnit:3,scaleX:100,scaleY:100},paper:{name:'A4 単票・縦方向'},layout:{orientation:1}};
// CR-036: up to 4096 characters (a body that flows over two pages of two columns).
export function columnParagraphs(text){const p=text.replace(/\r\n|\r/g,'\n').split('\n');if(p.length<3||p.length>8||text.length>4096||p.some(s=>!s.length||s.length>1024||/[\s\x00-\x1f\x7f\uD800-\uDFFF\p{M}]/u.test(s)))throw Error('Document columns require 3..8 nonempty BMP paragraphs without whitespace, max 4096 characters');return p;}
// CR-036: breaks at paragraph starts (index of the original paragraph, 1..last): 'column' is InsertColumns (改段),
// 'page' is InsertPage(1). Each adds a paragraph before its paragraph (tmp/cr035-probe c1): an empty one for a
// column break (its head reads type 10), one holding the page break mark (type 12). A column break sends
// the next paragraph to the next column, a page break to the next page even from the first column.
export function validateBreaks(breaks,text,range){
 if(breaks===undefined)return [];const n=columnParagraphs(text).length;
 if(!Array.isArray(breaks)||!breaks.length||breaks.length>4||range)throw Error('Column breaks: 1..4, with whole-document columns only');
 let last=0;return breaks.map(b=>{if(!b||Object.keys(b).some(k=>!['paragraph','kind'].includes(k))||!Number.isInteger(b.paragraph)||b.paragraph<=last||b.paragraph>=n||!['column','page'].includes(b.kind))throw Error('Column breaks: increasing paragraph 1..'+(n-1)+', kind column or page');last=b.paragraph;return {paragraph:b.paragraph,kind:b.kind};});
}
// The paragraphs the document has after the breaks: an empty one before each break's paragraph.
export function brokenParagraphs(paragraphs,breaks){const out=[];for(const [p,line] of paragraphs.entries()){const b=breaks.find(x=>x.paragraph===p);if(b)out.push({line:'',break:b.kind});out.push({line,original:p});}return out;}
export function validateDocumentColumns(steps,text){columnParagraphs(text);if(!Array.isArray(steps)||steps.length>8||steps.some(n=>![1,2,3].includes(n)))throw Error('Document columns: at most 8 steps, each 1, 2 or 3');return [...steps];}
export function columnsMacro({text,steps,q,range,breaks}){
 steps=validateDocumentColumns(steps,text);const original=columnParagraphs(text);range=validateColumnRange(range,steps,text);breaks=validateBreaks(breaks,text,range);
 const after=brokenParagraphs(original,breaks);let paragraphs=original;
 const at=n=>['CancelMode()','CancelAllRange()','JumpStart()',...(n?['NextParagraph('+n+')']:[])];
 // CR-036: after the breaks, each break paragraph's head (its character type, 10 or 12) and where the
 // next paragraph starts are recorded; the original paragraphs are walked at their new indexes.
 function snapshot(stage){const out=[];const list=stage==='initial'||!breaks.length||/^(step|cleared)-/.test(stage)?original.map((line,p)=>({line,original:p,walk:p})):after.map((item,w)=>({...item,walk:w}));
  for(const item of list){if(item.break){out.push(...at(item.walk),'%cp=GetPosition(1)','%result.LinePrint('+q('columns.'+stage+'.break.'+item.walk+'=')+' & GetCharacterType())','NextParagraph(1)','%cp=GetPosition(1)','%result.LinePrint('+q('columns.'+stage+'.after.'+item.walk+'=')+' & GetPage() & "/" & GetRow() & "/" & GetColumn() & "|" & %cp('+q('X方向位置')+') & "," & %cp('+q('Y方向位置')+'))');continue;}
  const p=item.walk,line=item.line;out.push(...at(item.walk));if(line.length>24){const base='columns.'+stage+'.'+p+'.';out.push('for %ck=0 to '+(line.length-1),'%result.LinePrint('+q(base)+' & %ck & ".char=" & GetCharacter())','%result.LinePrint('+q(base)+' & %ck & ".count=" & GetColumns())','CursorRight(1)','next');}else for(let k=0;k<line.length;k++){const key='columns.'+stage+'.'+p+'.'+k;out.push('%result.LinePrint('+q(key+'.char=')+' & GetCharacter())','%result.LinePrint('+q(key+'.count=')+' & GetColumns())','CursorRight(1)');}out.push(...at(item.walk),'RangeMode(3)','RangeStart()','RangeEnd(1,1)','%ct=GetString(1)','%cn=0','foreach %cv in %ct','%cn=%cn+1','%result.LinePrint('+q('columns.'+stage+'.'+p+'.text.')+' & %cn & "=" & %cv)','next','%result.LinePrint('+q('columns.'+stage+'.'+p+'.lines=')+' & %cn)');}out.push('CancelAllRange()');return out;}
 if(range){const apply=[...snapshot('initial'),...at(range.from),'Columns('+steps[0]+')',...(range.to<paragraphs.length-1?[...at(range.to+1),'CancelColumns()']:[]),...snapshot('step-0')];return {apply,snapshot};}
 const apply=snapshot('initial');let current=1;for(const [i,count] of steps.entries()){apply.push(...at(0),'SelectAll(1)');if(current!==1){apply.push('CancelColumns()',...snapshot('cleared-'+i),...at(0),'SelectAll(1)');}if(count!==1)apply.push('Columns('+count+')');apply.push(...snapshot('step-'+i));current=count;}
 // CR-036: the breaks, last first so the earlier paragraph indexes stay valid, then their own snapshot.
 if(breaks.length){for(const b of [...breaks].reverse())apply.push(...at(b.paragraph),b.kind==='column'?'InsertColumns()':'InsertPage(1)');apply.push(...snapshot('breaks'));}
 return {apply,snapshot};
}
// ignoreSpaces: a frame makes GetString show an extra body space; characters are
// still compared one by one, and column paragraphs never contain whitespace.
export function verifyColumns(meta,{text,steps,ignoreSpaces=false,range,breaks}){
 steps=validateDocumentColumns(steps,text);range=validateColumnRange(range,steps,text);breaks=validateBreaks(breaks,text,range);const paragraphs=columnParagraphs(text),stages=[['initial',1]],differences=[],snapshots={},breakChecks=[];let current=1;
 const after=brokenParagraphs(paragraphs,breaks);
 // With a range, paragraphs outside it stay one column at every stage.
 const expectedCount=(stage,p,count)=>range&&stage!=='initial'&&(p<range.from||p>range.to)?1:count;
 for(const [i,n] of steps.entries()){if(current!==1)stages.push(['cleared-'+i,1]);stages.push(['step-'+i,n]);current=n;}if(breaks.length)stages.push(['breaks',current]);stages.push(['before-save',current],['reopened',current]);
 for(const [stage,count] of stages){const observed=[];const broken=breaks.length&&['breaks','before-save','reopened'].includes(stage);
  // CR-036: a break paragraph's head is type 10 (column break) or 12 (page break); where the next paragraph starts is recorded.
  if(broken)for(const [w,item] of after.entries())if(item.break){const head=meta['columns.'+stage+'.break.'+w],next=meta['columns.'+stage+'.after.'+w];if(typeof head!=='string'||typeof next!=='string')throw Error('Missing column break readback');
   const want=item.break==='column'?'10':'12';if(head!==want)differences.push({phase:stage,paragraph:w+1,expected:{break:item.break,characterType:want},actual:{characterType:head}});breakChecks.push({stage,before:after[w+1].original,kind:item.break,characterType:head,nextStart:next});}
  for(const [p,line] of paragraphs.entries()){const walk=broken?after.findIndex(item=>item.original===p):p,base='columns.'+stage+'.'+walk;let characters='';const counts=[];for(let k=0;k<line.length;k++){const key=base+'.'+k,character=meta[key+'.char'],raw=meta[key+'.count'];if(typeof character!=='string'||!/^\d+$/.test(raw??''))throw Error('Missing column character/getter: '+key);characters+=character;counts.push(Number(raw));}const length=Number(meta[base+'.lines']);if(!Number.isInteger(length)||length<1||length>2048)throw Error('Missing column paragraph text');let selected='';for(let n=1;n<=length;n++){const s=meta[base+'.text.'+n];if(typeof s!=='string')throw Error('Missing selected paragraph line');selected+=s;}if(characters!==line||(ignoreSpaces?selected.replaceAll(' ',''):selected)!==line||counts.some(n=>n!==expectedCount(stage,p,count)))differences.push({phase:stage,paragraph:p+1,expected:{text:line,columns:expectedCount(stage,p,count)},actual:{characters,selected,counts}});observed.push({text:characters,columns:counts});}snapshots[stage]=observed;}
 return {snapshots,differences,proof:{version:1,passed:!differences.length,reopened:!differences.some(d=>d.phase==='reopened'),steps,...(range?{range}:{}),...(breaks.length?{breaks,breakChecks}:{}),checks:[],scope:'Each character in each logical paragraph and its GetColumns value; replacement first checks return to one column',limitations:['Only whole-document horizontal 1/2/3-column trials; no nested sections','Physical coordinates, pagination, headers and inherited styles are not verified','GetString physical wrapping and empty structural lines are joined only alongside independent per-character checks']}};
}
