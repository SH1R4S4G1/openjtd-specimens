// Layout frames (レイアウトボックス). Public help: LayoutboxCreateMode t26m5mg5,
// LayoutboxStart t26m9zp0, LayoutboxEnd t26m45lw, CreateLayoutbox t26m2beg,
// LayoutboxEditMode t26m47dx, SelectFrame t26m02at, FrameName t26m9h2d,
// SelectFrameName t26m6bs5, GetFramePosition t26m3kfi, GetFrameName t26m68f9,
// GetFrameStyleLayout t26m6984, GetFrameAlignment t26m5w8k, GetFrameDecoration t26m4t9q.
// CR-017: FrameAlignment t26m1j3o, BringFrame t26m3wv9, FrameDecoration t26m5gku,
// FrameDecorationLine t26m23qd, FrameDecorationCorner t26m1hrm, FrameDecorationShadow t26m269j,
// FrameDecorationBackColor t26m2zw2 and their getters, GetPosition t26m9j1q.
// CR-040: FrameDecorationBackGradation t26m27fy, GetFrameDecorationBackGradation t26m2mcu.
import { PICTURE_LIMITS, PICTURE_FORMATS, WRAP_PATTERNS, pictureZoom, patternNumber, pictureFileName } from './pictures.mjs';
export const FRAME_FIELDS=['frames'];
export const FRAME_ITEM_FIELDS=['name','left','top','width','height','text','writingMode','border','placement','wrap','layer','decoration','kind','image'];
// CR-020: the fields of a picture frame (kind 'picture').
export const PICTURE_ITEM_FIELDS=['kind','name','image','left','top','width','height','placement','wrap','layer'];
const POSITION=['ページ番号','左端','上端','幅','高さ'];
const LAYOUT=['字数','行数','字間','行間','字間行間単位','文字組','字数行数優先'];
const ALIGNMENT=['基準位置','左右位置'];
const DECORATION=['枠飾り','背景設定'];
// CR-017: the full readbacks, recorded for a frame that sets placement, wrap, layer or decoration.
const ALIGNMENT_ALL=['基準位置','左右位置','左右距離','上下位置','上下距離','文字付き枠ﾍﾞｰｽ位置','固定枠ﾏｰｼﾞﾝ基準','文字配置','枠余白','枠飾り','単位'];
const LINE=['種類','線位置上','線位置下','線位置左','線位置右','線種','線幅','線幅単位','線色','上ﾏｰｼﾞﾝ','下ﾏｰｼﾞﾝ','左ﾏｰｼﾞﾝ','右ﾏｰｼﾞﾝ','飾り幅','ﾏｰｼﾞﾝ単位'];
const CORNER=['面取方法','面取位置左上','面取位置右上','面取位置左下','面取位置右下','半径','半径単位','向き','吹き出し高さ','吹き出し幅','吹き出し先端位置','吹き出し始点','吹き出し単位'];
const SHADOW=['影設定','影色','上下移動','左右移動','単位'];
// CR-040: the scalar values of GetFrameDecorationBackGradation; 追加位置 and 追加色 are arrays,
// present only when stops were set.
const GRADATION=['種類','中心X','中心Y','角度','中心色','終点色'];
const PICTURE=['ファイル名','パターン','相似形','型よけ'];
// Ichitaro snaps frame edges to the layout grid (observed at 10.5pt, 1%/60%
// spacing: at most 1.25mm, e.g. 50→48.75mm, height 30→31.08mm). Requested values
// are asserted within this tolerance; observed values must survive reopen exactly.
// FrameAlignment distances are not snapped (CR-017: 7.5 and 14.8mm read back exactly).
export const FRAME_TOLERANCE_MM=2;
// CR-035 ④: in vertical writing a line frame's distance runs along the line, where Ichitaro snaps the
// frame to a half-character grid (2.96mm at 40 characters; 5mm came back as 2.96mm, tmp/cr035-probe f2).
export const VERTICAL_LINE_DISTANCE_TOLERANCE_MM=3;
// CR-017 codes: anchor 1 fixed, 2 line, 3 character; horizontal 1 left, 2 center,
// 3 right; vertical 1 top, 2 center, 3 bottom; character base position 0 standard,
// 1 top, 2 middle, 3 bottom; wrap 1 widest, 2 both, 3 left, 4 right, 5 overlap,
// 6 none; layer (BringFrame) 1 front, 2 back, 5 in front of text, 6 behind text;
// decoration shape (FrameDecorationLine 種類) 1..21 accepted (0 and 25 refused);
// line type 1 solid, 2 dotted; corner 0 none, 1 round, 2 chamfer.
// CR-040 (tmp/cr040-probe): gradation kind 1 linear, 2 radial, 3 box, 4 ellipse, 5 rectangle (0 and 6
// refused); center 0..100% (101 refused); angle 0..359 (360, -45, 400 refused); fractions are rounded,
// so whole numbers only. Stops at 1..99% (a set with 0 and 100, and 101, refused); 30 stops read back.
export const FRAME_LIMITS=Object.freeze({pages:3,distanceMm:200,gapMm:20,shapeMax:21,lineWidthMm:5,radiusMm:50,shadowMm:20,gradationKinds:5,gradationAngleMax:359,gradationStops:30});
const check=(ok,message)=>{if(!ok)throw new Error('Frame recipe: '+message);};
const short=s=>typeof s==='string'&&/^[^\s\p{C}\p{M}\uD800-\uDFFF\u{10000}-\u{10FFFF}]{1,24}$/u.test(s);
const plain=(value,keys,what)=>{check(value&&Object.getPrototypeOf(value)===Object.prototype&&Object.keys(value).every(k=>keys.includes(k)),`unknown ${what} field`);return value;};
const rgb=value=>{const m=typeof value==='string'&&/^R(\d{1,3})G(\d{1,3})B(\d{1,3})$/.exec(value);check(m&&m.slice(1).every(n=>Number(n)<=255),'color must be R0..255G0..255B0..255');return `R${Number(m[1])}G${Number(m[2])}B${Number(m[3])}`;};
const number=(value,min,max,what)=>{check(Number.isFinite(value)&&value>=min&&value<=max,`${what} must be ${min}..${max}`);return value;};
const flag=(value,what)=>{check([0,1].includes(value),`${what} must be 0 or 1`);return value;};
export const frameExtended=f=>['placement','wrap','layer','decoration'].some(k=>f[k]!==undefined);

