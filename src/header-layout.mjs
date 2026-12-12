// Final-state header/footer layout: left/center/right strings and optional
// different even pages. Public help: HeaderFooterArrangement t26m64tw,
// HeaderFooterEach t26m85k8, GetHeaderFooterEach t26m6pt4,
// GetHeaderFooterArrangement t26m3dys, JumpHeaderFooter t26m49f6.
// Probes (tmp/probe-header-slots-v*.mjs): with odd/even on, GetHeaderFooterEach(1|2)
// returns the odd-page strings and positions 5..8 cannot be read; a page's
// header area GetString joins the non-empty slots with single spaces.
// CR-042 (0.51.0, tmp/cr042-probe-*): positions 3 (left margin) and 4 (right margin) take strings 1..3 as
// top, center and bottom; their jumps land in areas 6 and 7 and the slot is laid out vertically. A line break
// in a HeaderFooterEach string cuts the string there, and typing into the slot after the jump adds nothing,
// so a slot holds one line. The size of the header/footer characters in HeaderFooterArrangement is kept by
// Ichitaro for later new documents, even in a new launch (13pt stayed; the unit stays 1 after setting it
// off), so the size is set on the slot's characters instead: SelectAll(1) in the slot and
// CharacterAttribute(,,,,size), read back by GetCharacterAttribute of the same selection.
export const HEADER_LAYOUT_FIELDS=['headerLayout'];
export const HEADER_LAYOUT_ITEM_FIELDS=['position','odd','even','enabled','margin','size'];
export const HEADER_LAYOUT_AREAS=Object.freeze({1:4,2:5,3:6,4:7});
const SLOTS=['left','center','right'];
const EACH=['付ける','ﾏｰｼﾞﾝ','ﾏｰｼﾞﾝ設定単位','文字列1','文字列2','文字列3'];
const check=(ok,message)=>{if(!ok)throw new Error('Header layout: '+message);};
const short=s=>typeof s==='string'&&/^[^\s\p{C}\p{M}\uD800-\uDFFF\u{10000}-\u{10FFFF}]{1,24}$/u.test(s);
const plain=v=>v&&Object.getPrototypeOf(v)===Object.prototype;
// A slot string: as short, with full-width spaces inside it (not first or last), as the punch-hole marks「○　…　○」.
const SLOT_CHAR='[^\\s\\p{C}\\p{M}\\uD800-\\uDFFF\\u{10000}-\\u{10FFFF}]';
const SLOT_TEXT=new RegExp(`^${SLOT_CHAR}(?:(?:${SLOT_CHAR}|\\u3000){0,22}${SLOT_CHAR})?$`,'u');
export const slotText=s=>typeof s==='string'&&SLOT_TEXT.test(s);

export function headerLayoutParagraphs(text){
  const paragraphs=typeof text==='string'?text.replace(/\r\n|\r/g,'\n').split('\n'):[];
  check(paragraphs.length>=1&&paragraphs.length<=8&&paragraphs.every(short),'body must be 1..8 paragraphs of 1..24 non-whitespace BMP characters');
  return paragraphs;
}
function slots(value,path){
  check(plain(value)&&Object.keys(value).length>=1&&Object.keys(value).every(k=>SLOTS.includes(k))&&Object.values(value).every(slotText),`${path} needs 1..3 of left/center/right (top/center/bottom in a side margin), each 1..24 characters without whitespace other than full-width spaces inside`);
  return Object.fromEntries(SLOTS.filter(k=>value[k]!==undefined).map(k=>[k,value[k]]));
}
export function validateHeaderLayout(layout,text){
  const paragraphs=headerLayoutParagraphs(text);
  check(plain(layout)&&Object.keys(layout).every(k=>HEADER_LAYOUT_ITEM_FIELDS.includes(k)),'unknown field');
  check([1,2,3,4].includes(layout.position),'position must be 1 (header), 2 (footer), 3 (left margin) or 4 (right margin)');
  // CR-037: enabled 0 keeps the strings but does not attach (付ける) the header or footer, so it is not printed.
  check(layout.enabled===undefined||[0,1].includes(layout.enabled),'enabled must be 0 or 1');
  // CR-042: the distance (HeaderFooterEach margin, mm; 20 when omitted) and the size of the slot's characters.
  check(layout.margin===undefined||Number.isFinite(layout.margin)&&layout.margin>=0&&layout.margin<=50&&Number.isInteger(Math.round(layout.margin*100))&&Math.abs(Math.round(layout.margin*100)-layout.margin*100)<1e-9,'margin must be 0..50 mm with at most 2 decimals');
  check(layout.size===undefined||Number.isFinite(layout.size)&&layout.size>=5&&layout.size<=50&&Number.isInteger(layout.size*2),'size must be 5..50 points in steps of 0.5');
  check(layout.size===undefined||layout.enabled!==0,'size needs an attached slot (the jump to a slot that is not attached stays in the body)');
  const result={position:layout.position,odd:slots(layout.odd,'odd'),...(layout.enabled===0?{enabled:0}:{}),...(layout.margin!==undefined?{margin:layout.margin}:{}),...(layout.size!==undefined?{size:layout.size}:{})};
  // Different even pages need a second page: each paragraph becomes one page.
  if(layout.even!==undefined){check(layout.position<=2,'even pages are for a header or footer, not a side margin');check(layout.size===undefined,'size is not combined with even pages');
    result.even=slots(layout.even,'even');check(paragraphs.length===2,'even pages require exactly 2 paragraphs (one per page)');}
  return result;
}
export const headerLayoutPages=layout=>layout.even?2:1;

