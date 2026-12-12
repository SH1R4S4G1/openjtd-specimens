import {createTableGeometry,cellAt,mergeTableCells,splitTableCell,changeTableBand,tableGeometrySegments} from './table-geometry.mjs';

// CR-046 (0.55.0): tableEvenly gives characters start..end of a cell's text an evenly spacing of width
// half-width columns (EvenlySpacing(width,101,1)); unit is 101 (カラム), the only one checked against the cell.
export const STRUCTURED_FIELDS={tableBand:['type','axis','mode','index','size'],cellMerge:['type','from','to'],cellSplit:['type','cell','rows','columns'],ruleGap:['type','row','from','to'],tableEvenly:['type','cell','start','end','width','unit']};
// The characters of a cell: up to the half-width columns between its rules, two for each, less one (CR-046:
// the conservative 4 of the first version was not a limit of Ichitaro; 19 characters in a 40-column cell stay on one line).
// CR-048 (0.57.0): the text area runs from the half-width column after the left line (one more after a full-width one) to
// the column before the right line, whatever its cursor: width - 1 columns, one less after a full-width left line
// (tmp/cr048-probe-r2, all eight cursor and width-parity patterns at their limit and one past it). Even widths keep
// width/2-1 characters; an odd width after a half-width left line takes one more. An evenly spacing stops at the area's end.
export const textArea=(width,leftFull=false)=>width-1-(leftFull?1:0);
export const cellCapacity=(width,leftFull=false)=>Math.floor(textArea(width,leftFull)/2);
// CR-047 (0.56.0): the cursor position of ruled-line mode, KeisenMode's first two arguments (column 1 全角 / 2 半角,
// row 1 通常 / 2 行間); the third (引き方) is always 1 (自由). Omitted, 2,1 as before. Probes (tmp/cr047-probe-r*,
// PDF coordinates): with 全角 every vertical rule lies on the right edge of the half-width column Jump names
// (+0.937mm, half a column; 2x instead of 2x-1 quarter characters), and so does the end of every
// horizontal rule and of a rule gap; cell text starts one whole half-width column further right (+1.875mm).
// With 行間 every horizontal rule lies halfway down to the next line (+2.963mm of a 5.927mm pitch). The grid
// read with the half-width/normal cursor shows them as 全角上/下 and 行間左/右 arms (cursorArms).
export const keisenCursorArguments=canvas=>[canvas?.cursor?.column??2,canvas?.cursor?.row??1,1];
export const keisenCursorMode=canvas=>`KeisenMode(${keisenCursorArguments(canvas).join(',')})`;
export const defaultCursor=canvas=>!canvas?.cursor||canvas.cursor.column===2&&canvas.cursor.row===1;
// The arms a unit segment [y,x,yy,xx] reads as in the grid: a horizontal segment from column x to x+1 on line y, a
// vertical one from line y to y+1 at column x. 全角 moves the segment half a column right (a horizontal one then fills
// column x+1 from its left to its right edge; a vertical one reads as 全角上/下); 行間 moves it half a line down (a
// vertical one then fills line y+1 from top to bottom; a horizontal one reads as 行間左/右).
export function cursorArms([y,x,yy,xx],cursor){
 const full=cursor?.column===1,between=cursor?.row===2;
 if(y===yy){const [l,r]=between?['行間左','行間右']:['通常左','通常右'];return full?[[y,x+1,l],[y,x+1,r]]:[[y,x,r],[y,x+1,l]];}
 const [u,d]=full?['全角上','全角下']:['半角上','半角下'];return between?[[y+1,x,u],[y+1,x,d]]:[[y,x,d],[y+1,x,u]];
}
// CR-048 (0.57.0): canvas.cursor.columnLines gives KeisenMode's column (1 全角, 2 半角) for each vertical line of the table,
// left to right (columns are the table's half-width column boundaries); the row stays canvas.cursor.row. A vertical unit
// segment is drawn with its line's cursor. A horizontal one lies between two lines; the run between them is drawn so it
// ends exactly on both: with their cursor when they agree, else full-width from the full-width line and one half-width
// unit at the half-width line (full-width cL..cR-2 and half-width cR-1, or half-width cL and full-width cL..cR-1; the
// two pieces overlap by half a column). Ichitaro then draws the corners on the lines (tmp/cr048-probe-r1, PDF).
export const lineCursor=(canvas,columns,x)=>canvas?.cursor?.columnLines?canvas.cursor.columnLines[columns.indexOf(x)]:canvas?.cursor?.column??2;
export function segmentCursors([y,x,yy,xx],canvas,columns){
 const lines=canvas?.cursor?.columnLines;if(!lines)return [canvas?.cursor?.column??2];
 if(y!==yy)return [lineCursor(canvas,columns,x)];
 const i=columns.findLastIndex(c=>c<=x),[left,right]=[lines[i],lines[i+1]];
 if(left===right)return [left];
 if(left===1)return [x<=columns[i+1]-2?1:2];
 return x===columns[i]?[2,1]:[1];
}
export const segmentArms=(e,canvas,columns)=>segmentCursors(e,canvas,columns).flatMap(column=>cursorArms(e,{column,row:canvas?.cursor?.row??1}));
// The KeisenMode pieces of each run between two adjacent vertical lines, for the proof.
export function horizontalRuns(canvas,columns){
 const row=canvas.cursor.row??1,lines=canvas.cursor.columnLines;
 return columns.slice(0,-1).map((from,i)=>{const to=columns[i+1],[left,right]=[lines[i],lines[i+1]],piece=(column,a,b)=>({keisenMode:[column,row,1],from:a,to:b});
  return {from,to,pieces:left===right?[piece(left,from,to)]:left===1?[piece(1,from,to-1),piece(2,to-1,to)]:[piece(2,from,from+1),piece(1,from,to)]};});
}
// Tables beyond 2x2 exist only on the structured path (the original path
// accepts at most three boundaries per axis), so they select it as well. So
// does cell text in a row taller than two lines: the original text proof
// expects one physical line per cell, the structured proof reads every line.
const tallRows=op=>Array.isArray(op.rows)&&op.rows.some((n,i)=>i&&n-op.rows[i-1]>2);
// Wide tables (CR-010): a left line before half-width column 3, a right line past 21,
// even columns or a column narrower than 4 are beyond what the original path accepts
// (odd columns inside a 23-column canvas, at least 4 apart), so they select this path.
const wide=op=>Array.isArray(op.columns)&&(op.columns[0]<3||op.columns.at(-1)>21||op.columns.some((n,i)=>n%2===0||i&&n-op.columns[i-1]<4));
// CR-047: a table drawn with another cursor position always takes this path (the original path is not tried with it).
export const hasStructuredOperations=(ops,canvas)=>ops.some(op=>op.type==='table'&&!defaultCursor(canvas)||Object.hasOwn(STRUCTURED_FIELDS,op.type)||op.type==='tableText'&&op.size!==undefined||op.type==='table'&&(op.rows?.length>3||op.columns?.length>3||wide(op)||tallRows(op)&&ops.some(o=>o.type==='tableText')));
export function supportsTableProof(ops,proof){
 if(proof?.cellGetterMode!=='normal-editing')return false;
 const cursorMode=proof?.cursor?.keisenMode;
 // CR-048: a table drawn with a cursor per vertical line records columnLines instead of one keisenMode.
 if(hasStructuredOperations(ops)||Array.isArray(cursorMode)&&(cursorMode[0]!==2||cursorMode[1]!==1)||Array.isArray(proof?.cursor?.columnLines))return proof.version===4&&proof.textVerified===true;
 return [2,3].includes(proof.version)&&(!ops.some(op=>op.type==='tableText')||(proof.version===3&&proof.textVerified===true));
}
const ensure=(ok,m)=>{if(!ok)throw new Error('Structured table: '+m);};
const fields=(v,keys)=>{ensure(v&&Object.getPrototypeOf(v)===Object.prototype&&!Array.isArray(v),'object required');for(const k of Reflect.ownKeys(v))ensure(typeof k==='string'&&keys.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),'unknown or non-data field');};
const rgb=v=>typeof v==='string'&&/^R(0|[1-9]\d{0,2})G(0|[1-9]\d{0,2})B(0|[1-9]\d{0,2})$/.test(v)&&v.match(/\d+/g).every(n=>+n<=255);
const attrs={alignment:'文字揃え',textColor:'文字色',bold:'太字',italic:'斜体',fill:'塗りつぶし',color:'飾り色'};
const sides=['全角上','全角下','半角上','半角下','通常左','通常右','行間左','行間右'];
const rect=(s,c)=>({top:s.rows[c.top],bottom:s.rows[c.bottom],left:s.columns[c.left],right:s.columns[c.right]});
const sortedCells=s=>[...s.cells].sort((a,b)=>s.rows[a.top]-s.rows[b.top]||s.columns[a.left]-s.columns[b.left]);
const point=p=>{fields(p,['row','column']);ensure(Number.isInteger(p.row)&&Number.isInteger(p.column)&&p.row>=1&&p.column>=1,'one-based cell address required');};
const segmentKey=s=>s.join(',');
const edges=s=>s?new Map(tableGeometrySegments(s).map(e=>[segmentKey(e),e])):new Map();
function probe(s,c){const box=rect(s,c),crossing=s.cells.filter(v=>s.rows[v.top]<box.top+1&&s.rows[v.bottom]>box.top+1).sort((a,b)=>a.left-b.left);return {...box,cellColumn:crossing.findIndex(v=>v.id===c.id)+1};}

