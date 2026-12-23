const assert=require('node:assert/strict'),{parse}=require('../parser.js');
const a=parse("V3-F2021 Duplo\nドラムギヤ／B4\nDRUM GEAR B4\n1 Q'ty\nC2831150 JP 042021",[{zone:'upper',value:'V3-F2021'},{zone:'lower',value:'C2831150'}]);
assert.equal(a.fields.part,'V3-F2021');assert.equal(a.fields.name,'DRUM GEAR B4');assert.equal(a.fields.lot,'C2831150');assert.equal(a.fields.dateCode,'042021');assert.equal(a.fields.packageQty,'1');assert.equal(a.fields.actualQty,'');
const b=parse('A1-B002\n部品\n2 Q\'ty',[{zone:'upper',value:'A1-B003'}]);assert.equal(b.fields.part,'A1-B003');assert(b.warnings.some(x=>x.includes('一致しません')));
const c=parse('');assert.equal(c.fields.part,'');assert.equal(c.fields.packageQty,'');assert(c.warnings.length>=2);
console.log('Parser tests: passed');
const word=(block,text,height,confidence=93)=>['5','1',block,'1','1','1','10',block*100,Math.max(50,text.length*18),height,confidence,text].join('\t');
const tsv=[word(1,'Duplo',95),word(2,'補助部品',25),word(3,'V3-F2021',88),word(4,'ドラムギヤ／B4',52),word(5,'DRUM GEAR B4',37),word(6,'1 Q\'ty',75),word(7,'C2831150 JP 042021',23)].join('\n');
const d=parse('',[{zone:'upper',value:'V3-F2021'},{zone:'lower',value:'1'}],tsv);
assert.equal(d.fields.name,'DRUM GEAR B4');
assert.equal(d.fields.english,'DRUM GEAR B4');
assert.equal(d.fields.lot,'C2831150');
assert.equal(d.fields.packageQty,'1');
assert.equal(d.nameCandidates[0].height,37);assert(d.nameCandidates.every(n=>n.language==='en'));
const e=parse('',[{zone:'lower',value:'1'}],[word(1,'buplo',260),word(2,'ドラムギャ／B4',66,78),word(3,'DRUM GEAR B4',54)].join('\n'));
assert.equal(e.fields.name,'DRUM GEAR B4');assert.equal(e.fields.lot,'');
console.log('Font-size ranking, fuzzy logo and short barcode tests: passed');

const f=parse('A1-B002\nドラムギヤ／B4\n1 Q\'ty');assert.equal(f.fields.name,'');assert.equal(f.fields.english,'');assert.equal(f.nameCandidates.length,0);console.log('English-only name tests: passed');