export function headerLayoutMacro({text,layout,q}){
  layout=validateHeaderLayout(layout,text);
  const emit=(key,value)=>`%result.LinePrint(${q(key+'=')} & ${value})`;
  const arg=(s,k)=>s[k]===undefined?'""':q(s[k]);
  const margin=layout.margin??20,area=HEADER_LAYOUT_AREAS[layout.position];
  const apply=['%phase="header-layout"','CancelMode()','CancelAllRange()','JumpStart()',`HeaderFooterArrangement(0,${layout.even?1:0})`,'SetHeaderFooter()',
    ...[1,2,3,4].filter(p=>p!==layout.position).map(p=>`HeaderFooterEach(${p},0,20,1,"","","")`),
    // Odd/even pages use positions 5/7 (odd top/bottom) and 6/8 (even top/bottom).
    `HeaderFooterEach(${layout.even?(layout.position===1?5:7):layout.position},${layout.enabled??1},${margin},1,${arg(layout.odd,'left')},${arg(layout.odd,'center')},${arg(layout.odd,'right')})`,
    ...(layout.even?[`HeaderFooterEach(${layout.position===1?6:8},${layout.enabled??1},${margin},1,${arg(layout.even,'left')},${arg(layout.even,'center')},${arg(layout.even,'right')})`]:[]),
    'SetHeaderFooter()',
    // CR-042: the size goes on the slot's characters, only when the jump is in the slot's area (never the body).
    ...(layout.size!==undefined?['CancelMode()','CancelAllRange()','ViewImageMarginArea(1)','ViewPrintImageMarginArea(1)',`JumpHeaderFooter(${layout.position},1)`,`if GetCursorArea() = ${area} then`,'SelectAll(1)',`CharacterAttribute(,,,,${layout.size})`,'end if','CancelAllRange()','JumpHeaderFooter(5,1)','JumpStart()']:[])];
  function snapshot(stage){
    const base=`headerLayout.${stage}.`,out=['CancelMode()','CancelAllRange()','%hh=GetHeaderFooterArrangement()',emit(base+'oddEven',`%hh(${q('奇数偶数で別')})`),emit(base+'distribution',`%hh(${q('振り分け')})`)];
    for(let p=1;p<=4;p++){out.push(`%hh=GetHeaderFooterEach(${p})`);for(const [n,key] of EACH.entries())out.push(emit(`${base}each.${p}.${n}`,`%hh(${q(key)})`));}
    for(let page=1;page<=headerLayoutPages(layout);page++)out.push('CancelAllRange()','ViewImageMarginArea(1)','ViewPrintImageMarginArea(1)',`JumpHeaderFooter(${layout.position},${page})`,
      emit(`${base}page.${page}.area`,'GetCursorArea()'),'%hp=GetPosition(1)',emit(`${base}page.${page}.number`,`%hp(${q('ページ番号')})`),
      'SelectAll(1)','%hs=GetString(1)','%hn=0','foreach %hv in %hs','%hn=%hn+1',`%result.LinePrint(${q(base+'page.'+page+'.text.')} & %hn & "=" & %hv)`,'next',emit(`${base}page.${page}.lines`,'%hn'),
      // CR-042: the size of the selected slot characters (GetCharacterAttribute of the selection).
      '%hca=GetCharacterAttribute()','if IsArray(%hca) then',emit(`${base}page.${page}.size`,`%hca(${q('文字サイズ')})`),'end if',
      'CancelAllRange()','JumpHeaderFooter(5,1)');
    out.push('JumpStart()',emit(base+'bodyArea','GetCursorArea()'),'SelectAll(1)','%hs=GetString(1)','%hn=0','foreach %hv in %hs','%hn=%hn+1',`%result.LinePrint(${q(base+'body.')} & %hn & "=" & %hv)`,'next',emit(base+'bodyLines','%hn'),'CancelAllRange()','JumpStart()');
    return out;
  }
  return {apply,snapshot};
}