// GetString renders a frame-related position in the body as an extra space,
// while GetCharacter shows the body unchanged. Body paragraphs therefore must
// not contain whitespace, and each body character is read individually.
export function frameBodyParagraphs(text){
  const paragraphs=typeof text==='string'?text.replace(/\r\n|\r/g,'\n').split('\n'):[];
  check(paragraphs.length>=1&&paragraphs.length<=8&&paragraphs.every(short),'body must be 1..8 paragraphs of 1..24 non-whitespace BMP characters');
  return paragraphs;
}
// picture (CR-020): a picture stays on page 1, and a line picture may be centred on its
// line (行中央, horizontal align 2) and offset below the line's top (vertical align 1).
function validatePlacement(p,paragraphs,picture=false){
  plain(p,['anchor','page','paragraph','offset','horizontal','vertical','fromMargin','basePosition'],'placement');
  check([1,2,3].includes(p.anchor),'placement anchor must be 1 (fixed), 2 (line) or 3 (character)');
  const out={anchor:p.anchor};
  if(p.anchor===1){
    check(p.paragraph===undefined&&p.offset===undefined&&p.basePosition===undefined,'a fixed frame takes no paragraph, offset or base position');
    if(p.page!==undefined){check(Number.isInteger(p.page)&&p.page>=1&&p.page<=(picture?1:FRAME_LIMITS.pages),`page must be 1..${picture?1:FRAME_LIMITS.pages}`);out.page=p.page;}
    for(const axis of ['horizontal','vertical'])if(p[axis]!==undefined){
      const a=plain(p[axis],['align','distance'],axis);check([1,2,3].includes(a.align),`${axis} align must be 1..3`);
      if(a.distance!==undefined){check(a.align!==2,`${axis} distance does not apply to the center`);number(a.distance,0,FRAME_LIMITS.distanceMm,`${axis} distance`);}
      out[axis]={align:a.align,...(a.distance===undefined?{}:{distance:a.distance})};
    }
    if(p.fromMargin!==undefined)out.fromMargin=flag(p.fromMargin,'fromMargin');
    return out;
  }
  check(p.page===undefined&&p.fromMargin===undefined&&(p.vertical===undefined||picture&&p.anchor===2),picture?'page and fromMargin are for fixed pictures, vertical for fixed and line pictures':'page, vertical and fromMargin are for fixed frames');
  check(Number.isInteger(p.paragraph)&&p.paragraph>=0&&p.paragraph<paragraphs.length,`anchor paragraph must be 0..${paragraphs.length-1}`);out.paragraph=p.paragraph;
  if(p.anchor===2&&picture){
    check(p.offset===undefined&&p.basePosition===undefined,'a line picture takes no offset or base position');
    if(p.horizontal!==undefined){const a=plain(p.horizontal,['align','distance'],'horizontal');check([1,2].includes(a.align),'a line picture is left aligned (1) or centred on its line (2)');
      if(a.distance!==undefined)check(a.align===1,'a centred line picture takes no distance');
      out.horizontal={align:a.align,...(a.distance===undefined?{}:{distance:number(a.distance,0,FRAME_LIMITS.distanceMm,'horizontal distance')})};}
    if(p.vertical!==undefined){const a=plain(p.vertical,['align','distance'],'vertical');check(a.align===1&&a.distance!==undefined,'a line picture takes a vertical distance below its line (align 1)');
      out.vertical={align:1,distance:number(a.distance,0,FRAME_LIMITS.distanceMm,'vertical distance')};}
    return out;
  }
  if(p.anchor===2){
    check(p.offset===undefined&&p.basePosition===undefined,'a line frame takes no offset or base position');
    // A line frame stays left aligned: FrameAlignment does not change its horizontal position.
    if(p.horizontal!==undefined){const a=plain(p.horizontal,['align','distance'],'horizontal');check(a.align===1,'a line frame is left aligned (align 1)');out.horizontal={align:1,...(a.distance===undefined?{}:{distance:number(a.distance,0,FRAME_LIMITS.distanceMm,'horizontal distance')})};}
    return out;
  }
  check(p.horizontal===undefined,'a character frame takes no horizontal placement');
  check(Number.isInteger(p.offset)&&p.offset>=0&&p.offset<paragraphs[p.paragraph].length,`anchor offset must be 0..${paragraphs[p.paragraph].length-1}`);out.offset=p.offset;
  if(p.basePosition!==undefined){check([0,1,2,3].includes(p.basePosition),'basePosition must be 0..3');out.basePosition=p.basePosition;}
  return out;
}
// CR-040: FrameDecorationBackGradation(kind, centerX, centerY, angle, center color, end color, stops, stop colors).
function validateGradation(g){
  plain(g,['kind','centerX','centerY','angle','centerColor','endColor','stops'],'decoration background gradation');
  const whole=(v,min,max,what)=>{check(Number.isInteger(v)&&v>=min&&v<=max,`${what} must be a whole number ${min}..${max}`);return v;};
  const out={kind:whole(g.kind,1,FRAME_LIMITS.gradationKinds,'gradation kind'),centerX:whole(g.centerX,0,100,'gradation centerX (%)'),centerY:whole(g.centerY,0,100,'gradation centerY (%)'),
    angle:whole(g.angle,0,FRAME_LIMITS.gradationAngleMax,'gradation angle'),centerColor:rgb(g.centerColor),endColor:rgb(g.endColor)};
  if(g.stops!==undefined){
    check(Array.isArray(g.stops)&&g.stops.length>=1&&g.stops.length<=FRAME_LIMITS.gradationStops,`gradation stops must be 1..${FRAME_LIMITS.gradationStops}`);
    out.stops=g.stops.map((s,i)=>{plain(s,['position','color'],'gradation stop');const position=whole(s.position,1,99,`gradation stop ${i} position (%)`);
      check(i===0||position>g.stops[i-1].position,'gradation stop positions must increase');return {position,color:rgb(s.color)};});
  }
  return out;
}
function validateDecoration(d){
  plain(d,['shape','line','corner','shadow','background'],'decoration');const out={};
  if(d.shape!==undefined){check(Number.isInteger(d.shape)&&d.shape>=1&&d.shape<=FRAME_LIMITS.shapeMax,`decoration shape must be 1..${FRAME_LIMITS.shapeMax}`);out.shape=d.shape;}
  if(d.line!==undefined){const l=plain(d.line,['top','bottom','left','right','type','width','color'],'decoration line');out.line={};
    for(const side of ['top','bottom','left','right'])if(l[side]!==undefined)out.line[side]=flag(l[side],`line ${side}`);
    if(l.type!==undefined){check([1,2].includes(l.type),'line type must be 1 (solid) or 2 (dotted)');out.line.type=l.type;}
    if(l.width!==undefined)out.line.width=number(l.width,0.1,FRAME_LIMITS.lineWidthMm,'line width (mm)');
    if(l.color!==undefined)out.line.color=rgb(l.color);
    check(Object.keys(out.line).length,'decoration line needs at least one field');}
  if(d.corner!==undefined){const c=plain(d.corner,['style','topLeft','topRight','bottomLeft','bottomRight','radius'],'decoration corner');
    check([0,1,2].includes(c.style),'corner style must be 0 (none), 1 (round) or 2 (chamfer)');out.corner={style:c.style};
    for(const k of ['topLeft','topRight','bottomLeft','bottomRight'])if(c[k]!==undefined)out.corner[k]=flag(c[k],`corner ${k}`);
    if(c.radius!==undefined)out.corner.radius=number(c.radius,0,FRAME_LIMITS.radiusMm,'corner radius (mm)');}
  if(d.shadow!==undefined){const s=plain(d.shadow,['color','dy','dx'],'decoration shadow');out.shadow={};
    if(s.color!==undefined)out.shadow.color=rgb(s.color);
    for(const k of ['dy','dx'])if(s[k]!==undefined)out.shadow[k]=number(s[k],-FRAME_LIMITS.shadowMm,FRAME_LIMITS.shadowMm,`shadow ${k} (mm)`);}
  if(d.background!==undefined){const b=plain(d.background,['color','gradation'],'decoration background');
    check((b.color===undefined)!==(b.gradation===undefined),'decoration background takes color or gradation (one of them)');
    out.background=b.color!==undefined?{color:rgb(b.color)}:{gradation:validateGradation(b.gradation)};}
  check(Object.keys(out).length,'decoration needs at least one field');
  return out;
}
// CR-017: frames may overlap. Snapping can depend on creation order, so the observed
// geometry is recorded and must survive reopening (the 7mm gap of 0.26.0 and earlier is gone).
// CR-020: a picture frame (kind 'picture') made by InsertPicture from a generated image.
function validatePicture(frame,paragraphs){
  plain(frame,PICTURE_ITEM_FIELDS,'picture');
  const image=plain(frame.image,['widthPx','heightPx','color','grid','gridPx','format'],'picture image'),[min,max]=PICTURE_LIMITS.pixels;
  for(const k of ['widthPx','heightPx'])check(Number.isInteger(image[k])&&image[k]>=min&&image[k]<=max,`image ${k} must be an integer ${min}..${max}`);
  check(Number.isInteger(image.gridPx)&&image.gridPx>=PICTURE_LIMITS.gridPx[0]&&image.gridPx<=PICTURE_LIMITS.gridPx[1],`image gridPx must be ${PICTURE_LIMITS.gridPx.join('..')}`);
  check(PICTURE_FORMATS.includes(image.format),`image format must be ${PICTURE_FORMATS.join(' or ')}`);
  const out={kind:'picture',name:frame.name,image:{widthPx:image.widthPx,heightPx:image.heightPx,color:rgb(image.color),grid:flag(image.grid,'image grid'),gridPx:image.gridPx,format:image.format}};
  const placement=frame.placement===undefined?undefined:validatePlacement(frame.placement,paragraphs,true),anchored=(placement?.anchor??1)!==1;
  // A fixed picture is moved to left/top, or aligned by Ichitaro (then it takes no left or top).
  const free=!anchored&&!(placement?.horizontal||placement?.vertical);
  if(!free)check(frame.left===undefined&&frame.top===undefined,'a line, character or aligned picture takes no left or top');
  for(const [key,min,max] of [...(free?[['left',0,205],['top',0,292]]:[]),['width',5,150],['height',5,150]])check(Number.isFinite(frame[key])&&frame[key]>=min&&frame[key]<=max,`picture ${key} must be ${min}..${max} mm`);
  if(free)check(frame.left+frame.width<=210&&frame.top+frame.height<=297,'picture must stay on the A4 portrait page');
  for(const k of ['left','top','width','height'])if(frame[k]!==undefined)out[k]=frame[k];
  const zoom=pictureZoom(out.image,out.width,out.height);
  if(zoom)check(zoom.every(z=>z>=PICTURE_LIMITS.zoomPercent[0]&&z<=PICTURE_LIMITS.zoomPercent[1]),`the image must come in at ${PICTURE_LIMITS.zoomPercent.join('..')}% of its size (got ${zoom.join('%, ')}%)`);
  if(placement)out.placement=placement;
  if(frame.wrap!==undefined){const w=plain(frame.wrap,['mode','gap','pattern','similar','avoidPattern'],'wrap');check([1,2,3,4,5,6].includes(w.mode),'wrap mode must be 1..6');
    if(w.pattern!==undefined)check(Number.isInteger(w.pattern)&&w.pattern>=0&&w.pattern<WRAP_PATTERNS.length,`wrap pattern must be 0..${WRAP_PATTERNS.length-1}`);
    out.wrap={mode:w.mode,...(w.gap===undefined?{}:{gap:number(w.gap,0,FRAME_LIMITS.gapMm,'wrap gap (mm)')}),...(w.pattern===undefined?{}:{pattern:w.pattern}),
      ...(w.similar===undefined?{}:{similar:flag(w.similar,'wrap similar')}),...(w.avoidPattern===undefined?{}:{avoidPattern:flag(w.avoidPattern,'wrap avoidPattern')})};}
  if(frame.layer!==undefined){check([1,2,5,6].includes(frame.layer),'layer must be 1, 2, 5 or 6 (BringFrame)');out.layer=frame.layer;}
  return out;
}
export const isPicture=f=>f.kind==='picture';
export function validateFrames(frames,text){
  const paragraphs=frameBodyParagraphs(text);
  const pictures=Array.isArray(frames)?frames.filter(f=>f?.kind==='picture').length:0;
  check(Array.isArray(frames)&&frames.length>=1&&frames.length-pictures<=3&&pictures<=PICTURE_LIMITS.count,pictures?`up to 3 frames and up to ${PICTURE_LIMITS.count} pictures`:'1..3 frames required');
  const names=new Set();
  return frames.map(frame=>{
    check(frame&&Object.getPrototypeOf(frame)===Object.prototype,'unknown frame field');
    check(typeof frame.name==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(frame.name)&&!names.has(frame.name),'unique lowercase frame name up to 32 characters');names.add(frame.name);
    if(frame.kind!==undefined){check(frame.kind==='picture','frame kind must be picture');return validatePicture(frame,paragraphs);}
    check(Object.keys(frame).every(k=>FRAME_ITEM_FIELDS.includes(k)&&k!=='kind'&&k!=='image'),'unknown frame field');
    const placement=frame.placement===undefined?undefined:validatePlacement(frame.placement,paragraphs),anchored=(placement?.anchor??1)!==1;
    // An anchored frame is created where its paragraph or character is; it takes no left or top.
    if(anchored)check(frame.left===undefined&&frame.top===undefined,'a line or character frame takes no left or top');
    for(const [key,min,max] of [...(anchored?[]:[['left',10,190],['top',10,280]]),['width',20,150],['height',15,150]])check(Number.isFinite(frame[key])&&frame[key]>=min&&frame[key]<=max,`${key} must be ${min}..${max} mm`);
    if(!anchored)check(frame.left+frame.width<=200&&frame.top+frame.height<=287,'frame must stay on the A4 portrait page');
    check(short(frame.text),'frame text must be 1..24 non-whitespace BMP characters');
    check([1,2].includes(frame.writingMode??1)&&[0,1].includes(frame.border??0),'writingMode 1|2 and border 0|1');
    const out={...frame,writingMode:frame.writingMode??1,border:frame.border??0};
    if(placement)out.placement=placement;
    if(frame.wrap!==undefined){const w=plain(frame.wrap,['mode','gap','avoid'],'wrap');check([1,2,3,4,5,6].includes(w.mode),'wrap mode must be 1..6');
      out.wrap={mode:w.mode,...(w.gap===undefined?{}:{gap:number(w.gap,0,FRAME_LIMITS.gapMm,'wrap gap (mm)')}),...(w.avoid===undefined?{}:{avoid:flag(w.avoid,'wrap avoid')})};}
    if(frame.layer!==undefined){check([1,2,5,6].includes(frame.layer),'layer must be 1, 2, 5 or 6 (BringFrame)');out.layer=frame.layer;}
    // A decoration is drawn only with 枠飾り on, so it needs border 1.
    if(frame.decoration!==undefined){check(out.border===1,'a decoration needs border 1');out.decoration=validateDecoration(frame.decoration);}
    return out;
  });
}

