export function validateHeaderPages(pages=1){if(![1,3].includes(pages))throw Error('Header pages must be 1 or 3');return pages;}
// CR-053: key and headerOnly read a second position (the footer with a header) on each page, without the body again.
export function headerPageSnapshot({text,value,position,stage,q,key='pages',headerOnly=false}){
 const out=[],paragraphs=text.replace(/\r\n|\r/g,'\n').split('\n');
 const emit=(k,v)=>'%result.LinePrint('+q('header.'+stage+'.'+key+'.'+k+'=')+' & '+v+')';
 for(let page=1;page<=3;page++){
  out.push('CancelAllRange()');
  if(value){out.push('ViewImageMarginArea(1)','ViewPrintImageMarginArea(1)',`JumpHeaderFooter(${position},${page})`,emit(page+'.area','GetCursorArea()'),'%hp=GetPosition(1)',emit(page+'.number','%hp('+q('ページ番号')+')'),'SelectAll(1)','%hs=GetString(1)','%hn=0','foreach %hv in %hs','%hn=%hn+1','%result.LinePrint('+q('header.'+stage+'.'+key+'.'+page+'.text.')+' & %hn & "=" & %hv)','next',emit(page+'.lines','%hn'),'CancelAllRange()',`JumpHeaderFooter(5,${page})`);}
  if(headerOnly)continue;
  out.push(`Jump(${page},1,1)`,emit(page+'.bodyArea','GetCursorArea()'));
  for(let i=0;i<paragraphs[page-1].length;i++)out.push(emit(page+'.char.'+i,'GetCharacter()'),emit(page+'.charPage.'+i,'GetPage()'),'CursorRight(1)');
 }
 if(!headerOnly)out.push('JumpEnd()',emit('last','GetPage()'));out.push('JumpStart()');return out;
}
export function verifyHeaderPages({read,eq,base,stage,value,position,text,key='pages',headerOnly=false}){
 const paragraphs=text.replace(/\r\n|\r/g,'\n').split('\n'),observed=[];
 for(let page=1;page<=3;page++){
  const b=base+key+'.'+page+'.',entry={},field=k=>(headerOnly?'second.':'')+'page'+page+'.'+k;
  if(value){entry.area=read(b+'area');entry.page=read(b+'number');eq(stage,field('area'),entry.area,String(position+3));eq(stage,field('number'),entry.page,String(page));const n=read(b+'lines');if(!/^\d+$/.test(n)||+n<1||+n>100)throw Error('Invalid header page line count');entry.text=Array.from({length:+n},(_,i)=>read(b+'text.'+(i+1))).join('\n');eq(stage,field('text'),entry.text,value);}
  if(headerOnly){observed.push(entry);continue;}
  eq(stage,'page'+page+'.bodyArea',read(b+'bodyArea'),'1');entry.characters='';
  for(let i=0;i<paragraphs[page-1].length;i++){entry.characters+=read(b+'char.'+i);eq(stage,'page'+page+'.charPage.'+i,read(b+'charPage.'+i),String(page));}
  eq(stage,'page'+page+'.characters',entry.characters,paragraphs[page-1]);observed.push(entry);
 }
 if(!headerOnly)eq(stage,'lastPage',read(base+'pages.last'),'3');return observed;
}