export function verifyHeaderLayout(meta,{text,layout}){
  layout=validateHeaderLayout(layout,text);
  const differences=[],snapshots={};
  const read=key=>{if(typeof meta[key]!=='string')throw new Error('Missing header layout readback: '+key);return meta[key];};
  const lines=(prefix,countKey)=>{const n=read(countKey);if(!/^\d+$/.test(n)||+n>100)throw new Error('Invalid header layout line count');return Array.from({length:+n},(_,i)=>read(prefix+(i+1)));};
  const eq=(phase,field,actual,expected)=>{if(JSON.stringify(actual)!==JSON.stringify(expected))differences.push({phase,field,expected,actual});};
  const tokens=s=>SLOTS.filter(k=>s[k]!==undefined).map(k=>s[k]);
  for(const stage of ['before-save','reopened']){
    const base=`headerLayout.${stage}.`,state={oddEven:read(base+'oddEven'),distribution:read(base+'distribution'),each:{},pages:[]};
    eq(stage,'oddEven',state.oddEven,layout.even?'1':'0');eq(stage,'distribution',state.distribution,'0');
    for(let p=1;p<=4;p++){
      state.each[p]=EACH.map((_,n)=>read(`${base}each.${p}.${n}`));
      // With odd/even on, positions 1..4 report the odd-page strings.
      const want=p===layout.position?[String(layout.enabled??1),String(layout.margin??20),'1',layout.odd.left??'',layout.odd.center??'',layout.odd.right??'']:['0','20','1','','',''];
      eq(stage,`each.${p}`,p===layout.position?state.each[p]:[state.each[p][0],...state.each[p].slice(3)],p===layout.position?want:[want[0],...want.slice(3)]);
    }
    for(let page=1;page<=headerLayoutPages(layout);page++){
      const b=`${base}page.${page}.`,entry={area:read(b+'area'),number:read(b+'number'),text:lines(b+'text.',b+'lines')};
      // CR-037: a header or footer that is not attached has no area: the jump stays in the body (area 1).
      if(layout.enabled===0)eq(stage,`page.${page}.area`,entry.area,'1');
      else{eq(stage,`page.${page}.area`,entry.area,String(HEADER_LAYOUT_AREAS[layout.position]));eq(stage,`page.${page}.number`,entry.number,String(page));
      if(layout.size!==undefined){entry.size=meta[b+'size']??null;eq(stage,`page.${page}.size`,entry.size,String(layout.size));}
      eq(stage,`page.${page}.tokens`,entry.text.join(' ').trim().split(/ +/),tokens(page===2?layout.even:layout.odd));}
      state.pages.push(entry);
    }
    state.bodyArea=read(base+'bodyArea');state.body=lines(base+'body.',base+'bodyLines');
    eq(stage,'bodyArea',state.bodyArea,'1');eq(stage,'body',state.body.join('\n'),headerLayoutParagraphs(text).join('\n'));
    snapshots[stage]=state;
  }
  const checks=['before-save','reopened'].map(stage=>({stage,pages:snapshots[stage].pages.map(p=>p.text.join(' ')),passed:!differences.some(d=>d.phase===stage)}));
  return {snapshots,differences,proof:{version:1,layout,checks,passed:!differences.length,reopened:!differences.some(d=>d.phase==='reopened'),
    scope:'Header/footer or side-margin slots for odd (or all) pages exact via GetHeaderFooterEach, with the margin; enabled flag and odd/even setting; each page shows the requested non-empty strings in slot order in the slot area (top 4, bottom 5, left 6, right 7); the size of the slot characters when requested; other positions stay disabled and empty; body text unchanged',
    limitations:['Even-page strings cannot be read by getter; their slot (center or right) is not verified, only their order on page 2','The printed position is not read back (the page images show it); no getter tells whether a side slot is vertical','A slot holds one line: a line break cuts a HeaderFooterEach string','The size is set on the slot characters, not in HeaderFooterArrangement (Ichitaro keeps that size for later new documents); page number fields and fonts are not set','Distribution (振り分け) is off']}};
}