// Stages carry physical text anchors as well as cell lineage. The native
// operations preserve positions; inserted bands translate anchors, deletion
// deliberately removes only anchors in the selected band.
export function structuredPlan(operations,canvas){
 ensure(Array.isArray(operations)&&operations.length>0&&operations.length<=16,'1..16 operations required');
 let state,style,anchors=[],styles={},gaps=[],tableColumns;const stages=[],evenly=new Map(),sized=new Set();
 for(const op of operations){
  ensure(!gaps.length||op.type==='ruleGap','rule gaps come after every other operation');
  // CR-046: evenly spacing widens the text in place, so the table's shape is final before it.
  ensure(!evenly.size||['tableEvenly','tableAttribute','tableRule','ruleGap'].includes(op.type),'evenly spacing comes after the table shape and the cell texts');
  const before=state&&structuredClone(state),beforeAnchors=structuredClone(anchors);let lineage={},removed=[],target,band;
  if(op.type==='table'){
   fields(op,['type','rows','columns','lineType','color']);ensure(!state,'one table required');state=createTableGeometry(op.rows,op.columns);tableColumns=[...op.columns];style={lineType:op.lineType,color:op.color};ensure(Number.isInteger(style.lineType)&&style.lineType>=1&&style.lineType<=15&&rgb(style.color),'invalid table style');
  }else{
   ensure(state,'table must be created first');
   if(op.type==='tableBand'){
    fields(op,STRUCTURED_FIELDS.tableBand);const row=op.axis==='row',key=row?'rows':'columns',values=state[key],k=op.index-1;
    ensure(['row','column'].includes(op.axis)&&['insert','delete'].includes(op.mode),'band axis/mode required');
    ensure(Number.isInteger(op.index)&&op.index>=1&&op.index<=values.length-(op.mode==='delete'?1:0),'invalid band index');
    const position=values[k],size=op.mode==='insert'?(op.size??values[Math.min(k+1,values.length-1)]-values[Math.min(k,values.length-2)]):values[k+1]-values[k];
    ensure(op.mode==='insert'||op.size===undefined,'delete does not accept size');
    // Copy insertion before a native band copies exactly its geometry. Other
    // sizes and append use normal insertion plus explicit boundary drawing.
    band={axis:op.axis,mode:op.mode,index:op.index,position,size,append:k===values.length-1};
    const changed=changeTableBand(state,{...op,size});state=changed.state;lineage=changed.lineage;removed=changed.removed;
    anchors=anchors.filter(a=>op.mode!=='delete'||a[row?'y':'x']<position||a[row?'y':'x']>=position+size).map(a=>({...a,[row?'y':'x']:a[row?'y':'x']+(a[row?'y':'x']>=position?(op.mode==='insert'?size:-size):0)}));
   }else if(op.type==='cellMerge'){
    fields(op,STRUCTURED_FIELDS.cellMerge);point(op.from);point(op.to);ensure(op.to.row>=op.from.row&&op.to.column>=op.from.column,'ordered merge rectangle required');
    const changed=mergeTableCells(state,{top:op.from.row-1,bottom:op.to.row,left:op.from.column-1,right:op.to.column});state=changed.state;lineage=changed.lineage;
   }else if(op.type==='cellSplit'){
    fields(op,STRUCTURED_FIELDS.cellSplit);point(op.cell);
    const changed=splitTableCell(state,{...op.cell,rows:op.rows,columns:op.columns});state=changed.state;lineage=changed.lineage;
   }else if(op.type==='tableText'){
    fields(op,['type','cell','text','size']);point(op.cell);target=cellAt(state,op.cell.row,op.cell.column).id;const box=rect(state,state.cells.find(c=>c.id===target));
    ensure(!evenly.has(target),'a cell with evenly spacing takes no later text');
    ensure(typeof op.text==='string'&&op.text.length<=cellCapacity(box.right-box.left,lineCursor(canvas,tableColumns,box.left)===1)&&!/[\s\p{M}\p{C}\uD800-\uDFFF]/u.test(op.text),'non-whitespace BMP text within the cell capacity required');
    if(op.size!==undefined)sized.add(target);else sized.delete(target);
    anchors=anchors.filter(a=>!(a.x>box.left&&a.x<box.right&&a.y>box.top&&a.y<box.bottom));if(op.text)anchors.push({y:box.top+1,x:box.left+2,text:op.text});
   }else if(op.type==='tableEvenly'){
    // CR-046: the cell's text is the anchor its tableText left; the spaced range with the characters before and
    // after it must stay between the cell's rules (Ichitaro stops a wider spacing at the right rule, tmp/cr046-probe-r2).
    // CR-048: within the text area (textArea); after a full-width left line it is one column narrower (tmp/cr048-probe-r3).
    fields(op,STRUCTURED_FIELDS.tableEvenly);point(op.cell);target=cellAt(state,op.cell.row,op.cell.column).id;const box=rect(state,state.cells.find(c=>c.id===target));
    const text=anchors.find(a=>a.y===box.top+1&&a.x===box.left+2)?.text??'';
    ensure(text.length>=2&&!evenly.has(target)&&!sized.has(target),'evenly spacing needs a cell text of 2 or more characters without a size, once per cell');
    ensure(Number.isInteger(op.start)&&Number.isInteger(op.end)&&op.start>=0&&op.end<=text.length&&op.end-op.start>=2,'evenly spacing needs 2 or more characters of the cell text');
    ensure(op.unit===101&&Number.isInteger(op.width)&&op.width>=2&&2*op.start+op.width+2*(text.length-op.end)<=textArea(box.right-box.left,lineCursor(canvas,tableColumns,box.left)===1),'evenly spacing width: whole half-width columns (unit 101) that keep the text between the cell rules');
    evenly.set(target,{text,start:op.start,end:op.end,width:op.width,unit:op.unit});
   }else if(op.type==='tableAttribute'){
    fields(op,['type','cell','attribute','value']);ensure(Object.hasOwn(attrs,op.attribute),'unknown cell attribute');
    if(op.cell){point(op.cell);target=cellAt(state,op.cell.row,op.cell.column).id;}
    const v=op.value;ensure(['color','textColor'].includes(op.attribute)?rgb(v):Number.isInteger(v)&&(op.attribute==='alignment'?[1,2,3,10].includes(v):op.attribute==='fill'?v>=0&&v<=107:[0,1].includes(v)),'invalid cell attribute');
   }else if(op.type==='ruleGap'){
    // CR-027: erase part of a horizontal rule. Every unit segment must be drawn and not
    // erased yet; across an inner rule the cells above and below must span the same
    // columns (they then read as one region).
    fields(op,STRUCTURED_FIELDS.ruleGap);ensure(Number.isInteger(op.row)&&state.rows.includes(op.row)&&Number.isInteger(op.from)&&Number.isInteger(op.to)&&op.from<op.to,'a rule gap needs a horizontal rule row and from < to');
    const present=edges(state);
    for(let x=op.from;x<op.to;x++){
     const key=segmentKey([op.row,x,op.row,x+1]);ensure(present.has(key)&&!gaps.includes(key),'a rule gap must lie on drawn rule segments that are not erased yet');
     const [above,below]=[c=>state.rows[c.bottom]===op.row,c=>state.rows[c.top]===op.row].map(edge=>state.cells.find(c=>edge(c)&&state.columns[c.left]<=x&&x<state.columns[c.right]));
     ensure(!above||!below||above.left===below.left&&above.right===below.right,'a gap on an inner rule needs the cells above and below to span the same columns');
     gaps.push(key);
    }
   }else if(op.type==='tableRule'){
    fields(op,['type','axis','boundary','lineType','color']);ensure(['row','column'].includes(op.axis),'rule axis required');
    const values=state[op.axis==='row'?'rows':'columns'];ensure(Number.isInteger(op.boundary)&&op.boundary>=0&&op.boundary<values.length&&Number.isInteger(op.lineType)&&op.lineType>=1&&op.lineType<=15&&rgb(op.color),'invalid boundary style');
   }else throw new Error('Structured table: unsupported operation '+op.type);
  }
  // A wide table (CR-010) may start at the body's first half-width column and end at
  // its last one; rows keep a guard line above and below.
  ensure(state.rows[0]>1&&state.columns[0]>=1&&state.rows.at(-1)<canvas.rows&&state.columns.at(-1)<=canvas.columns,'table must leave a canvas guard margin');
  ensure(state.cells.length<=40,'at most 40 cells');
  // Splits through existing characters would overwrite text with a rule.
  ensure(anchors.every(a=>state.cells.some(c=>{const b=rect(state,c);return a.y>b.top&&a.y<b.bottom&&a.x>b.left&&a.x+2*a.text.length-2<b.right;})),'new border crosses existing text');
  if(band){
   const shifted={};for(const [key,value] of Object.entries(styles)){
    const e=key.split(',').map(Number),d=band.axis==='row'?0:1,start=e[d],finish=e[d+2];
    if(band.mode==='delete'&&start>=band.position&&start<band.position+band.size&&finish<=band.position+band.size)continue;
    for(const n of [d,d+2])if(e[n]>=(band.mode==='insert'?band.position:band.position+band.size))e[n]+=band.mode==='insert'?band.size:-band.size;
    if(e[0]===e[2])for(let x=e[1];x<e[3];x++)shifted[segmentKey([e[0],x,e[0],x+1])]=value;
    else for(let y=e[0];y<e[2];y++)shifted[segmentKey([y,e[1],y+1,e[1]])]=value;
   }styles=shifted;
  }
  styles=Object.fromEntries([...edges(state)].map(([key,e])=>{
   let value=styles[key]??style;
   if(op.type==='tableRule'){
    const row=op.axis==='row',position=state[row?'rows':'columns'][op.boundary];
    if(row?e[0]===position&&e[2]===position:e[1]===position&&e[3]===position)value={lineType:op.lineType,color:op.color};
   }return [key,{...value}];
  }));
  stages.push({op:structuredClone(op),before,state:structuredClone(state),beforeAnchors,anchors:structuredClone(anchors),style:{...style},styles:structuredClone(styles),lineage,removed,target,band,...(gaps.length?{gaps:[...gaps]}:{}),...(evenly.size?{evenly:structuredClone([...evenly])}:{})});
 }
 return stages;
}

