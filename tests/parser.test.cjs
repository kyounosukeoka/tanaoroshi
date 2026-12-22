const assert=require('node:assert/strict'),{parse}=require('../parser.js');
const a=parse("V3-F2021 Duplo\nドラムギヤ／B4\nDRUM GEAR B4\n1 Q'ty\nC2831150 JP 042021",[{zone:'upper',value:'V3-F2021'},{zone:'lower',value:'C2831150'}]);
assert.equal(a.fields.part,'V3-F2021');assert.equal(a.fields.name,'ドラムギヤ／B4');assert.equal(a.fields.lot,'C2831150');assert.equal(a.fields.dateCode,'042021');assert.equal(a.fields.packageQty,'1');assert.equal(a.fields.actualQty,'');
const b=parse('A1-B002\n部品\n2 Q\'ty',[{zone:'upper',value:'A1-B003'}]);assert.equal(b.fields.part,'A1-B003');assert(b.warnings.some(x=>x.includes('一致しません')));
const c=parse('');assert.equal(c.fields.part,'');assert.equal(c.fields.packageQty,'');assert(c.warnings.length>=2);
console.log('Parser tests: passed');