const arg=v=>v===undefined?'':String(v);
const args=list=>{const out=list.map(arg);while(out.length&&out.at(-1)==='')out.pop();return out.join(',');};
// The commands that set placement, wrap, decoration and layer on the selected frame.
function frameSettings(f,q){
  const out=[],p=f.placement;
  if(p?.anchor===2)out.push('FrameAlignment(2)');
  if(p?.anchor===3){out.push('FrameAlignment(3)');if(p.basePosition!==undefined)out.push(`FrameAlignment(,,,,,${p.basePosition})`);}
  if(p?.anchor===1&&(p.horizontal||p.vertical||p.fromMargin!==undefined))
    out.push(`FrameAlignment(${args([1,p.horizontal?.align,p.horizontal?.distance,p.vertical?.align,p.vertical?.distance,undefined,p.fromMargin])})`);
  if(f.wrap)out.push(`FrameAlignment(${args([,,,,,,,f.wrap.mode,f.wrap.gap,f.wrap.avoid,f.wrap.gap===undefined?undefined:1])})`);
  const d=f.decoration;
  if(d){
    // CR-040: background setting 2 (gradation) must be on before the gradation is kept when saving.
    const g=d.background?.gradation;
    out.push(`FrameDecoration(1${d.background?g?',2':',1':''})`);
    if(d.background?.color)out.push(`FrameDecorationBackColor(${q(d.background.color)})`);
    if(g)out.push(`FrameDecorationBackGradation(${[g.kind,g.centerX,g.centerY,g.angle,q(g.centerColor),q(g.endColor),
      ...(g.stops?[`{${g.stops.map(s=>s.position).join(',')}}`,`{${g.stops.map(s=>q(s.color)).join(',')}}`]:[])].join(',')})`);
    if(d.shape!==undefined||d.line)out.push(`FrameDecorationLine(${args([d.shape,d.line?.top,d.line?.bottom,d.line?.left,d.line?.right,d.line?.type,d.line?.width,d.line?.width===undefined?undefined:1,d.line?.color===undefined?undefined:q(d.line.color)])})`);
    if(d.corner)out.push(`FrameDecorationCorner(${args([d.corner.style,d.corner.topLeft,d.corner.topRight,d.corner.bottomLeft,d.corner.bottomRight,d.corner.radius,d.corner.radius===undefined?undefined:1])})`);
    if(d.shadow)out.push(`FrameDecorationShadow(${args([1,d.shadow.color===undefined?undefined:q(d.shadow.color),d.shadow.dy,d.shadow.dx,d.shadow.dy===undefined&&d.shadow.dx===undefined?undefined:1])})`);
  }
  if(f.layer!==undefined)out.push(`BringFrame(${f.layer})`);
  return out;
}
// CR-020: a picture is inserted at its paragraph (and character) with its wrap pattern,
// selected by id, named, zoomed to its size, moved (fixed with left/top) or aligned, and given
// its wrap and layer. images: picture name -> absolute path of the generated image.
function pictureCreate(f,i,q,image,emit){
  const p=f.placement,anchor=p?.anchor??1,w=f.wrap,out=[`%phase="picture-create-${i+1}"`,'CancelMode()','CancelAllRange()','JumpStart()'];
  if(anchor!==1)out.push(...(p.paragraph?[`NextParagraph(${p.paragraph})`]:[]),...(p.offset?[`CursorRight(${p.offset})`]:[]));
  out.push(`%frameId=InsertPicture(${args([q(image),w?.pattern??0,w?.similar??1,w?.avoidPattern??1,anchor,anchor===2&&p?.horizontal?.align===2?1:0,w?.gap,w?.gap===undefined?undefined:1])})`,
    emit(`frame.created.${i}.id`,'%frameId'),'SelectFrameID(%frameId)',`FrameName(${q(f.name)})`);
  const zoom=pictureZoom(f.image,f.width,f.height),reselect=['CancelMode()',`SelectFrameName(${q(f.name)})`];
  if(zoom)out.push('ZoomFrameMode(1)',`ZoomFrame(${zoom[0]},${zoom[1]})`,...reselect);
  if(anchor===1&&!(p?.horizontal||p?.vertical))out.push('MoveFrameMode()',`MoveFrame(1,${f.left},${f.top})`,...reselect);
  if(anchor===1&&(p?.horizontal||p?.vertical||p?.fromMargin!==undefined))out.push(`FrameAlignment(${args([1,p.horizontal?.align,p.horizontal?.distance,p.vertical?.align,p.vertical?.distance,undefined,p.fromMargin])})`);
  // FrameAlignment sets a line picture's distance from the body left and below its line's top.
  if(anchor===2&&(p.horizontal?.distance!==undefined||p.vertical))out.push(`FrameAlignment(${args([2,p.horizontal?.distance===undefined?undefined:1,p.horizontal?.distance,p.vertical?1:undefined,p.vertical?.distance])})`);
  if(anchor===3&&p.basePosition!==undefined)out.push(`FrameAlignment(,,,,,${p.basePosition})`);
  if(w)out.push(`FrameAlignment(${args([,,,,,,,w.mode,w.gap,undefined,w.gap===undefined?undefined:1])})`);
  if(f.layer!==undefined)out.push(`BringFrame(${f.layer})`);
  out.push('CancelSelectFrame()');
  return out;
}
export function framesMacro({text,frames,q,images={},vertical=false}){
  frames=validateFrames(frames,text);
  const emit=(key,value)=>`%result.LinePrint(${q(key+'=')} & ${value})`;
  const apply=[];
  for(const [i,f] of frames.entries()){
    if(isPicture(f)){check(typeof images[f.name]==='string','missing image file for picture '+f.name);apply.push(...pictureCreate(f,i,q,images[f.name],emit));continue;}
    const p=f.placement,anchored=(p?.anchor??1)!==1;
    apply.push(`%phase="frame-create-${i+1}"`,'CancelMode()','CancelAllRange()','JumpStart()');
    if(anchored){
      // CR-017: an anchored frame is created where the paragraph (line) or character is,
      // then anchored there. Ichitaro snaps the left edge back to the start of a character
      // cell, so a character frame is created in the middle of its character's cell.
      // CR-035 ④: in vertical writing the cursor's x is the line's right side and y runs down the line, so the
      // frame is created to the left of the line (a frame reaching right of it is cut at the body edge), a line
      // frame at its distance down the line and a character frame in the middle of its cell along the line.
      apply.push(...(p.paragraph?[`NextParagraph(${p.paragraph})`]:[]),...(p.offset?[`CursorRight(${p.offset})`]:[]),
        '%fp=GetPosition(1)',`%fx=%fp(${q('X方向位置')})`,`%fy=%fp(${q('Y方向位置')})`,`%fg=%fp(${q('ページ番号')})`,
        ...(vertical
          ?[`%fx=%fx-${f.width}`,...(p.anchor===3?['CursorRight(1)','%fp=GetPosition(1)',`%fy=(%fy+%fp(${q('Y方向位置')}))/2`]:[`%fy=%fy+${p.horizontal?.distance??0}`])]
          :p.anchor===3?['CursorRight(1)','%fp=GetPosition(1)',`%fx=(%fx+%fp(${q('X方向位置')}))/2`]:[`%fx=%fx+${p.horizontal?.distance??0}`]),
        emit(`frame.created.${i}.at`,'%fg & "/" & %fx & "/" & %fy'),
        `LayoutboxCreateMode(20,${f.border},${f.writingMode})`,'LayoutboxStart(%fg,%fx,%fy)',`LayoutboxEnd(%fx+${f.width},%fy+${f.height})`);
    } else apply.push(`LayoutboxCreateMode(20,${f.border},${f.writingMode})`,`LayoutboxStart(${p?.page??1},${f.left},${f.top})`,`LayoutboxEnd(${f.left+f.width},${f.top+f.height})`);
    apply.push('%frameId=CreateLayoutbox()',emit(`frame.created.${i}.id`,'%frameId'),
      // A new layout box opens in editing mode; type its text before naming it.
      `Insert(${q(f.text)})`,'LayoutboxEditMode(2)','SelectFrame()',`FrameName(${q(f.name)})`,...frameSettings(f,q),'CancelSelectFrame()');
  }
  const each=(base,group,keys,getter)=>[`%fr=${getter}()`,...keys.map((k,n)=>emit(base+group+'.'+n,`%fr(${q(k)})`))];
  function snapshot(stage){
    const out=[];
    for(const [i,f] of frames.entries()){
      const base=`frame.${stage}.${i}.`,extended=frameExtended(f);
      // CR-020: a picture has no frame text, layout or decoration; GetPicture gives its file and wrap pattern.
      if(isPicture(f)){out.push(`%phase=${q('picture-read-'+stage+'-'+(i+1))}`,'CancelMode()','CancelAllRange()','JumpStart()',`SelectFrameName(${q(f.name)})`,
        emit(base+'name','GetFrameName()'),emit(base+'id','GetFrameID()'),...each(base,'position',POSITION,'GetFramePosition'),...each(base,'alignment',ALIGNMENT_ALL,'GetFrameAlignment'),
        ...each(base,'picture',PICTURE,'GetPicture'),'CancelSelectFrame()');continue;}
      out.push(`%phase=${q('frame-read-'+stage+'-'+(i+1))}`,'CancelMode()','CancelAllRange()','JumpStart()',`SelectFrameName(${q(f.name)})`,
        emit(base+'name','GetFrameName()'),emit(base+'id','GetFrameID()'),
        ...each(base,'position',POSITION,'GetFramePosition'),
        ...each(base,'layout',LAYOUT,'GetFrameStyleLayout'),
        ...each(base,'alignment',extended?ALIGNMENT_ALL:ALIGNMENT,'GetFrameAlignment'),
        ...each(base,'decoration',DECORATION,'GetFrameDecoration'),
        ...(f.decoration?[...each(base,'line',LINE,'GetFrameDecorationLine'),...each(base,'corner',CORNER,'GetFrameDecorationCorner'),...each(base,'shadow',SHADOW,'GetFrameDecorationShadow'),emit(base+'backColor','GetFrameDecorationBackColor()')]:[]),
        // CR-040: the gradation's scalar values, and its stops joined with ";" (the arrays are absent without stops).
        ...(f.decoration?.background?.gradation?[...each(base,'gradation',GRADATION,'GetFrameDecorationBackGradation'),'%gp=""','%gc=""','foreach %gv in %fr','%gk=ForeachIndex()',
          `if %gk = ${q('追加位置')} then`,'foreach %gw in %gv','%gp=%gp & %gw & ";"','next','end if',`if %gk = ${q('追加色')} then`,'foreach %gw in %gv','%gc=%gc & %gw & ";"','next','end if','next',
          emit(base+'gradation.positions','%gp'),emit(base+'gradation.colors','%gc')]:[]),
        'LayoutboxEditMode(1)','SelectAll(1)','%ft=GetString(1)','%fn=0','foreach %fv in %ft','%fn=%fn+1',`%result.LinePrint(${q(base+'text.')} & %fn & "=" & %fv)`,'next',emit(base+'lines','%fn'),
        'CancelAllRange()','LayoutboxEditMode(2)','CancelSelectFrame()');
    }
    // The anchor mark of a line or character frame: GetString shows it as an extra space
    // just before the character the frame is anchored to (a line frame: the paragraph start).
    for(const [i,f] of frames.entries())if((f.placement?.anchor??1)!==1)
      out.push('CancelMode()','CancelAllRange()','JumpStart()',...(f.placement.paragraph?[`NextParagraph(${f.placement.paragraph})`]:[]),'RangeMode(3)','RangeStart()','RangeEnd(1,1)',
        '%ft=GetString(1)','%fs=""','foreach %fv in %ft','%fs=%fs & %fv','next',emit(`frame.${stage}.${i}.anchorText`,'%fs'));
    for(const [p,line] of frameBodyParagraphs(text).entries()){
      out.push('CancelMode()','CancelAllRange()','JumpStart()',...(p?[`NextParagraph(${p})`]:[]));
      // A character frame's anchor is an empty cursor slot just before its character
      // (CR-017): in such a paragraph an empty slot is skipped, and where is recorded.
      const slots=frames.some(f=>f.placement?.anchor===3&&f.placement.paragraph===p);
      // CR-020: the cursor crosses a character picture in a run of empty slots (11 for a 106mm
      // picture), so such a paragraph skips up to 64 empty slots and records how many.
      const runs=frames.some(f=>isPicture(f)&&f.placement?.anchor===3&&f.placement.paragraph===p);
      if(runs){for(let k=0;k<line.length;k++)out.push('%fc=GetCharacter()','if %fc = "" then','%fz=0','for %fy = 1 to 64','%fw=GetCharacter()','if %fw = "" then','CursorRight(1)','%fz=%fz+1','end if','next',
        emit(`frame.${stage}.bodySkip.${p}.${k}`,'%fz'),'%fc=GetCharacter()','end if',emit(`frame.${stage}.body.${p}.${k}`,'%fc'),'CursorRight(1)');continue;}
      for(let k=0;k<line.length;k++)out.push(...(slots?['%fc=GetCharacter()','if %fc = "" then',emit(`frame.${stage}.bodySkip.${p}.${k}`,'1'),'CursorRight(1)','%fc=GetCharacter()','end if',emit(`frame.${stage}.body.${p}.${k}`,'%fc')]:[emit(`frame.${stage}.body.${p}.${k}`,'GetCharacter()')]),'CursorRight(1)');
    }
    out.push('CancelMode()','CancelAllRange()','JumpStart()');
    return out;
  }
  return {apply,snapshot};
}