// The whole canvas grid (8 directions x line type, colour and background, and 4
// chamfers at every point), read with runtime loops; the keys are the same as the
// original path's unrolled readback.
// CR-029: on a paged canvas (a table that may continue onto page 2) every canvas line is reached
// as a paragraph (the leading paragraphs come first), and its page and row are read there, since
// Ichitaro may move lines to the next page. Each line's page and row are recorded (rowAt).
export const pagedGoto=(canvas,row)=>{const n=(canvas.leading?.length??0)+row-1;return ['CancelMode()','CancelAllRange()','JumpStart()',...(n>0?[`NextParagraph(${n})`]:[])];};
export function gridLoop(stage,canvas,q){
 const a=canvas.paged?['CancelMode()','CancelAllRange()']:['CancelMode()','CancelAllRange()','KeisenMode(2,1,1)'];
 for(const [n,side] of sides.entries())a.push(`%ks${n}=${q(side)}`);
 for(const [n,f] of ['線種','線色','背景色'].entries())a.push(`%kf${n}=${q(f)}`);
 for(const [n,side] of ['全角上','全角下','半角上','半角下'].entries())a.push(`%kc${n}=${q(side+'面取り')}`);
 // Sprint for/next is documented in T36SPR/html/t26s3837.htm. Keep the
 // bounded observations at runtime rather than emitting thousands of copies.
 if(canvas.paged){const offset=(canvas.leading?.length??0)-1;a.push(`for %ky=1 to ${canvas.rows}`,'CancelMode()','CancelAllRange()','JumpStart()',`%kn=%ky+${offset}`,'if %kn > 0 then','NextParagraph(%kn)','end if','%kpg=GetPage()','%kln=GetRow()',`%result.LinePrint(${q(`keisen.${stage}.rowAt.`)} & %ky & "=" & %kpg & "/" & %kln)`,'KeisenMode(2,1,1)',`for %kx=1 to ${canvas.columns}`);}
 else a.push(`for %ky=1 to ${canvas.rows}`,`for %kx=1 to ${canvas.columns}`);
 {
  a.push(`%kp=${q(`keisen.${stage}.grid.`)} & %ky & "." & %kx & "."`,canvas.paged?'Jump(%kpg,%kln,%kx)':'Jump(1,%ky,%kx)','%k=GetPieceOfKeisen()');
  for(let sn=0;sn<sides.length;sn++)for(let fn=0;fn<3;fn++)a.push(`%result.LinePrint(%kp & %ks${sn} & "." & %kf${fn} & "=" & %k(%ks${sn},%kf${fn}))`);
  for(let sn=0;sn<4;sn++)a.push(`%result.LinePrint(%kp & %kc${sn} & "=" & %k(%kc${sn}))`);
 }
 a.push(...(canvas.paged?['next','CancelMode()','next']:['next','next']));
 return a;
}
// CR-034 ②: the sized cell texts in place after the first n steps (a later text of the cell replaces one).
function sizedTexts(stages,n){const out=new Map();for(const s of stages.slice(0,n))if(s.op.type==='tableText'){if(s.op.size!==undefined)out.set(s.target,{text:s.op.text,size:s.op.size});else out.delete(s.target);}return out;}
// CR-046: the evenly spaced cell texts in place after the first n steps, and the cursor slots read for each:
// its characters, one slot Ichitaro adds after the spaced range (spaced, empty), and two more.
const evenlyTexts=(stages,n)=>new Map(n?stages[n-1].evenly??[]:[]);
const evenlySlots=text=>text.length+3;
export function structuredMacro({canvas,operations,q}){
 const stages=structuredPlan(operations,canvas),apply=[];let current;
 const log=(key,value)=>`%result.LinePrint(${q(key+'=')} & ${value})`;
 const navigate=(s,c)=>{const p=probe(s,c);return canvas.paged?[...pagedGoto(canvas,p.top+1),`RightCell(${p.cellColumn})`]:['CancelMode()','CancelAllRange()',`Jump(1,${p.top+1},1)`,`RightCell(${p.cellColumn})`];};
 // CR-029: on a paged canvas both ends are found by paragraph, then drawn at their page and row.
 // CR-047: rules are drawn and erased with the requested cursor position; the grid is still read with 2,1,1.
 const drawMode=keisenCursorMode(canvas);
 const ends=(e)=>[...pagedGoto(canvas,e[0]),'%kp1=GetPage()','%kr1=GetRow()',...pagedGoto(canvas,e[2]),'%kp2=GetPage()','%kr2=GetRow()','CancelMode()','KeisenMode(2,1,1)',`Jump(%kp1,%kr1,${e[1]})`,'KeisenStart()',`Jump(%kp2,%kr2,${e[3]})`,'KeisenEnd()'];
 const select=(s,c)=>[...navigate(s,c),'RangeMode(7)','RangeStart()','RangeEnd(1,1)'];
 // CR-048: with columnLines each unit segment is drawn (or erased) with the cursor of its line, a horizontal one in
 // the pieces segmentCursors gives (two where a run changes cursor); without them, drawMode as before.
 const columns=stages[0].op.columns,row=canvas.cursor?.row??1;
 const modes=e=>canvas.cursor?.columnLines?segmentCursors(e,canvas,columns).map(column=>`KeisenMode(${column},${row},1)`):[drawMode];
 const draw=(e,mode,style)=>canvas.paged?[...ends(e),`Keisen(${mode},${style.lineType},${q(style.color)})`,'CancelMode()']:modes(e).flatMap(m=>['CancelMode()','CancelAllRange()',m,`Jump(1,${e[0]},${e[1]})`,'KeisenStart()',`Jump(1,${e[2]},${e[3]})`,'KeisenEnd()',`Keisen(${mode},${style.lineType},${q(style.color)})`,'CancelMode()']);
 function snapshot(stage,s=current){
  const a=gridLoop(stage,canvas,q);
  const n=stage==='initial'?0:/^step-\d+$/.test(stage)?Number(stage.slice(5)):stages.length;
  if(s){a.push(log(`keisen.${stage}.cellGetterMode`,q('normal-editing')));for(const c of sortedCells(s)){
   a.push(...navigate(s,c),...(canvas.paged?[log(`keisen.${stage}.cellAt.${c.id}`,'GetPage() & "/" & GetRow()')]:[]),`%saved_${c.id.replace('-','_')}=GetKeisenAttribute()`);for(const f of Object.values(attrs))a.push(log(`keisen.${stage}.table.${c.id}.${f}`,`%saved_${c.id.replace('-','_')}(${q(f)})`));
   a.push(...select(s,c),'%text=GetString(2)','%n=0','foreach %v in %text','%n=%n+1',`%result.LinePrint(${q(`keisen.${stage}.text.${c.id}.line.`)} & %n & "=" & %v)`,'next',log(`keisen.${stage}.text.${c.id}.count`,'%n'));
   const sized=sizedTexts(stages,n).get(c.id);
   if(sized){a.push(...navigate(s,c));for(let k=0;k<sized.text.length;k++)a.push('%ca=GetCharacterAttribute()',log(`keisen.${stage}.size.${c.id}.${k}`,`GetCharacter() & "|" & %ca(${q('文字ｻｲｽﾞ')})`),'CursorRight(1)');}
   // CR-046: each cursor slot of an evenly spaced cell text: the character, IsEvenlySpacing, GetCharacterInformation 均等割付, and its position.
   const spaced=evenlyTexts(stages,n).get(c.id);
   if(spaced){a.push(...navigate(s,c));for(let k=0;k<evenlySlots(spaced.text);k++)a.push('%ci=GetCharacterInformation()','%cp=GetPosition(1)',
     log(`keisen.${stage}.evenly.${c.id}.${k}`,`GetCharacter() & "|" & IsEvenlySpacing() & "|" & %ci(${q('均等割付')}) & "|" & %cp(${q('X方向位置')}) & "|" & %cp(${q('Y方向位置')})`),'CursorRight(1)');}
  }}a.push('CancelMode()','CancelAllRange()');return a;
 }
 apply.push(...snapshot('initial'));
 for(const [i,step] of stages.entries()){
  const {op,before,state,style,band}=step;apply.push(`%phase="keisen-step-${i+1}"`);
  if(op.type==='table')for(const e of edges(state).values())apply.push(...draw(e,1,style));
  else if(band){
   const row=band.axis==='row',name=row?'Line':'Column',y=row?band.position:before.rows[0]+1,x=row?before.columns[0]:band.position;
   const axis=before[row?'rows':'columns'],start=row?'top':'left',end=row?'bottom':'right',k=band.index-1;
   const copy=band.mode==='insert'&&!band.append&&band.size===axis[k+1]-axis[k]&&!before.cells.some(c=>c[start]<k&&c[end]>k);
   apply.push('CancelMode()','CancelAllRange()',`KeisenModify${name}Mode(${band.mode==='insert'?1:2},${row?1:2})`,`Jump(1,${y},${x})`,`KeisenModify${name}Start()`,`Jump(1,${row?y+band.size-1:y},${row?x:x+band.size-1})`,`KeisenModify${name}End()`,`KeisenModify${name}(${copy?2:1}${row?'':',1'})`,'CancelMode()');
   // Native deletion of the first band can leave a one-sided outward stub
   // on the new outer boundary. Clear the guard-side segments explicitly;
   // all eight directions are still verified rather than ignoring that bit.
   for(const col of state.columns){apply.push(...draw([state.rows[0]-1,col,state.rows[0],col],0,style),...draw([state.rows.at(-1),col,state.rows.at(-1)+1,col],0,style));}
   for(const row of state.rows){apply.push(...draw([row,state.columns[0]-1,row,state.columns[0]],0,style),...draw([row,state.columns.at(-1),row,state.columns.at(-1)+1],0,style));}
   for(const [key,e] of edges(state))apply.push(...draw(e,1,step.styles[key]));
  }else if(['cellMerge','cellSplit'].includes(op.type)){
   const old=edges(before),next=edges(state);for(const [key,e] of old)if(!next.has(key))apply.push(...draw(e,0,style));for(const [key,e] of next)if(!old.has(key))apply.push(...draw(e,1,step.styles[key]));
  }else if(op.type==='ruleGap'){
   // 罫線モードの消去 over the span (Keisen(0)); the same records as drawing the rule in pieces.
   apply.push(...(canvas.paged?[...ends([op.row,op.from,op.row,op.to]),'Keisen(0)','CancelMode()']:['CancelMode()','CancelAllRange()',drawMode,`Jump(1,${op.row},${op.from})`,'KeisenStart()',`Jump(1,${op.row},${op.to})`,'KeisenEnd()','Keisen(0)','CancelMode()']));
  }else if(op.type==='tableRule'){
   const row=op.axis==='row',position=state[row?'rows':'columns'][op.boundary];
   for(const [key,e] of edges(state))if(row?e[0]===position&&e[2]===position:e[1]===position&&e[3]===position)apply.push(...draw(e,1,step.styles[key]));
  }else if(op.type==='tableText'){
   const c=state.cells.find(c=>c.id===step.target);apply.push(...select(state,c),'EraseKeisenCell()',...navigate(state,c),...(op.text?[`Insert(${q(op.text)})`]:[]),
    // CR-034 ②: the inserted text is selected backwards and given its size.
    ...(op.size!==undefined?['RangeMode(1)','RangeStart()',`CursorLeft(${op.text.length})`,'RangeEnd(1,1)',`CharacterAttribute(,,,,${op.size})`,'CancelAllRange()']:[]));
  }else if(op.type==='tableEvenly'){
   // CR-046: from the cell's first character, select the range and space it (as the text documents' evenly spacing).
   const c=state.cells.find(c=>c.id===step.target);
   apply.push(...navigate(state,c),...(op.start?[`CursorRight(${op.start})`]:[]),'RangeMode(1)','RangeStart()',`CursorRight(${op.end-op.start})`,'RangeEnd(1,1)',`EvenlySpacing(${op.width},${op.unit},1)`,'CancelAllRange()');
  }else if(op.type==='tableAttribute'){
   for(const c of sortedCells(state).filter(c=>!step.target||c.id===step.target)){
    const args=Object.keys(attrs).map(k=>k===op.attribute?(typeof op.value==='string'?q(op.value):op.value):'');while(args.at(-1)==='')args.pop();apply.push(...select(state,c),`SetKeisenAttribute(${args.join(',')})`);
   }
  }
  current=state;apply.push(...snapshot(`step-${i+1}`));
 }
 return {apply,snapshot,bodyMethod:2};
}

