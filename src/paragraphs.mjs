// Public sources: T36MAC t26m806d, t26m9nj9, t26m1s9x, t26m5kdk,
// t26m0i91/t26m4m78. Getter keys below reflect genuine-app readback.
export const PARAGRAPH_TARGET_FIELDS=['id','index','expected'];
export const PARAGRAPH_OPERATION_FIELDS=['target','attribute','mode','value','unit','amount','basis','kinds'];
export const PARAGRAPH_KEYS=['文字揃え','ｼﾞｬｽﾃｨﾌｨｹｰｼｮﾝ','ｲﾝﾃﾞﾝﾄ行頭','ｲﾝﾃﾞﾝﾄ行末','ｲﾝﾃﾞﾝﾄ先頭行行頭ｼﾌﾄ','ｲﾝﾃﾞﾝﾄ先頭行行末ｼﾌﾄ','ｲﾝﾃﾞﾝﾄ単位','改行幅種類','改行幅','改行幅単位','段落上段落間','段落下段落間','段落間単位','ﾍﾞｰｽ位置','目次ﾚﾍﾞﾙ','行結合','注釈行','一行文字数','段落文字ｻｲｽﾞ','ﾀﾌﾞ位置','ﾀﾌﾞ単位','次段落先頭行結合','ﾀﾌﾞ種類'];
export const PARAGRAPH_ATTRIBUTES={alignment:{slot:0,clear:0,group:[0]},indentStart:{slot:2,clear:2,group:[2,3,4,5,6],unit:6},indentEnd:{slot:3,clear:2,group:[2,3,4,5,6],unit:6},firstStart:{slot:4,clear:2,group:[2,3,4,5,6],unit:6},firstEnd:{slot:5,clear:2,group:[2,3,4,5,6],unit:6},spaceBefore:{slot:10,clear:4,group:[10,11,12],unit:12},spaceAfter:{slot:11,clear:4,group:[10,11,12],unit:12}};
PARAGRAPH_ATTRIBUTES.tabs={slot:19,clear:11,group:[19,20],unit:20};
// Grouped final states: every component of the group is written in one call.
// Omitted components are written as zero, matching the single-component ops.
PARAGRAPH_ATTRIBUTES.indent={slots:{start:2,end:3,firstStart:4,firstEnd:5},clear:2,group:[2,3,4,5,6],unit:6};
// CR-049: the largest start, end and firstStart of a grouped indent, by unit code. Ichitaro 2026 takes and keeps 0..255 columns
// (256 is refused: 引数の値が不適切です) whatever the line holds; the compiler checks the room on the line (tmp/cr049-probe-r1..r4).
export const INDENT_MAX={1:10,101:100};
PARAGRAPH_ATTRIBUTES.paragraphSpacing={slots:{before:10,after:11},clear:4,group:[10,11,12],unit:12};
// CR-022: base position (slot 13: 1 行下, 2 行中, 3 行上) and line spacing (改行幅,
// slots 7..9). value is the 改行幅種類 code: 1 3/4, 2 2/3, 3 1/2, 4 1/3, 5 1/4, 6 0,
// 7 ルビ, or 100 for a free amount in unit 1 (mm) or 100 (percent of the document's line
// pitch). A fixed type reads back with empty amount and unit. basis 2 (行合計, mm only)
// is set with LineSpacing(8,<amount>,2): Ichitaro turns the paragraph's total into a
// per-line amount at that moment (2 lines, 8mm → 4.3mm at 10.5pt), so the stored amount
// is recorded, not asserted. Observed on Ichitaro 2026 (tmp/cr022-probe).
PARAGRAPH_ATTRIBUTES.basePosition={slot:13,clear:5,group:[13]};
PARAGRAPH_ATTRIBUTES.lineSpacing={slot:7,clear:3,group:[7,8,9],lineSpacing:true};
// CR-033: 段落文字サイズ (slot 18, ParagraphAttribute's 19th argument, 3.0..500.0pt in the
// help; 2 is refused). Ichitaro draws the paragraph's glyphs at this size but keeps their
// advance at the document's pitch, GetCharacterAttribute still reports the document size
// and the line height follows it (tmp/cr027-probe probe 10). Set only (no clear here).
PARAGRAPH_ATTRIBUTES.characterSize={slot:18,group:[18]};
export const PARAGRAPH_CHARACTER_SIZE={min:3,max:72};
export const LINE_SPACING_TYPES=[1,2,3,4,5,6,7,100];
// The largest free amounts accepted on Ichitaro 2026: 100mm (176.4mm refused) and 200% (300% refused).
export const LINE_SPACING_MAX={mm:100,percent:200};
// Attributes with exact getters may be combined in one trial (tab positions
// included); getter-less decoration stays a single-attribute trial.
const COMBINABLE=new Set(['alignment','indentStart','indentEnd','firstStart','firstEnd','spaceBefore','spaceAfter','indent','paragraphSpacing','tabs','basePosition','lineSpacing','characterSize']);
// ParagraphDecoration has no documented getter. Never infer it from these slots.
PARAGRAPH_ATTRIBUTES.decorationLine={group:[],reviewRequired:true};
PARAGRAPH_ATTRIBUTES.decorationColor={group:[],reviewRequired:true};
PARAGRAPH_ATTRIBUTES.decorationFill={group:[],reviewRequired:true};
export const isParagraphDecoration=attribute=>Object.hasOwn(PARAGRAPH_ATTRIBUTES,attribute)&&PARAGRAPH_ATTRIBUTES[attribute].reviewRequired===true;
export function paragraphDecorationCommand(op,q){
 const clear=op.mode==='clear';
 const line=!clear&&op.attribute==='decorationLine'?op.value:1;
 const color=!clear&&op.attribute==='decorationColor'?op.value:'R0G0B0';
 const fill=!clear&&op.attribute==='decorationFill'?op.value:0;
 return `ParagraphDecoration(${clear?0:1},1,1,1,1,${line},${q(color)},2,0,${q('R170G170B170')},2,${fill},${q('R0G0B0')},0,0,0,0)`;
}
const check=(v,m)=>{if(!v)throw new Error('Paragraph recipe: '+m);};
function record(v,keys){check(v&&[Object.prototype,null].includes(Object.getPrototypeOf(v))&&!Array.isArray(v),'plain object required');for(const k of Reflect.ownKeys(v))check(typeof k==='string'&&keys.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),'unknown or non-data field');}
export function paragraphText(text){check(typeof text==='string','text required');const lines=text.replace(/\r\n|\r/g,'\n').split('\n');check(lines.length>=3&&lines.length<=8&&lines.every(s=>s.length>=1&&s.length<=400&&!/[\x00-\x08\x0a-\x1f\x7f\uD800-\uDFFF\p{M}]/u.test(s)),'3..8 nonempty paragraphs, each 1..400 BMP characters without controls except tabs or combining marks');return lines;}
export function validateParagraphTargets(targets,text){const lines=paragraphText(text),ids=new Set(),positions=new Set();check(Array.isArray(targets)&&targets.length>0&&targets.length<=8,'paragraph targets required');return targets.map(t=>{record(t,PARAGRAPH_TARGET_FIELDS);check(typeof t.id==='string'&&/^[a-z][a-z0-9-]{0,39}$/.test(t.id)&&!ids.has(t.id),'unique target ID required');check(Number.isInteger(t.index)&&t.index>=1&&t.index<=lines.length&&!positions.has(t.index),'unique one-based paragraph index required');check(t.expected===lines[t.index-1],'expected paragraph text mismatch');ids.add(t.id);positions.add(t.index);return {...t};});}
export function validateParagraphOperations(ops,targets){check(Array.isArray(ops)&&ops.length<=8,'at most 8 paragraph operations');const active=new Set();let attribute;return ops.map(op=>{record(op,PARAGRAPH_OPERATION_FIELDS);check(targets?.some(t=>t.id===op.target),'unknown paragraph target');check(op.attribute==='tabs'||op.kinds===undefined,'kinds is for tabs');check(op.attribute==='lineSpacing'||op.amount===undefined&&op.basis===undefined,'amount and basis are for lineSpacing only');check(Object.hasOwn(PARAGRAPH_ATTRIBUTES,op.attribute),'unsupported paragraph attribute');check(!attribute||attribute===op.attribute||COMBINABLE.has(attribute)&&COMBINABLE.has(op.attribute),'single-attribute trials only (alignment, indent, paragraph spacing, tabs, base position and line spacing may be combined)');attribute=op.attribute;check(['set','clear'].includes(op.mode),'set or clear required');if(op.mode==='clear'){check(active.has(op.target),'clear requires prior set');check(op.value===undefined&&op.unit===undefined&&op.amount===undefined&&op.basis===undefined,'clear takes no value or unit');active.delete(op.target);}else{const d=PARAGRAPH_ATTRIBUTES[op.attribute];
if(d.lineSpacing){check(LINE_SPACING_TYPES.includes(op.value),'line spacing type 1..7 or 100 (free)');
 if(op.value===100){check([1,100].includes(op.unit)&&Number.isFinite(op.amount)&&op.amount>=0&&op.amount<=LINE_SPACING_MAX[op.unit===1?'mm':'percent'],`free line spacing needs unit 1 (mm, 0..${LINE_SPACING_MAX.mm}) or 100 (percent, 0..${LINE_SPACING_MAX.percent}) and an amount`);check(op.basis===undefined||op.basis===2&&op.unit===1,'basis 2 (total) is mm only; omit basis for per line');}
 else check(op.unit===undefined&&op.amount===undefined&&op.basis===undefined,'a fixed line spacing type takes no amount, unit or basis');
 active.add(op.target);return {...op};}if(op.attribute==='tabs'){check(Array.isArray(op.value)&&op.value.length>=1&&op.value.length<=8&&[1,101].includes(op.unit)&&op.value.every((v,i)=>Number.isFinite(v)&&v>0&&v<=(op.unit===1?60:20)&&(!i||v>op.value[i-1])),'ordered tab positions and mm/column unit required');
 // CR-030: tab kinds 1 left, 2 center, 3 right, 4 decimal (5 is refused), one per position.
 check(op.kinds===undefined||Array.isArray(op.kinds)&&op.kinds.length===op.value.length&&op.kinds.every(k=>[1,2,3,4].includes(k)),'tab kinds: one of 1..4 per position');active.add(op.target);return {...op,value:[...op.value],...(op.kinds?{kinds:[...op.kinds]}:{})};}if(op.attribute==='decorationColor'){const match=typeof op.value==='string'&&/^R(0|[1-9]\d{0,2})G(0|[1-9]\d{0,2})B(0|[1-9]\d{0,2})$/.exec(op.value);check(match&&match.slice(1).every(v=>Number(v)<=255)&&op.unit===undefined,'canonical RGB components 0..255; no unit');active.add(op.target);return {...op};}if(d.slots){const keys=Object.keys(d.slots),unitOk=[1,d.unit===6?101:100].includes(op.unit);check(op.value&&Object.getPrototypeOf(op.value)===Object.prototype&&Object.keys(op.value).length>=1&&Object.keys(op.value).every(k=>keys.includes(k)),'grouped value requires known components');check(unitOk,'invalid unit');for(const [k,v] of Object.entries(op.value))check(Number.isFinite(v)&&(k==='firstEnd'?v>=-10&&v<=0:v>=0&&v<=(op.unit===100?100:op.attribute==='indent'?INDENT_MAX[op.unit]:10)),'grouped bounds: firstEnd -10..0, other components nonnegative (indent: at most 100 columns or 10 mm; spacing: at most 10 mm or 100 percent)');active.add(op.target);return {...op,value:{...op.value}};}
if(op.attribute==='characterSize'){check(op.mode==='set'&&Number.isFinite(op.value)&&op.value>=PARAGRAPH_CHARACTER_SIZE.min&&op.value<=PARAGRAPH_CHARACTER_SIZE.max&&Math.round(op.value*10)===op.value*10&&op.unit===undefined,`paragraph character size is set-only, ${PARAGRAPH_CHARACTER_SIZE.min}..${PARAGRAPH_CHARACTER_SIZE.max}pt in steps of 0.1, no unit`);active.add(op.target);return {...op};}check(Number.isFinite(op.value),'numeric value required');if(op.attribute==='decorationFill')check(Number.isInteger(op.value)&&op.value>=0&&op.value<=107&&op.unit===undefined,'fill density 0..100 or pattern 101..107; no unit');else if(op.attribute==='decorationLine')check(Number.isInteger(op.value)&&op.value>=1&&op.value<=15&&op.unit===undefined,'decoration line type 1..15; no unit');else if(op.attribute==='alignment')check([1,2,3,10].includes(op.value)&&op.unit===undefined,'invalid alignment');else if(op.attribute==='basePosition')check([1,2,3].includes(op.value)&&op.unit===undefined,'base position 1 (bottom), 2 (middle) or 3 (top); no unit');else{check([1,...(d.unit===6?[101]:[100])].includes(op.unit),'invalid unit');check(op.attribute==='firstEnd'?op.value>=-10&&op.value<=0:op.value>=0&&op.value<=(op.unit===100?100:10),'single-attribute bounds: firstEnd -10..0, other components nonnegative; outside-page shifts are not supported');}active.add(op.target);}return {...op};});}
export function paragraphMacro({text,targets,operations,q}){
 const lines=paragraphText(text);targets=validateParagraphTargets(targets,text);operations=validateParagraphOperations(operations,targets);
 const at=n=>['CancelMode()','CancelAllRange()','JumpStart()',...(n>1?[`NextParagraph(${n-1})`]:[])];
 const select=n=>[...at(n),'RangeMode(3)','RangeStart()','RangeEnd(1,1)'];
 // CR-022: with a line spacing operation every paragraph also records GetLineSpacing (mm).
 const pitch=operations.some(op=>op.attribute==='lineSpacing');
 function snapshot(stage){const out=[];for(let n=1;n<=lines.length;n++){
  const prefix=`paragraph.${stage}.${n}.`;out.push(...at(n),'%pa=GetParagraphAttribute()');
  for(const [i,key] of PARAGRAPH_KEYS.entries()){
   out.push(`%paValue=%pa(${q(key)})`,'if IsArray(%paValue) then','%paString="["','%paN=0','foreach %paItem in %paValue','if %paN > 0 then','%paString=%paString & ","','end if','%paString=%paString & %paItem','%paN=%paN+1','next','%paString=%paString & "]"','else','%paString="" & %paValue','end if',`%result.LinePrint(${q(prefix+'field.'+i+'=')} & %paString)`);
  }
  if(pitch)out.push(`%result.LinePrint(${q(prefix+'lineSpacingMm=')} & GetLineSpacing())`);
  out.push(...at(n));
  // CR-033: a paragraph longer than 24 characters is read with a runtime loop (the same keys).
  if(lines[n-1].length>24)out.push(`for %pk=0 to ${lines[n-1].length-1}`,`%result.LinePrint(${q(prefix+'char.')} & %pk & "=" & GetCharacter())`,`%result.LinePrint(${q(prefix+'charType.')} & %pk & "=" & GetCharacterType())`,'CursorRight(1)','next');
  else for(let k=0;k<lines[n-1].length;k++){
   out.push(`%result.LinePrint(${q(prefix+'char.'+k+'=')} & GetCharacter())`,`%result.LinePrint(${q(prefix+'charType.'+k+'=')} & GetCharacterType())`,'CursorRight(1)');
  }
  out.push(...select(n),'%pt=GetString(1)','%pn=0','foreach %pv in %pt','%pn=%pn+1',`%result.LinePrint(${q(prefix+'text.')} & %pn & "=" & %pv)`,'next',`%result.LinePrint(${q(prefix+'textCount=')} & %pn)`);
 }out.push('CancelMode()','CancelAllRange()');return out;}
 const apply=snapshot('initial');
 for(const [i,op] of operations.entries()){
  const d=PARAGRAPH_ATTRIBUTES[op.attribute],n=targets.find(t=>t.id===op.target).index;apply.push(`%phase="paragraph-step-${i+1}"`,...select(n));
  if(d.reviewRequired)apply.push(paragraphDecorationCommand(op,q));
  else if(op.mode==='clear'){const args=Array(13).fill('false');args[d.clear]='true';apply.push(`CancelParagraphAttribute(${args.join(',')})`);}
  // Line spacing writes only the slots of its kind: a fixed type has no amount or unit.
  else if(d.lineSpacing)apply.push(op.basis===2?`LineSpacing(8,${op.amount},2)`:op.value===100?`ParagraphAttribute(,,,,,,,100,${op.amount},${op.unit})`:`ParagraphAttribute(,,,,,,,${op.value})`);
  else{const args=Array(Math.max(...d.group)+1).fill('');for(const k of d.group)args[k]=0;if(d.slots){for(const [k,slot] of Object.entries(d.slots))args[slot]=op.value[k]??0;}else args[d.slot]=op.attribute==='tabs'?'{'+op.value.join(',')+'}':op.value;if(d.unit!==undefined)args[d.unit]=op.unit;if(op.attribute==='tabs'){args[21]='';args[22]='{'+(op.kinds??op.value.map(()=>1)).join(',')+'}';}apply.push(`ParagraphAttribute(${args.join(',')})`);}
  apply.push(...snapshot(`step-${i+1}`));
 }return {apply,snapshot};
}
// ignoreSpaces: only with frames, whose bodies contain no whitespace or tabs; the
// per-character identity check below stays exact.
export function verifyParagraphReadback(meta,{text,targets,operations,ignoreSpaces=false}){
 const lines=paragraphText(text);targets=validateParagraphTargets(targets,text);operations=validateParagraphOperations(operations,targets);
 const snapshots={},differences=[],checks=[];const fail=(phase,field,expected,actual)=>differences.push({phase,field,expected,actual});
 for(const phase of ['initial',...operations.map((_,i)=>`step-${i+1}`),'before-save','reopened']){
  const paragraphs=[];for(let n=1;n<=lines.length;n++){
   const prefix=`paragraph.${phase}.${n}.`,values=PARAGRAPH_KEYS.map((_,k)=>{const v=meta[prefix+'field.'+k];check(typeof v==='string','missing paragraph field '+prefix+k);if([19,22].includes(k)&&v.startsWith('[')){let a;try{a=JSON.parse(v);}catch{}check(Array.isArray(a)&&a.length<=32&&a.every(Number.isFinite),'invalid paragraph array');return a;}check(v===''||/^-?\d+(\.\d+)?$/.test(v),'invalid paragraph field '+prefix+k);return v===''?null:Number(v);});
   const count=Number(meta[prefix+'textCount']);check(Number.isInteger(count)&&count>=1&&count<=Math.max(64,lines[n-1].length),'missing/invalid paragraph line count'); // CR-049: wide indents leave few characters a line, at least one
   const read=[];for(let j=1;j<=count;j++){const v=meta[prefix+'text.'+j];check(typeof v==='string','missing paragraph text line');read.push(v);}
   const characters=[];for(let k=0;k<lines[n-1].length;k++){
    const character=meta[prefix+'char.'+k],kind=meta[prefix+'charType.'+k];check(typeof character==='string'&&/^\d+$/.test(kind??''),'missing character identity getter');
    const expected=lines[n-1][k];
    if(expected==='\t'){if(kind!=='9')fail(phase,`paragraph.${n}.charType.${k}`,9,kind);}
    else if(character!==expected||kind==='9')fail(phase,`paragraph.${n}.char.${k}`,expected,{character,kind});
    characters.push({character,kind:Number(kind)});
   }
   if((ignoreSpaces?read.join('').replaceAll(' ',''):read.join(''))!==lines[n-1].replaceAll('\t',' '))fail(phase,`paragraph.${n}.text`,lines[n-1].replaceAll('\t',' '),read);
   // GetLineSpacing (mm) is read only in samples with a line spacing operation.
   let lineSpacingMm;if(operations.some(op=>op.attribute==='lineSpacing')){const v=meta[prefix+'lineSpacingMm'];check(typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v),'missing/invalid GetLineSpacing '+prefix);lineSpacingMm=Number(v);}
   paragraphs.push({index:n,values,textLines:read,characters,...(lineSpacingMm===undefined?{}:{lineSpacingMm})});
  }snapshots[phase]=paragraphs;
 }
 let expected=snapshots.initial.map(p=>p.values.slice());
 // These recipes start from a fresh unformatted document. Hidden inherited
 // paragraph settings must not be silently treated as a controlled baseline.
 for(const p of snapshots.initial)if(p.values.some(v=>v!==null))fail('initial',`paragraph.${p.index}.attributes`,'all unset',p.values);
 for(const [i,op] of operations.entries()){
  const phase=`step-${i+1}`,d=PARAGRAPH_ATTRIBUTES[op.attribute],index=targets.find(t=>t.id===op.target).index;
  for(const k of d.group)expected[index-1][k]=op.mode==='clear'?null:0;
  let derived;
  if(op.mode==='set'&&d.lineSpacing){
   const free=op.value===100;expected[index-1][7]=op.value;expected[index-1][8]=free?op.amount:null;expected[index-1][9]=free?op.unit:null;
   // 行合計: Ichitaro stores the per-line amount it derived from the total; record it, require a number.
   if(op.basis===2){const actual=snapshots[phase][index-1].values[8];if(!Number.isFinite(actual)||actual<0)fail(phase,`paragraph.${index}.改行幅`,'a per-line amount derived from the total',actual);else{expected[index-1][8]=actual;derived={field:'改行幅',requestedTotalMm:op.amount,storedPerLineMm:actual};}}
  }
  else if(op.mode==='set'&&d.slots){for(const [k,slot] of Object.entries(d.slots))expected[index-1][slot]=op.value[k]??0;expected[index-1][d.unit]=op.unit;}
  else if(op.mode==='set'&&!d.reviewRequired){expected[index-1][d.slot]=op.value;if(d.unit!==undefined)expected[index-1][d.unit]=op.unit;}
  for(const p of snapshots[phase])for(let k=0;k<PARAGRAPH_KEYS.length;k++)if(JSON.stringify(p.values[k])!==JSON.stringify(expected[p.index-1][k]))fail(phase,`paragraph.${p.index}.${PARAGRAPH_KEYS[k]}`,expected[p.index-1][k],p.values[k]);
  checks.push({stage:phase,operation:op,index,strength:d.reviewRequired?'text-and-unrelated-attributes-only':derived?'exact-type-and-unit-derived-amount-recorded':'exact-numeric-and-unset-all-paragraphs',groupFields:d.group.map(k=>PARAGRAPH_KEYS[k]),
   ...(derived?{derived}:{}),...(d.lineSpacing?{lineSpacingMm:snapshots[phase][index-1].lineSpacingMm}:{}),passed:!differences.some(d=>d.phase===phase)});
 }
 const last=snapshots[operations.length?`step-${operations.length}`:'initial'];
 // The last paragraph step is read before later elements (columns, frames) are
 // applied, and those may rewrap the paragraphs: GetString(1) returns physical
 // lines (CR-007: three columns split each paragraph into two lines). So the
 // attribute values and the characters are compared exactly, the text as the
 // joined lines; with frames the extra frame space is ignored as well.
 const joined=p=>ignoreSpaces?p.textLines.join('').replaceAll(' ',''):p.textLines.join('');
 for(const phase of ['before-save','reopened'])for(const p of snapshots[phase]){
  const before=last[p.index-1];
  if(JSON.stringify(p.values)!==JSON.stringify(before.values))fail(phase,`paragraph.${p.index}.attributes`,before.values,p.values);
  if(JSON.stringify(p.characters)!==JSON.stringify(before.characters))fail(phase,`paragraph.${p.index}.characters`,before.characters,p.characters);
  if(p.lineSpacingMm!==before.lineSpacingMm)fail(phase,`paragraph.${p.index}.lineSpacingMm`,before.lineSpacingMm,p.lineSpacingMm);
  if(joined(p)!==joined(before))fail(phase,`paragraph.${p.index}.text`,joined(before),joined(p));
 }
 const reviewRequired=operations.some(op=>PARAGRAPH_ATTRIBUTES[op.attribute].reviewRequired);
 return {snapshots,differences,proof:{version:2,reviewRequired,...(reviewRequired?{decorationVerified:false}:{}),characterIdentityVerified:true,passed:!differences.length&&!reviewRequired,reopened:!differences.some(d=>d.phase==='reopened'),checks,coverage:'every character and tab type, all paragraph texts and 23 attribute getter slots; unset distinguished from zero',limitations:[...(reviewRequired?['Paragraph decoration has no getter: line type, color, fill, presence, removal and outside-target appearance require visual review; the sample remains saved, not verified','clear requests no border and zero fill with ParagraphDecoration(0); this does not prove removal of the internal decoration record; CancelParagraphDecoration is not used because it enters interactive selection']:[]),...(operations.some(op=>op.attribute==='lineSpacing')?['Line spacing (CR-022): the 改行幅 type, amount and unit are checked in GetParagraphAttribute and GetLineSpacing (the line pitch in mm) is recorded for every paragraph; a total (basis 2, LineSpacing(8,<mm>,2)) is stored by Ichitaro as a per-line amount that depends on the paragraph\'s line count, so that amount is recorded, not asserted; line positions are not measured']:[]),'single-attribute trials; other components of the same indent/spacing group explicitly fixed to zero','clear removes the complete indent, spacing or tab group','tab positions and unit are checked; tab alignment type is not exposed or verified','GetString renders tabs as one space; GetCharacterType=9 independently required at every requested tab','numeric getter units checked; rendered geometry and character formatting not measured','after the last operation, physical line breaks are layout and are not compared: later columns or frames may rewrap a paragraph (attribute values, characters and the joined text are compared)']}};
}
// CR-022: groups the physical lines of a GetString(1) readback, in order, into the
// requested paragraphs. Returns the number of lines of each paragraph, or null when the
// lines do not join into exactly those paragraphs (a missing break, a moved break, an
// extra or missing character, or a line left over).
export function wrappedParagraphLines(body,expected){
  const lines=body.split('\n'),counts=[];let k=0;
  for(const paragraph of expected.split('\n')){
    let joined='',n=0;
    while(k<lines.length&&joined.length<paragraph.length){joined+=lines[k++];n++;}
    if(!n||joined!==paragraph)return null;
    counts.push(n);
  }
  return k===lines.length?counts:null;
}