// The offset, among the characters other than spaces, of every character that has a space just before it.
const spacedOffsets=s=>{const out=new Set();let k=0;for(let j=0;j<s.length;j++){if(s[j]===' ')continue;if(j>0&&s[j-1]===' ')out.add(k);k++;}return [...out];};
// grid (CR-017): the observed character and line pitch (mm) of the document style. Ichitaro
// snaps frame edges to that grid, so a coarser grid than the default 40x40 one (3.75mm and
// 5.93mm) widens the size tolerance of that axis to one pitch.
export function verifyFrames(meta,{text,frames,grid=null,vertical=false}){
  frames=validateFrames(frames,text);
  const tolerance={x:Math.max(FRAME_TOLERANCE_MM,grid?.x>3.76?grid.x:0),y:Math.max(FRAME_TOLERANCE_MM,grid?.y>5.94?grid.y:0)};
  const differences=[],snapshots={},checks=[];
  // CR-018: where the margins (A4 portrait, with a grid) and the requested distance put the
  // edge of an aligned fixed frame or a line frame, beside where Ichitaro put it. Recorded only.
  const edges=(f,observed)=>{
    const p=f.placement;if(!p||!grid||grid.marginLeft===undefined)return null;const out={};
    const at=(edge,expected)=>{out[edge]={expectedMm:Math.round(expected*100)/100,observedMm:observed[edge],differenceMm:Math.round((observed[edge]-expected)*100)/100};};
    if(p.anchor===2&&p.horizontal?.align!==2)vertical?at('top',grid.marginTop+(p.horizontal?.distance??0)):at('left',grid.marginLeft+(p.horizontal?.distance??0));
    if(p.anchor===1){const m=p.fromMargin===1,h=p.horizontal,v=p.vertical;
      if(h?.distance!==undefined)at('left',h.align===1?(m?grid.marginLeft:0)+h.distance:210-(m?grid.marginRight:0)-h.distance-observed.width);
      if(v?.distance!==undefined)at('top',v.align===1?(m?grid.marginTop:0)+v.distance:297-(m?grid.marginBottom:0)-v.distance-observed.height);}
    return Object.keys(out).length?out:null;
  };
  const read=key=>{if(typeof meta[key]!=='string')throw new Error('Missing frame readback: '+key);return meta[key];};
  const num=key=>{const v=read(key);if(!/^-?\d+(?:\.\d+)?$/.test(v))throw new Error('Invalid frame number: '+key);return Number(v);};
  const group=(base,name,keys,numeric=true)=>Object.fromEntries(keys.map((k,n)=>[k,numeric&&!/色$/.test(k)?num(`${base}${name}.${n}`):read(`${base}${name}.${n}`)]));
  // CR-020: a picture's state and checks. Its size comes from the image (96 dpi) and its zoom,
  // within the tolerance; FrameAlignment values and the GetPicture values are exact.
  const pictureSnapshot=(f,i,stage)=>{
    const base=`frame.${stage}.${i}.`,p=f.placement,anchor=p?.anchor??1,w=f.wrap,fail=(field,expected,actual)=>differences.push({phase:stage,frame:f.name,field,expected,actual});
    const state={name:read(base+'name'),id:num(base+'id'),position:Object.fromEntries(['page','left','top','width','height'].map((k,n)=>[k,num(base+'position.'+n)])),
      alignment:group(base,'alignment',ALIGNMENT_ALL),picture:Object.fromEntries(['file','pattern','similar','avoidPattern'].map((k,n)=>[k,read(`${base}picture.${n}`)]))};
    if(anchor!==1)state.anchorText=read(base+'anchorText');
    if(state.name!==f.name)fail('name',f.name,state.name);
    if(state.position.page!==1)fail('page',1,state.position.page);
    const aligned=anchor===1&&(p?.horizontal||p?.vertical);
    for(const k of [...(anchor===1&&!aligned?['left','top']:[]),'width','height'])if(Math.abs(state.position[k]-f[k])>FRAME_TOLERANCE_MM)fail(k,`${f[k]}±${FRAME_TOLERANCE_MM}`,state.position[k]);
    const a=state.alignment,exact=(field,key,expected)=>{if(expected!==undefined&&a[key]!==expected)fail(field,expected,a[key]);};
    exact('anchor','基準位置',anchor);
    if(anchor===1&&p){exact('placement.horizontal.align','左右位置',p.horizontal?.align);exact('placement.horizontal.distance','左右距離',p.horizontal?.distance);
      exact('placement.vertical.align','上下位置',p.vertical?.align);exact('placement.vertical.distance','上下距離',p.vertical?.distance);exact('placement.fromMargin','固定枠ﾏｰｼﾞﾝ基準',p.fromMargin);}
    if(anchor===2){exact('placement.horizontal.align','左右位置',p.horizontal?.align??1);exact('placement.horizontal.distance','左右距離',p.horizontal?.distance);exact('placement.vertical.distance','上下距離',p.vertical?.distance);}
    if(anchor===3)exact('placement.basePosition','文字付き枠ﾍﾞｰｽ位置',p.basePosition);
    if(anchor!==1){const at=anchor===2?0:p.offset;if(!spacedOffsets(state.anchorText).includes(at))fail('placement.anchorOffset',`an anchor mark before character ${at} of paragraph ${p.paragraph}`,state.anchorText);}
    if(w){exact('wrap.mode','文字配置',w.mode);exact('wrap.gap','枠余白',w.gap);}
    const pattern=patternNumber(state.picture.pattern);
    if(pattern!==(w?.pattern??0))fail('wrap.pattern',w?.pattern??0,state.picture.pattern);
    if(state.picture.similar!==String(w?.similar??1))fail('wrap.similar',w?.similar??1,state.picture.similar);
    if(state.picture.avoidPattern!==String(w?.avoidPattern??1))fail('wrap.avoidPattern',w?.avoidPattern??1,state.picture.avoidPattern);
    const file=state.picture.file.split(/[\\/]/).pop();
    if(file!==pictureFileName(f))fail('image.file',pictureFileName(f),file);
    return state;
  };
  for(const stage of ['before-save','reopened']){
    snapshots[stage]=frames.map((f,i)=>{
      if(isPicture(f))return pictureSnapshot(f,i,stage);
      const base=`frame.${stage}.${i}.`,lines=num(base+'lines'),extended=frameExtended(f);
      if(!Number.isInteger(lines)||lines<1||lines>24)throw new Error('Invalid frame text line count');
      const state={name:read(base+'name'),id:num(base+'id'),
        position:Object.fromEntries(['page','left','top','width','height'].map((k,n)=>[k,num(base+'position.'+n)])),
        layout:Object.fromEntries(LAYOUT.map((k,n)=>[k,read(base+'layout.'+n)])),
        anchor:num(base+'alignment.0'),horizontal:num(base+'alignment.1'),border:num(base+'decoration.0'),background:num(base+'decoration.1'),
        text:Array.from({length:lines},(_,n)=>read(base+'text.'+(n+1))).join('')};
      if(extended)state.alignment=group(base,'alignment',ALIGNMENT_ALL);
      if(f.decoration)Object.assign(state,{line:group(base,'line',LINE),corner:group(base,'corner',CORNER),shadow:group(base,'shadow',SHADOW),backColor:read(base+'backColor')});
      if(f.decoration?.background?.gradation)state.gradation={...group(base,'gradation',GRADATION),追加位置:read(base+'gradation.positions'),追加色:read(base+'gradation.colors')};
      if((f.placement?.anchor??1)!==1)state.anchorText=read(base+'anchorText');
      const fail=(field,expected,actual)=>differences.push({phase:stage,frame:f.name,field,expected,actual});
      const p=f.placement,anchor=p?.anchor??1,aligned=anchor===1&&(p?.horizontal||p?.vertical);
      if(state.name!==f.name)fail('name',f.name,state.name);
      if(state.position.page!==(anchor===1?p?.page??1:state.position.page))fail('page',p?.page??1,state.position.page);
      // Aligned and anchored frames are placed by Ichitaro: their left and top are recorded, not asserted.
      for(const k of [...(aligned||anchor!==1?[]:['left','top']),'width','height']){const t=['left','width'].includes(k)?tolerance.x:tolerance.y;if(Math.abs(state.position[k]-f[k])>t)fail(k,`${f[k]}±${Math.round(t*100)/100}`,state.position[k]);}
      if(state.layout['文字組']!==String(f.writingMode))fail('writingMode',f.writingMode,state.layout['文字組']);
      if(state.anchor!==anchor)fail('anchor',anchor,state.anchor);
      if(state.border!==f.border)fail('border',f.border,state.border);
      if(state.text!==f.text)fail('text',f.text,state.text);
      const a=state.alignment,exact=(field,key,expected)=>{if(expected!==undefined&&a[key]!==expected)fail(field,expected,a[key]);};
      if(anchor===1&&p){
        exact('placement.horizontal.align','左右位置',p.horizontal?.align);exact('placement.horizontal.distance','左右距離',p.horizontal?.distance);
        exact('placement.vertical.align','上下位置',p.vertical?.align);exact('placement.vertical.distance','上下距離',p.vertical?.distance);
        exact('placement.fromMargin','固定枠ﾏｰｼﾞﾝ基準',p.fromMargin);
      }
      // CR-035 ④: in vertical writing 左右距離 is the distance down the line from the body top.
      const lineTolerance=vertical?VERTICAL_LINE_DISTANCE_TOLERANCE_MM:FRAME_TOLERANCE_MM;
      if(anchor===2&&Math.abs(a['左右距離']-(p.horizontal?.distance??0))>lineTolerance)fail('placement.horizontal.distance',`${p.horizontal?.distance??0}±${FRAME_TOLERANCE_MM}`,a['左右距離']);
      if(anchor===3)exact('placement.basePosition','文字付き枠ﾍﾞｰｽ位置',p.basePosition);
      if(anchor!==1){const at=anchor===2?0:p.offset;if(!spacedOffsets(state.anchorText).includes(at))fail('placement.anchorOffset',`an anchor mark before character ${at} of paragraph ${p.paragraph}`,state.anchorText);}
      if(f.wrap){exact('wrap.mode','文字配置',f.wrap.mode);exact('wrap.gap','枠余白',f.wrap.gap);exact('wrap.avoid','枠飾り',f.wrap.avoid);}
      const d=f.decoration;
      if(d){
        const at=(field,group,key,expected)=>{if(expected!==undefined&&state[group][key]!==expected)fail(field,expected,state[group][key]);};
        if(d.background?.color){if(state.background!==1)fail('decoration.background',1,state.background);if(state.backColor!==d.background.color)fail('decoration.background.color',d.background.color,state.backColor);}
        const g=d.background?.gradation;
        if(g){if(state.background!==2)fail('decoration.background',2,state.background);
          for(const [field,key] of [['kind','種類'],['centerX','中心X'],['centerY','中心Y'],['angle','角度'],['centerColor','中心色'],['endColor','終点色']])at(`decoration.background.gradation.${field}`,'gradation',key,g[field]);
          const joined=pick=>(g.stops??[]).map(s=>s[pick]+';').join('');
          at('decoration.background.gradation.stops.positions','gradation','追加位置',joined('position'));at('decoration.background.gradation.stops.colors','gradation','追加色',joined('color'));}
        at('decoration.shape','line','種類',d.shape);
        for(const [side,key] of [['top','線位置上'],['bottom','線位置下'],['left','線位置左'],['right','線位置右']])at(`decoration.line.${side}`,'line',key,d.line?.[side]);
        at('decoration.line.type','line','線種',d.line?.type);at('decoration.line.width','line','線幅',d.line?.width);at('decoration.line.color','line','線色',d.line?.color);
        if(d.line?.width!==undefined)at('decoration.line.widthUnit','line','線幅単位',1);
        at('decoration.corner.style','corner','面取方法',d.corner?.style);
        for(const [k,key] of [['topLeft','面取位置左上'],['topRight','面取位置右上'],['bottomLeft','面取位置左下'],['bottomRight','面取位置右下']])at(`decoration.corner.${k}`,'corner',key,d.corner?.[k]);
        at('decoration.corner.radius','corner','半径',d.corner?.radius);
        if(d.shadow){at('decoration.shadow','shadow','影設定',1);at('decoration.shadow.color','shadow','影色',d.shadow.color);at('decoration.shadow.dy','shadow','上下移動',d.shadow.dy);at('decoration.shadow.dx','shadow','左右移動',d.shadow.dx);}
      }
      return state;
    });
  }
  const paragraphs=frameBodyParagraphs(text);
  for(const stage of ['before-save','reopened'])for(const [p,line] of paragraphs.entries()){
    const actual=Array.from(line,(_,k)=>read(`frame.${stage}.body.${p}.${k}`)).join('');
    if(actual!==line)differences.push({phase:stage,field:`body.${p}`,expected:line,actual});
    // The skipped empty slots must be exactly the anchors of the character frames of this paragraph.
    const skipped=Array.from(line,(_,k)=>k).filter(k=>Number(meta[`frame.${stage}.bodySkip.${p}.${k}`])>0);
    const anchors=[...new Set(frames.filter(f=>f.placement?.anchor===3&&f.placement.paragraph===p).map(f=>f.placement.offset))].sort((a,b)=>a-b);
    if(JSON.stringify(skipped)!==JSON.stringify(anchors))differences.push({phase:stage,field:`body.${p}.anchorSlots`,expected:anchors,actual:skipped});
  }
  // Snapped geometry and every other observed frame value must survive reopen.
  for(const [i,f] of frames.entries()){
    const before=snapshots['before-save'][i],after=snapshots.reopened[i];
    for(const key of ['position','layout','anchor','horizontal','border','background','text','alignment','line','corner','shadow','backColor','gradation','anchorText','picture'])
      if(JSON.stringify(before[key])!==JSON.stringify(after[key]))differences.push({phase:'reopened',frame:f.name,field:key,expected:before[key],actual:after[key]});
    checks.push({frame:f.name,requested:{left:f.left,top:f.top,width:f.width,height:f.height},observed:before.position,
      snapMm:Object.fromEntries(['left','top','width','height'].filter(k=>f[k]!==undefined).map(k=>[k,Math.round((before.position[k]-f[k])*100)/100])),
      ...(f.placement?{placement:f.placement,alignment:before.alignment}:{}),
      // CR-020: the generated image, the zoom that brought it to its size, and what GetPicture read.
      ...(isPicture(f)?{kind:'picture',image:{...f.image,file:pictureFileName(f)},zoomPercent:pictureZoom(f.image,f.width,f.height),picture:before.picture}:{}),...(f.wrap?{wrap:f.wrap}:{}),...(f.decoration?{decoration:f.decoration}:{}),
      // BringFrame has no getter: the requested layer is recorded, not verified.
      ...(f.layer!==undefined?{layer:{requested:f.layer,verified:false,reason:'no getter for the front/back order (BringFrame)'}}:{}),
      ...(tolerance.x!==FRAME_TOLERANCE_MM||tolerance.y!==FRAME_TOLERANCE_MM?{toleranceMm:tolerance}:{}),
      ...(edges(f,before.position)?{edges:edges(f,before.position)}:{}),
      passed:!differences.some(d=>d.frame===f.name)});
  }
  const extended=frames.some(frameExtended),pictures=frames.some(isPicture);
  return {snapshots,differences,proof:{version:pictures?3:extended?2:1,frames,checks,passed:!differences.length,reopened:!differences.some(d=>d.phase==='reopened'),
    bodyCharactersVerified:true,scope:extended?'Each named layout frame: name, page, size, text direction, anchor, frame text, the GetFrameAlignment values (placement and wrap), decoration getters when requested and, for line and character frames, the anchor mark in the paragraph, before save and after reopen; every body character read with GetCharacter':'Each named fixed layout frame on page 1: name, page, position and size, text direction, fixed anchor, border flag and exact frame text before save and after reopen; every body character read with GetCharacter',
    limitations:[`Ichitaro snaps frame edges to the layout grid; requested geometry is asserted within ${FRAME_TOLERANCE_MM}mm and the observed values must be identical after reopen`,
      'Frames are created and selected by name; a count of all frames in the document is not read back',
      ...(extended?['CR-017: a fixed frame with horizontal or vertical placement and a line or character frame are positioned by Ichitaro; their left and top are recorded, not asserted (a line frame\'s distance from the body left within the tolerance). The front/back order (layer, BringFrame) has no getter and is recorded, not verified. Frame style (FrameStyleLayout, FrameStyleMargin) is not set.']:['Fixed anchor only; line/character anchored frames, decoration details, background, frame font and wrapping are not set or verified']),
      ...(pictures?['CR-020: a picture is a generated BMP or PNG inserted with InsertPicture (96 dpi: pixels x 25.4 / 96 mm) and zoomed in whole percent to its size; its size is asserted within the tolerance, its FrameAlignment and GetPicture values exactly. The picture content is not read back (the page images of CR-023 show it).']:[]),
      'Frame text is one short line read with GetString; character formatting inside the frame is not verified',
      'GetString shows an extra space in the body where a frame is placed; body identity is proven per character with GetCharacter and the GetString comparison ignores spaces (body paragraphs contain none)']}};
}