// The page lines a cell's selection (RangeMode(7), GetString(2)) covers. Without gaps:
// its interior lines. A gap on an inner rule joins the cells above and below into one
// region (their interiors and the rule line between them); a gap on an outer rule adds
// that rule line (CR-027 probe: [text, '', text] and ['', text]). Rule lines read empty.
// CR-047: a rule drawn with the 行間 cursor lies below its line, so a cell takes the lines top+1..bottom.
export function textRegion(step,c,cursor){
 const s=step.state,b=rect(s,c),gaps=new Set(step.gaps??[]);
 const gapped=(y,left,right)=>{for(let x=left;x<right;x++)if(gaps.has(segmentKey([y,x,y,x+1])))return true;return false;};
 let top=b.top,bottom=b.bottom,lines=[];
 if(gaps.size){
  const same=v=>{const r=rect(s,v);return r.left===b.left&&r.right===b.right;};
  for(;;){const up=s.cells.find(v=>same(v)&&rect(s,v).bottom===top);if(up&&gapped(top,b.left,b.right))top=rect(s,up).top;else break;}
  for(;;){const down=s.cells.find(v=>same(v)&&rect(s,v).top===bottom);if(down&&gapped(bottom,b.left,b.right))bottom=rect(s,down).bottom;else break;}
  const outerTop=!s.cells.some(v=>rect(s,v).bottom===top&&rect(s,v).left<b.right&&rect(s,v).right>b.left)&&gapped(top,b.left,b.right);
  const outerBottom=!s.cells.some(v=>rect(s,v).top===bottom&&rect(s,v).left<b.right&&rect(s,v).right>b.left)&&gapped(bottom,b.left,b.right);
  for(let y=outerTop?top:top+1;y<=(outerBottom?bottom:bottom-1);y++)lines.push(y);
  return lines;
 }
 const last=cursor?.row===2?bottom:bottom-1;for(let y=top+1;y<=last;y++)lines.push(y);return lines;
}
export function verifyStructuredReadback(meta,{canvas,operations}){
 const plan=structuredPlan(operations,canvas),snapshots={},differences=[],checks=[],pages={};
 const fail=(stage,field,expected,actual)=>differences.push({phase:stage,field,expected,actual});
 const all=[['initial',undefined],...plan.map((s,i)=>[`step-${i+1}`,s]),['before-save',plan.at(-1)],['reopened',plan.at(-1)]];
 for(const [stage,step] of all){
  const state=step?.state,grid={},cells={},textLines={};
  for(let y=1;y<=canvas.rows;y++)for(let x=1;x<=canvas.columns;x++){
   for(const side of sides)for(const f of ['線種','線色','背景色']){const key=`${y}.${x}.${side}.${f}`,v=meta[`keisen.${stage}.grid.${key}`];ensure(f==='線色'?rgb(v):/^\d+$/.test(v??''),'missing grid getter '+key);grid[key]=v;}
   for(const side of ['全角上','全角下','半角上','半角下']){const key=`${y}.${x}.${side}面取り`,v=meta[`keisen.${stage}.grid.${key}`];ensure(/^[01]$/.test(v??''),'missing chamfer');grid[key]=v;}
  }
  const expectedEdges=new Map(),erased=new Set(step?.gaps??[]);for(const [key,e] of edges(state)){
   if(erased.has(key))continue;
   // CR-047: the arms follow the cursor position the rules were drawn with (cursorArms); CR-048: each line's own, and both
   // pieces of a horizontal unit segment where a run changes cursor (segmentArms).
   const style=step.styles[key];for(const [r,c,side] of segmentArms(e,canvas,plan[0].op.columns))expectedEdges.set(`${r}.${c}.${side}`,style);
  }
  for(const [key,v] of Object.entries(grid)){
   if(key.endsWith('線色')){const style=expectedEdges.get(key.slice(0,-3));if(style&&v!==style.color)fail(stage,key,style.color,v);}
   else{const want=key.endsWith('線種')&&expectedEdges.has(key.slice(0,-3))?String(expectedEdges.get(key.slice(0,-3)).lineType):'0';if(v!==want)fail(stage,key,want,v);}
  }
  if(state){ensure(meta[`keisen.${stage}.cellGetterMode`]==='normal-editing','normal-editing marker required');for(const c of sortedCells(state)){
   cells[c.id]={};for(const f of Object.values(attrs)){const v=meta[`keisen.${stage}.table.${c.id}.${f}`];ensure(typeof v==='string'&&(f.endsWith('色')?rgb(v):/^\d+$/.test(v)),'missing cell getter');cells[c.id][f]=v;}
   const prefix=`keisen.${stage}.text.${c.id}.`,count=Number(meta[prefix+'count']),b=rect(state,c);ensure(Number.isInteger(count)&&count>=1&&count<=canvas.rows,'invalid text count');
   const lines=[];for(let n=1;n<=count;n++){ensure(typeof meta[prefix+'line.'+n]==='string','missing text line');lines.push(meta[prefix+'line.'+n]);}textLines[c.id]=lines;
   const wanted=textRegion(step,c,canvas.cursor).map(y=>step.anchors.filter(a=>a.y===y&&a.x>b.left&&a.x<b.right).sort((a,z)=>a.x-z.x).map(a=>a.text).join(''));
   if(JSON.stringify(lines.map(v=>v.replace(/\s/gu,'')))!==JSON.stringify(wanted))fail(stage,`text.${c.id}`,wanted,lines);
  }}
  // CR-034 ②: each character of a sized cell text, with its size.
  const stageIndex=stage==='initial'?0:/^step-\d+$/.test(stage)?Number(stage.slice(5)):plan.length,sizes={};
  if(state)for(const [id,{text,size}] of sizedTexts(plan,stageIndex)){sizes[id]=[];for(let k=0;k<text.length;k++){const v=meta[`keisen.${stage}.size.${id}.${k}`];ensure(typeof v==='string','missing cell text size');const [ch,pt]=v.split('|');sizes[id].push(v);
    if(ch!==text[k]||Number(pt)!==size)fail(stage,`size.${id}.${k}`,`${text[k]}|${size}`,v);}}
  // CR-046: an evenly spaced cell text: its characters in order, the spaced ones (and only they) marked by both getters,
  // and the length from the first spaced character to the first slot after it that is not spaced (recorded, not checked).
  const spacing={};
  if(state)for(const [id,spaced] of evenlyTexts(plan,stageIndex)){
   const slots=[];for(let k=0;k<evenlySlots(spaced.text);k++){const v=meta[`keisen.${stage}.evenly.${id}.${k}`];ensure(typeof v==='string'&&v.split('|').length===5,'missing evenly spacing readback');
    const [character,is,info,x,y]=v.split('|');ensure(/^(TRUE|FALSE)$/.test(is)&&/^(TRUE|FALSE)$/.test(info)&&Number.isFinite(Number(x))&&Number.isFinite(Number(y)),'malformed evenly spacing readback');slots.push({k,character,is,info,x:Number(x),y:Number(y)});}
   const characters=slots.filter(slot=>slot.character!=='').slice(0,spaced.text.length),read=characters.map(slot=>slot.character).join('');
   if(read!==spaced.text)fail(stage,`evenly.${id}.text`,spaced.text,read);
   characters.forEach((slot,i)=>{const want=i>=spaced.start&&i<spaced.end?'TRUE':'FALSE';if(slot.is!==want||slot.info!==want)fail(stage,`evenly.${id}.${i}`,want,`${slot.is}|${slot.info}`);});
   const first=characters[spaced.start],after=first&&slots.find(slot=>slot.k>first.k&&slot.is==='FALSE');
   if(first&&!after)fail(stage,`evenly.${id}.end`,'a slot that is not spaced after the range','none read');
   const extentMm=first&&after?Math.round(Math.max(Math.abs(after.x-first.x),Math.abs(after.y-first.y))*100)/100:null;
   spacing[id]={text:spaced.text,start:spaced.start,end:spaced.end,width:spaced.width,unit:spaced.unit,marked:characters.map(slot=>slot.is==='TRUE'),extentMm};
  }
  snapshots[stage]={grid,cells,textLines,...(Object.keys(sizes).length?{sizes}:{}),...(Object.keys(spacing).length?{evenly:spacing}:{}),...(state?{geometry:state,bodyNonWhitespace:step.anchors.slice().sort((a,b)=>a.y-b.y||a.x-b.x).map(a=>a.text).join('')}:{bodyNonWhitespace:''})};
  // CR-029: pages and rows of the canvas lines and cells (lines may move to page 2 later, when
  // 改行幅 is set), kept beside the snapshot and compared only between before save and reopening.
  if(canvas.paged){const rows={},at={};for(let y=1;y<=canvas.rows;y++){const v=meta[`keisen.${stage}.rowAt.${y}`];ensure(/^\d+\/\d+$/.test(v??''),'missing paged row position');rows[y]=v;}if(state)for(const c of state.cells){const v=meta[`keisen.${stage}.cellAt.${c.id}`];ensure(/^\d+\/\d+$/.test(v??''),'missing paged cell position');at[c.id]=v;}pages[stage]={rows,cells:at};}
 }
 let previous=snapshots.initial;
 for(const [i,step] of plan.entries()){
  const stage=`step-${i+1}`,current=snapshots[stage];
  if(step.op.type!=='table')for(const c of step.state.cells){
   const parents=step.lineage[c.id]??(previous.cells[c.id]?[c.id]:[]);
   for(const parent of parents)for(const [f,value] of Object.entries(previous.cells[parent]??{})){
    const targeted=!step.target||c.id===step.target;const want=step.op.type==='tableAttribute'&&targeted&&attrs[step.op.attribute]===f?String(step.op.value):value;
    if(current.cells[c.id][f]!==want)fail(stage,`cell.${c.id}.${f}`,want,current.cells[c.id][f]);
   }
  }
  checks.push({stage,type:step.op.type,operation:step.op,lineage:step.lineage,removed:step.removed,tableBefore:step.before,tableAfter:step.state,strength:step.op.type==='tableEvenly'?'evenly-spacing-marks-per-character-and-full-grid-and-cell-attributes':'full-grid-and-cell-attributes-and-physical-text-lines',passed:!differences.some(d=>d.phase===stage)});previous=current;
 }
 for(const [a,b] of [[previous,snapshots['before-save']],[snapshots['before-save'],snapshots.reopened]])if(JSON.stringify(a)!==JSON.stringify(b))fail(b===snapshots.reopened?'reopened':'before-save','state','unchanged','changed');
 if(canvas.paged&&JSON.stringify(pages['before-save'])!==JSON.stringify(pages.reopened))fail('reopened','pages','the same pages and rows as before save','changed');
 return {snapshots,differences,proof:{version:4,textVerified:true,cellGetterMode:'normal-editing',...(canvas.paged?{pages:pages.reopened}:{}),passed:!differences.length,reopened:!differences.some(d=>d.phase==='reopened'),checks,coverage:'all bounded grid directions, every irregular cell and physical text line',limitations:['Structural whitespace in cell text ignored for requested comparison; raw lines must match on reopen.','Cell attributes checked at one normal-mode probe per cell; mixed character attributes are not measured.','Outside the grid is not observed; geometry in millimeters is not measured.']}};
}
