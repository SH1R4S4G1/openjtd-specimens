import test from 'node:test';
import assert from 'node:assert/strict';
import {paragraphMacro,paragraphDecorationCommand,validateParagraphTargets,validateParagraphOperations,verifyParagraphReadback,PARAGRAPH_KEYS} from '../src/paragraphs.mjs';
const text='前段落\n対象段落\n後段落',targets=[{id:'middle',index:2,expected:'対象段落'}];
test('paragraph color and fill use separate arguments, reject unsafe values, and clear both visual components',()=>{
 const make=(attribute,value)=>({target:'middle',attribute,mode:'set',value});
 for(const value of ['R256G0B0','R01G0B0','r1g2b3','R1G2B3"\nend','red',1])assert.throws(()=>validateParagraphOperations([make('decorationColor',value)],targets));
 for(const value of [-1,108,1.5,'25',NaN])assert.throws(()=>validateParagraphOperations([make('decorationFill',value)],targets));
 for(const value of [0,25,100,101,107])assert.equal(validateParagraphOperations([make('decorationFill',value)],targets)[0].value,value);
 const color=make('decorationColor','R255G0B0');validateParagraphOperations([color],targets);
 assert.equal(paragraphDecorationCommand(color,JSON.stringify),'ParagraphDecoration(1,1,1,1,1,1,"R255G0B0",2,0,"R170G170B170",2,0,"R0G0B0",0,0,0,0)');
 assert.equal(paragraphDecorationCommand(make('decorationFill',107),JSON.stringify),'ParagraphDecoration(1,1,1,1,1,1,"R0G0B0",2,0,"R170G170B170",2,107,"R0G0B0",0,0,0,0)');
 assert.equal(paragraphDecorationCommand({attribute:'decorationFill',mode:'clear'},JSON.stringify),'ParagraphDecoration(0,1,1,1,1,1,"R0G0B0",2,0,"R170G170B170",2,0,"R0G0B0",0,0,0,0)');
 assert.throws(()=>validateParagraphOperations([color,make('decorationFill',25)],targets),/single-attribute/);
});
test('getter-less paragraph decoration never becomes verified from unchanged paragraph getters',()=>{
 const operations=[{target:'middle',attribute:'decorationLine',mode:'set',value:3},{target:'middle',attribute:'decorationLine',mode:'clear'}];
 const macro=paragraphMacro({text,targets,operations,q:JSON.stringify}).apply.join('\n');
 assert.match(macro,/ParagraphDecoration\(0,/);assert.doesNotMatch(macro,/CancelParagraphDecoration/);
 assert.throws(()=>validateParagraphOperations([{...operations[0],value:1.5}],targets));
 assert.throws(()=>validateParagraphOperations([{...operations[0],unit:1}],targets));
 const meta={};for(const phase of ['initial','step-1','step-2','before-save','reopened'])for(let p=1;p<=3;p++){
  const prefix=`paragraph.${phase}.${p}.`,line=text.split('\n')[p-1];
  for(let k=0;k<23;k++)meta[prefix+'field.'+k]='';
  meta[prefix+'textCount']='1';meta[prefix+'text.1']=line;
  for(const [k,c] of [...line].entries()){meta[prefix+'char.'+k]=c;meta[prefix+'charType.'+k]='21';}
 }
 const result=verifyParagraphReadback(meta,{text,targets,operations});
 assert.deepEqual(result.differences,[]);assert.equal(result.proof.passed,false);
 assert.equal(result.proof.reviewRequired,true);assert.equal(result.proof.decorationVerified,false);
 assert.ok(verifyParagraphReadback({...meta,'paragraph.reopened.1.field.0':'2'},{text,targets,operations}).differences.length);
});
test('paragraph targets use paragraph identity and reject wrong text, aliases and mixed attributes',()=>{
 assert.deepEqual(validateParagraphTargets(targets,text),targets);
 assert.throws(()=>validateParagraphTargets([{...targets[0],expected:'別'}],text));
 assert.throws(()=>validateParagraphTargets([...targets,{...targets[0],id:'other'}],text));
 assert.throws(()=>validateParagraphOperations([{target:'middle',attribute:'alignment',mode:'clear'}],targets));
 // Numeric attributes with exact getters may be combined; tabs and decoration stay isolated.
 assert.equal(validateParagraphOperations([{target:'middle',attribute:'alignment',mode:'set',value:2},{target:'middle',attribute:'indentStart',mode:'set',value:5,unit:1}],targets).length,2);
 assert.equal(validateParagraphOperations([{target:'middle',attribute:'alignment',mode:'set',value:2},{target:'middle',attribute:'tabs',mode:'set',value:[5],unit:1}],targets).length,2);
 assert.throws(()=>validateParagraphOperations([{target:'middle',attribute:'alignment',mode:'set',value:2},{target:'middle',attribute:'decorationLine',mode:'set',value:1}],targets),/single-attribute/);
 assert.deepEqual(validateParagraphOperations([{target:'middle',attribute:'indent',mode:'set',value:{start:2,firstStart:1},unit:101}],targets)[0].value,{start:2,firstStart:1});
 for(const value of [{},{start:-1},{firstEnd:1},{start:11},{unknown:1}])assert.throws(()=>validateParagraphOperations([{target:'middle',attribute:'indent',mode:'set',value,unit:1}],targets));
 assert.throws(()=>validateParagraphOperations([{target:'middle',attribute:'paragraphSpacing',mode:'set',value:{before:5},unit:101}],targets),/invalid unit/);
});
test('paragraph macros control indent linkage and explicitly protect unrelated clear groups',()=>{
 const operations=[{target:'middle',attribute:'indentStart',mode:'set',value:5,unit:1},{target:'middle',attribute:'indentStart',mode:'clear'}];
 const m=paragraphMacro({text,targets,operations,q:JSON.stringify}).apply.join('\n');
 assert.match(m,/NextParagraph\(1\)/);assert.match(m,/RangeMode\(3\)/);
 assert.match(m,/ParagraphAttribute\(,,5,0,0,0,1\)/);
 assert.match(m,/CancelParagraphAttribute\(false,false,true,false,false,false,false,false,false,false,false,false,false\)/);
});
test('paragraph proof requires exact target values, unset status, text and every outside paragraph',()=>{
 const operations=[{target:'middle',attribute:'alignment',mode:'set',value:2},{target:'middle',attribute:'alignment',mode:'set',value:3},{target:'middle',attribute:'alignment',mode:'clear'}];
 const meta={};for(const [phase,value] of [['initial',''],['step-1','2'],['step-2','3'],['step-3',''],['before-save',''],['reopened','']])for(let p=1;p<=3;p++){
  const base=`paragraph.${phase}.${p}.`;for(let k=0;k<PARAGRAPH_KEYS.length;k++)meta[base+'field.'+k]=p===2&&k===0?value:'';
  for(const [k,c] of [...text.split('\n')[p-1]].entries()){meta[base+'char.'+k]=c;meta[base+'charType.'+k]='21';}
  meta[base+'textCount']='1';meta[base+'text.1']=text.split('\n')[p-1];
 }
 assert.equal(verifyParagraphReadback(meta,{text,targets,operations}).proof.passed,true);
 for(const [key,value] of [['paragraph.step-1.1.field.0','2'],['paragraph.step-2.2.field.0','2'],['paragraph.step-3.2.field.0','0'],['paragraph.reopened.2.text.1','別'],['paragraph.initial.3.field.1','0']])assert.equal(verifyParagraphReadback({...meta,[key]:value},{text,targets,operations}).proof.passed,false,key);
 const missing={...meta};delete missing['paragraph.reopened.1.field.0'];assert.throws(()=>verifyParagraphReadback(missing,{text,targets,operations}),/missing/);
});

test('tab positions require ordered arrays and a space cannot substitute for a verified tab',()=>{
 const text='前\n甲\t乙\n後',targets=[{id:'middle',index:2,expected:'甲\t乙'}],operations=[{target:'middle',attribute:'tabs',mode:'set',value:[5,10],unit:1}];
 assert.throws(()=>validateParagraphOperations([{...operations[0],value:[10,5]}],targets));
 const macro=paragraphMacro({text,targets,operations,q:JSON.stringify}).apply.join('\n');assert.match(macro,/\{5,10\},1,,\{1,1\}/);
 const meta={};for(const stage of ['initial','step-1','before-save','reopened'])for(let p=1;p<=3;p++){
  const prefix=`paragraph.${stage}.${p}.`,line=text.split('\n')[p-1];
  for(let k=0;k<23;k++)meta[prefix+'field.'+k]=stage!=='initial'&&p===2?(k===19?'[5,10]':k===20?'1':''):'';
  meta[prefix+'textCount']='1';meta[prefix+'text.1']=line.replaceAll('\t',' ');
  for(const [k,c] of [...line].entries()){meta[prefix+'char.'+k]=c==='\t'?' ':c;meta[prefix+'charType.'+k]=c==='\t'?'9':'21';}
 }
 assert.equal(verifyParagraphReadback(meta,{text,targets,operations}).proof.passed,true);
 for(const [key,value] of [['paragraph.step-1.2.field.19','[5,11]'],['paragraph.reopened.2.charType.1','20']])assert.equal(verifyParagraphReadback({...meta,[key]:value},{text,targets,operations}).proof.passed,false);
});

test('CR-007: a paragraph rewrapped by later columns is unchanged; a changed attribute, character or text is named', () => {
  // As pm1-col3 (openjtd-pagemark-r1): alignment on paragraph 1, then three columns
  // rewrap every paragraph into two physical lines before save and after reopening.
  const text = '段組みと見出しの確かめの一つ目です。\n二つ目の段落もここに書きます。\n三つ目の段落で終わります。';
  const targets = [{ id: 'paragraph-0', index: 1, expected: '段組みと見出しの確かめの一つ目です。' }];
  const operations = [{ target: 'paragraph-0', attribute: 'alignment', mode: 'set', value: 1 }];
  const lines = text.split('\n'), meta = {};
  for (const phase of ['initial', 'step-1', 'before-save', 'reopened']) for (let p = 1; p <= 3; p++) {
    const prefix = `paragraph.${phase}.${p}.`, line = lines[p - 1];
    for (let k = 0; k < 23; k++) meta[prefix + 'field.' + k] = phase !== 'initial' && p === 1 && k === 0 ? '1' : '';
    for (const [k, c] of [...line].entries()) { meta[prefix + 'char.' + k] = c; meta[prefix + 'charType.' + k] = '21'; }
    const physical = ['before-save', 'reopened'].includes(phase) ? [line.slice(0, 11), line.slice(11)] : [line];
    meta[prefix + 'textCount'] = String(physical.length);
    physical.forEach((part, j) => { meta[prefix + 'text.' + (j + 1)] = part; });
  }
  const result = verifyParagraphReadback(meta, { text, targets, operations });
  assert.deepEqual(result.differences, []);
  assert.deepEqual([result.proof.passed, result.proof.reopened], [true, true]);
  assert.deepEqual(result.snapshots.reopened[1].textLines, ['二つ目の段落もここに書', 'きます。']); // kept as evidence
  // What did change is named per paragraph and field, not as the whole snapshot.
  const fields = changes => verifyParagraphReadback({ ...meta, ...changes }, { text, targets, operations }).differences.map(d => `${d.phase}:${d.field}`);
  assert.deepEqual(fields({ 'paragraph.reopened.2.field.0': '2' }), ['reopened:paragraph.2.attributes']);
  assert.deepEqual(fields({ 'paragraph.before-save.3.charType.0': '20' }), ['before-save:paragraph.3.characters']);
  assert.deepEqual(fields({ 'paragraph.reopened.1.text.2': '一つ目でした。' }), ['reopened:paragraph.1.text', 'reopened:paragraph.1.text']);
  const attributes = verifyParagraphReadback({ ...meta, 'paragraph.reopened.2.field.0': '2' }, { text, targets, operations }).differences[0];
  assert.deepEqual([attributes.expected[0], attributes.actual[0]], [null, 2]);
});

test('CR-022: line spacing and base position validate, write their own slots and verify exactly (行合計 recorded, not asserted)',()=>{
 const set=(attribute,fields)=>({target:'middle',attribute,mode:'set',...fields});
 for(const op of [set('lineSpacing',{value:3}),set('lineSpacing',{value:100,amount:8,unit:1}),set('lineSpacing',{value:100,amount:150,unit:100}),set('lineSpacing',{value:100,amount:8,unit:1,basis:2}),set('basePosition',{value:3})])
  assert.equal(validateParagraphOperations([op],targets).length,1,JSON.stringify(op));
 for(const op of [set('lineSpacing',{value:8}),set('lineSpacing',{value:3,amount:2}),set('lineSpacing',{value:100,unit:1}),set('lineSpacing',{value:100,amount:101,unit:1}),set('lineSpacing',{value:100,amount:201,unit:100}),
  set('lineSpacing',{value:100,amount:-1,unit:1}),set('lineSpacing',{value:100,amount:150,unit:100,basis:2}),set('lineSpacing',{value:100,amount:8,unit:1,basis:1}),set('basePosition',{value:0}),set('basePosition',{value:2,unit:1}),set('alignment',{value:2,amount:1})])
  assert.throws(()=>validateParagraphOperations([op],targets),undefined,JSON.stringify(op));
 const macro=operations=>paragraphMacro({text,targets,operations,q:JSON.stringify}).apply.filter(line=>/^(ParagraphAttribute|LineSpacing|CancelParagraphAttribute)\(/.test(line));
 assert.deepEqual(macro([set('lineSpacing',{value:3})]),['ParagraphAttribute(,,,,,,,3)']);
 assert.deepEqual(macro([set('lineSpacing',{value:100,amount:8.5,unit:1})]),['ParagraphAttribute(,,,,,,,100,8.5,1)']);
 assert.deepEqual(macro([set('lineSpacing',{value:100,amount:8,unit:1,basis:2})]),['LineSpacing(8,8,2)']);
 assert.deepEqual(macro([set('basePosition',{value:2})]),['ParagraphAttribute(,,,,,,,,,,,,,2)']);
 assert.deepEqual(macro([set('lineSpacing',{value:7}),{target:'middle',attribute:'lineSpacing',mode:'clear'}]),['ParagraphAttribute(,,,,,,,7)','CancelParagraphAttribute(false,false,false,true,false,false,false,false,false,false,false,false,false)']);
 // GetLineSpacing is read only when a line spacing operation is present, so earlier macros are unchanged.
 assert.equal(paragraphMacro({text,targets,operations:[set('basePosition',{value:2})],q:JSON.stringify}).apply.some(line=>line.includes('GetLineSpacing')),false);
 assert.ok(paragraphMacro({text,targets,operations:[set('lineSpacing',{value:3})],q:JSON.stringify}).apply.some(line=>line.includes('GetLineSpacing()')));
 // Synthetic readback: slots 7..9 and 13 of paragraph 2, GetLineSpacing for every paragraph.
 const readback=(operations,slots,pitch)=>{const meta={};for(const phase of ['initial','step-1','before-save','reopened'])for(let p=1;p<=3;p++){
  const base=`paragraph.${phase}.${p}.`,line=text.split('\n')[p-1];
  for(let k=0;k<PARAGRAPH_KEYS.length;k++)meta[base+'field.'+k]=phase!=='initial'&&p===2&&Object.hasOwn(slots,k)?String(slots[k]):'';
  for(const [k,c] of [...line].entries()){meta[base+'char.'+k]=c;meta[base+'charType.'+k]='21';}
  meta[base+'textCount']='1';meta[base+'text.1']=line;
  if(operations.some(op=>op.attribute==='lineSpacing'))meta[base+'lineSpacingMm']=phase!=='initial'&&p===2?String(pitch):'5.92';
 }return meta;};
 const half=[set('lineSpacing',{value:3})];
 assert.deepEqual(verifyParagraphReadback(readback(half,{7:3},2.96),{text,targets,operations:half}).differences,[]);
 assert.ok(verifyParagraphReadback(readback(half,{7:3,8:0,9:1},2.96),{text,targets,operations:half}).differences.length,'a fixed type has no amount');
 const free=[set('lineSpacing',{value:100,amount:8,unit:1})];
 assert.equal(verifyParagraphReadback(readback(free,{7:100,8:8,9:1},8),{text,targets,operations:free}).proof.passed,true);
 assert.equal(verifyParagraphReadback(readback(free,{7:100,8:8.5,9:1},8.5),{text,targets,operations:free}).proof.passed,false);
 const changed=readback(free,{7:100,8:8,9:1},8);changed['paragraph.reopened.2.lineSpacingMm']='8.1';
 assert.equal(verifyParagraphReadback(changed,{text,targets,operations:free}).proof.passed,false,'GetLineSpacing must survive reopen');
 const total=[set('lineSpacing',{value:100,amount:8,unit:1,basis:2})];
 const result=verifyParagraphReadback(readback(total,{7:100,8:4.3,9:1},4.3),{text,targets,operations:total});
 assert.equal(result.proof.passed,true);assert.deepEqual(result.proof.checks[0].derived,{field:'改行幅',requestedTotalMm:8,storedPerLineMm:4.3});
 assert.equal(result.proof.checks[0].strength,'exact-type-and-unit-derived-amount-recorded');
 assert.equal(verifyParagraphReadback(readback(total,{7:100,8:4.3,9:100},4.3),{text,targets,operations:total}).proof.passed,false,'the unit is still asserted');
 const base=[set('basePosition',{value:3})];
 assert.equal(verifyParagraphReadback(readback(base,{13:3}),{text,targets,operations:base}).proof.passed,true);
 assert.equal(verifyParagraphReadback(readback(base,{13:2}),{text,targets,operations:base}).proof.passed,false);
});

test('CR-033: the paragraph character size is set-only 3..72pt, writes slot 18 alone and verifies it exactly with the other slots unset',()=>{
 const set=fields=>({target:'middle',attribute:'characterSize',mode:'set',...fields});
 for(const op of [set({value:8}),set({value:3}),set({value:72}),set({value:10.5})])assert.equal(validateParagraphOperations([op],targets).length,1,JSON.stringify(op));
 for(const op of [set({value:2.9}),set({value:72.1}),set({value:8.25}),set({value:8,unit:3}),{target:'middle',attribute:'characterSize',mode:'clear'}])assert.throws(()=>validateParagraphOperations([op],targets),undefined,JSON.stringify(op));
 const macro=paragraphMacro({text,targets,operations:[set({value:8})],q:JSON.stringify}).apply.filter(line=>line.startsWith('ParagraphAttribute('));
 assert.deepEqual(macro,['ParagraphAttribute(,,,,,,,,,,,,,,,,,,8)']);
 // It combines with the other exact attributes in one trial (CR-022's line spacing, for instance).
 assert.equal(validateParagraphOperations([set({value:8}),{target:'middle',attribute:'lineSpacing',mode:'set',value:3}],targets).length,2);
 const readback=(slots,changed={})=>{const meta={};for(const phase of ['initial','step-1','before-save','reopened'])for(let p=1;p<=3;p++){
  const base=`paragraph.${phase}.${p}.`,line=text.split('\n')[p-1];
  for(let k=0;k<PARAGRAPH_KEYS.length;k++)meta[base+'field.'+k]=phase!=='initial'&&p===2&&Object.hasOwn(slots,k)?String(slots[k]):'';
  for(const [k,c] of [...line].entries()){meta[base+'char.'+k]=c;meta[base+'charType.'+k]='21';}
  meta[base+'textCount']='1';meta[base+'text.1']=line;
 }Object.assign(meta,changed);return meta;};
 const operations=[set({value:8})];
 assert.deepEqual(verifyParagraphReadback(readback({18:8}),{text,targets,operations}).differences,[]);
 assert.ok(verifyParagraphReadback(readback({18:14}),{text,targets,operations}).differences.some(d=>d.field==='paragraph.2.段落文字ｻｲｽﾞ'));
 assert.ok(verifyParagraphReadback(readback({18:8},{'paragraph.reopened.2.field.18':''}),{text,targets,operations}).differences.some(d=>d.phase==='reopened'));
});

test('CR-030: tab kinds go to the 23rd argument, one per position; omitted, every tab stays left as before',()=>{
 const tabs=fields=>({target:'middle',attribute:'tabs',mode:'set',value:[20,40],unit:1,...fields});
 const macro=op=>paragraphMacro({text,targets,operations:[op],q:JSON.stringify}).apply.filter(line=>line.startsWith('ParagraphAttribute('));
 assert.deepEqual(macro(tabs({})),['ParagraphAttribute(,,,,,,,,,,,,,,,,,,,{20,40},1,,{1,1})']);
 assert.deepEqual(macro(tabs({kinds:[3,4]})),['ParagraphAttribute(,,,,,,,,,,,,,,,,,,,{20,40},1,,{3,4})']);
 for(const op of [tabs({kinds:[3]}),tabs({kinds:[5,1]}),tabs({kinds:[0,1]}),{target:'middle',attribute:'alignment',mode:'set',value:1,kinds:[1]}])assert.throws(()=>validateParagraphOperations([op],targets),undefined,JSON.stringify(op));
});
