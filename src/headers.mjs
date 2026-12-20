import { validateHeaderPages, headerPageSnapshot, verifyHeaderPages } from './header-pages.mjs';
import { wrappedParagraphLines } from './paragraphs.mjs';
// Public APIs: HeaderFooterEach t26m85k8, GetHeaderFooterEach t26m6pt4,
// JumpHeaderFooter t26m49f6, GetCursorArea t26m5rxd, GetPosition t26m9j1q.
export const HEADER_FIELDS=['headerSteps','headerPosition','headerPages','headerSecond'];
const EACH=['付ける','ﾏｰｼﾞﾝ','ﾏｰｼﾞﾝ設定単位','文字列1','文字列2','文字列3'];
const GLOBAL=['振り分け','奇数偶数で別','和文ﾌｫﾝﾄ名','和文ｽﾀｲﾙ名','欧文ﾌｫﾝﾄ名','欧文ｽﾀｲﾙ名','数字ﾌｫﾝﾄ','文字ｻｲｽﾞ設定','文字ｻｲｽﾞ','文字ｻｲｽﾞ単位','拡大率設定','縦拡大率','横拡大率'];
export function validateHeaderSteps(steps,text){
 const short=s=>typeof s==='string'&&s.length<=24&&!/[\s\x00-\x1f\x7f\uD800-\uDFFF\p{M}]/u.test(s);
 const paragraphs=text.replace(/\r\n|\r/g,'\n').split('\n');
 if(paragraphs.length!==3||paragraphs.some(s=>!s||!short(s)))throw Error('Header trial requires three short nonempty BMP paragraphs without whitespace');
 if(!Array.isArray(steps)||steps.length>8||Array.from(steps).some(s=>!short(s)))throw Error('Header steps require at most eight short BMP strings; empty string clears');
 return [...steps];
}
export function validateHeaderPosition(position=1){if(![1,2].includes(position))throw Error('Header position must be 1 (upper) or 2 (lower)');return position;}
// CR-053: the other of the two positions (a header and a footer together), set once after the steps with one string.
export function validateHeaderSecond(second,position=1){
 const short=s=>typeof s==='string'&&s.length>=1&&s.length<=24&&!/[\s\x00-\x1f\x7f\uD800-\uDFFF\p{M}]/u.test(s);
 if(!second||typeof second!=='object'||Array.isArray(second)||Object.keys(second).some(key=>!['position','text'].includes(key)))throw Error('Header second requires position and text only');
 if(validateHeaderPosition(second.position)===position)throw Error('Header second must be the other position');
 if(!short(second.text))throw Error('Header second text requires 1..24 BMP characters without whitespace');
 return {position:second.position,text:second.text};
}
export function headerMacro({text,steps,q,position=1,pages=1,second}){
 pages=validateHeaderPages(pages);position=validateHeaderPosition(position);steps=validateHeaderSteps(steps,text);if(second!==undefined)second=validateHeaderSecond(second,position);
 const emit=(key,value)=>'%result.LinePrint('+q(key+'=')+' & '+value+')';
 const set=(s,at=position)=>['CancelAllRange()','JumpStart()',`HeaderFooterEach(${at},${s?1:0},20,1,${q(s)},"","")`,'SetHeaderFooter()'];
 // The string of one position at its first page: area, page, coordinates and text (key prefix base).
 const at=(base,p)=>['ViewImageMarginArea(1)','ViewPrintImageMarginArea(1)','JumpHeaderFooter('+p+',1)',emit(base+'area','GetCursorArea()'),'%hp=GetPosition(1)',emit(base+'page','%hp('+q('ページ番号')+')'),emit(base+'x','%hp('+q('X方向位置')+')'),emit(base+'y','%hp('+q('Y方向位置')+')'),'SelectAll(1)','%hs=GetString(1)','%hn=0','foreach %hv in %hs','%hn=%hn+1','%result.LinePrint('+q(base+'text.')+' & %hn & "=" & %hv)','next',emit(base+'lines','%hn'),'CancelAllRange()','JumpHeaderFooter(5,1)'];
 // secondSet: the second position has been set by this stage (CR-053; before-save and reopened by default).
 function snapshot(stage,value=steps.at(-1)??'',secondSet=true){
  const out=['CancelAllRange()'];const base='header.'+stage+'.';
  for(let p=1;p<=4;p++){out.push('%hh=GetHeaderFooterEach('+p+')');for(const key of EACH)out.push(emit(base+p+'.'+key,'%hh('+q(key)+')'));}
  out.push('%hh=GetHeaderFooterArrangement()');for(const key of GLOBAL)out.push(emit(base+'global.'+key,'%hh('+q(key)+')'));
  if(value){out.push('ViewImageMarginArea(1)','ViewPrintImageMarginArea(1)','JumpHeaderFooter('+position+',1)',emit(base+'area','GetCursorArea()'),'%hp=GetPosition(1)',emit(base+'page','%hp('+q('ページ番号')+')'),emit(base+'x','%hp('+q('X方向位置')+')'),emit(base+'y','%hp('+q('Y方向位置')+')'),'SelectAll(1)','%hs=GetString(1)','%hn=0','foreach %hv in %hs','%hn=%hn+1','%result.LinePrint('+q(base+'text.')+' & %hn & "=" & %hv)','next',emit(base+'lines','%hn'),'CancelAllRange()','JumpHeaderFooter(5,1)');}
  if(second&&secondSet)out.push(...at(base+'second.',second.position));
  out.push('JumpStart()',emit(base+'bodyArea','GetCursorArea()'),'SelectAll(1)','%hs=GetString(1)','%hn=0','foreach %hv in %hs','%hn=%hn+1','%result.LinePrint('+q(base+'body.')+' & %hn & "=" & %hv)','next',emit(base+'bodyLines','%hn'),'CancelAllRange()','JumpStart()');if(pages===3)out.push(...headerPageSnapshot({text,value,position,stage,q}));if(pages===3&&second&&secondSet)out.push(...headerPageSnapshot({text,value:second.text,position:second.position,stage,q,key:'second.pages',headerOnly:true}));return out;
 }
 const apply=['HeaderFooterArrangement(0,0)','SetHeaderFooter()',...set(''),...snapshot('initial','',false)];
 for(const [i,value] of steps.entries())apply.push(...set(value),...snapshot('step-'+i,value,false));
 if(second)apply.push(...set(second.text,second.position),...snapshot('second',steps.at(-1)??'',true));
 return {apply,snapshot};
}
// body: the expected body text when another element (footnote numbers) changes it.
// ignoreEmptyLines / ignoreSpaces: GetString artefacts of columns (empty section
// lines) and frames (an extra space). Only passed when that element's own proof
// reads every body character with GetCharacter.
// wrappedParagraphs (CR-022): with paragraph formats, whose proof checks every character,
// body lines that wrap may group into the requested paragraphs (wrappedParagraphLines).
export function verifyHeader(meta,{text,steps,position=1,pages=1,second,body=text,ignoreEmptyLines=false,ignoreSpaces=false,wrappedParagraphs=false}){
 const normalize=value=>{let v=value;if(ignoreSpaces)v=v.replaceAll(' ','');if(ignoreEmptyLines)v=v.split('\n').filter(Boolean).join('\n');return v;};
 pages=validateHeaderPages(pages);position=validateHeaderPosition(position);steps=validateHeaderSteps(steps,text);if(second!==undefined)second=validateHeaderSecond(second,position);const differences=[],snapshots={};
 const read=key=>{if(typeof meta[key]!=='string')throw Error('Missing header readback: '+key);return meta[key];};
 const eq=(phase,field,actual,expected)=>{if(actual!==expected)differences.push({phase,field,actual,expected});};
 const lines=(base,name,count)=>{const n=read(base+count);if(!/^\d+$/.test(n)||+n<1||+n>100)throw Error('Invalid header line count');return Array.from({length:+n},(_,i)=>read(base+name+(i+1))).join('\n');};
 const stages=[['initial',''],...steps.map((s,i)=>['step-'+i,s]),...(second?[['second',steps.at(-1)??'']]:[]),['before-save',steps.at(-1)??''],['reopened',steps.at(-1)??'']];
 for(const [stage,value] of stages){const secondSet=second&&!['initial',...steps.map((s,i)=>'step-'+i)].includes(stage);const base='header.'+stage+'.',state={positions:{},global:{}};
  for(let p=1;p<=4;p++){state.positions[p]={};for(const key of EACH)state.positions[p][key]=read(base+p+'.'+key);}
  for(const key of GLOBAL)state.global[key]=read(base+'global.'+key);
  const expected=[value?'1':'0','20','1',value,'',''];for(const [i,key] of EACH.entries())eq(stage,'target.'+key,state.positions[position][key],expected[i]);
  if(secondSet){const expectedSecond=['1','20','1',second.text,'',''];for(const [i,key] of EACH.entries())eq(stage,'second.'+key,state.positions[second.position][key],expectedSecond[i]);}
  eq(stage,'distribution',state.global['振り分け'],'0');eq(stage,'oddEven',state.global['奇数偶数で別'],'0');
  if(stage!=='initial'){for(let p=1;p<=4;p++)if(p!==position&&!(secondSet&&p===second.position))for(const key of EACH)eq(stage,p+'.'+key,state.positions[p][key],snapshots.initial.positions[p][key]);for(const key of GLOBAL)eq(stage,'global.'+key,state.global[key],snapshots.initial.global[key]);}
  if(value){state.area=read(base+'area');state.page=read(base+'page');state.x=read(base+'x');state.y=read(base+'y');state.text=lines(base,'text.','lines');eq(stage,'area',state.area,String(position+3));eq(stage,'page',state.page,'1');eq(stage,'text',state.text,value);for(const key of ['x','y'])if(!/^-?\d+(?:\.\d+)?$/.test(state[key]))throw Error('Invalid header coordinate');}
  state.bodyArea=read(base+'bodyArea');state.body=lines(base,'body.','bodyLines');eq(stage,'bodyArea',state.bodyArea,'1');{const readBody=normalize(state.body),expectedBody=normalize(body.replace(/\r\n|\r/g,'\n'));eq(stage,'body',wrappedParagraphs&&readBody!==expectedBody&&wrappedParagraphLines(readBody,expectedBody)?expectedBody:readBody,expectedBody);}if(secondSet){const b=base+'second.',s={area:read(b+'area'),page:read(b+'page'),x:read(b+'x'),y:read(b+'y'),text:lines(b,'text.','lines')};eq(stage,'second.area',s.area,String(second.position+3));eq(stage,'second.page',s.page,'1');eq(stage,'second.text',s.text,second.text);for(const key of ['x','y'])if(!/^-?\d+(?:\.\d+)?$/.test(s[key]))throw Error('Invalid header coordinate');state.second=s;}
  if(pages===3)state.pages=verifyHeaderPages({read,eq,base,stage,value,position,text});if(pages===3&&secondSet)state.secondPages=verifyHeaderPages({read,eq,base,stage,value:second.text,position:second.position,text,key:'second.pages',headerOnly:true});snapshots[stage]=state;
 }
 return {snapshots,differences,proof:{version:3,position,pages,steps,...(second?{second}:{}),checks:[],passed:!differences.length,reopened:!differences.some(d=>d.phase==='reopened'),scope:second?'Header/footer positions '+position+' and '+second.position+' across '+pages+' page(s): exact strings, enabled flags, 20mm margins, areas and pages; body, side margins and arrangement preserved':'Header/footer position '+position+' across '+pages+' page(s): exact string, enabled flag, 20mm margin, area and page; body and other header settings preserved',limitations:['Upper/lower left slot only, short horizontal one/three-page trial; no fields or odd/even distribution','Enabled flag is observed in T36 getter but omitted from public help return-key list','Coordinates recorded, not a visual geometry measurement; font inheritance is not verified','Three-page mode checks each body character page and final document page after explicit page breaks','Initial target header/footer and distribution settings explicitly normalized; other three positions guarded']}};
}
