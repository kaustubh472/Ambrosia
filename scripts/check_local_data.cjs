const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {createRequire}=require('node:module');
const root=path.resolve(__dirname,'..'),cache=new Map();
function load(relative){
 const full=path.resolve(root,relative);if(cache.has(full))return cache.get(full).exports;
 const module={exports:{}};cache.set(full,module);
 const native=createRequire(full);
 const requireLocal=name=>{
  if(name.startsWith('.')){
   const p=path.resolve(path.dirname(full),name);
   for(const ext of ['.ts','.tsx'])if(fs.existsSync(p+ext))return load(p+ext);
  }
  return native(name);
 };
 const code=ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',code)(requireLocal,module,module.exports);
 return module.exports;
}
const seed=JSON.parse(fs.readFileSync(path.join(root,'src/data/inventory.json'),'utf8'));
const {getMeasurement,dimensionExpression}=load('src/lib/measurements.ts');
assert.deepEqual(getMeasurement(3,81).terms,[5.30,10.25,22.40]);
assert.equal(getMeasurement(5,81),undefined);
assert.equal(getMeasurement(1,81),undefined);
assert.equal(getMeasurement(3,12),getMeasurement(3,17));
assert.notEqual(getMeasurement(3,17),getMeasurement(3,18));
assert.equal(getMeasurement(3,130).expression,'(8.20 + 12.00) / 2 x 12.00');
assert.equal(dimensionExpression(getMeasurement(3,82),'ft'),'(52.82 + 63.16) / 2 x 32.81');
const records=JSON.parse(fs.readFileSync(path.join(root,'src/data/measurements-reviewed.json'),'utf8'));
const identities=new Set();
for(const r of records){
 assert.equal(r.unit,'m');assert.equal(r.review,'source-checked');
 assert.ok(fs.existsSync(path.join(root,'public',r.sourceImage)));
 for(const n of r.plotNumbers){const id=`${r.sector}-${n}`;assert.ok(!identities.has(id));identities.add(id)}
 const area=r.terms.length===3?(r.terms[0]+r.terms[1])/2*r.terms[2]:r.terms[0]*r.terms[1];
 if(r.rangeText==='84'){assert.equal(r.printedAreaSqM,237.27);assert.equal(r.formulaNeedsReview,true);assert.equal(r.formulaAreaDifferenceSqM,-.02)}else assert.ok(Math.abs(area-r.printedAreaSqM)<.011,`Printed area mismatch ${r.rangeText}`);
}
assert.equal(identities.size,133);
const saved={plots:[{...seed.find(p=>p.id==='3-81'),area:2000,rate:650,status:'token_taken'},{...seed.find(p=>p.id==='5-906'),area:623485,status:'sold'}],bookings:[{id:'keep',plotId:'3-81',customer:'Existing customer'}],role:'admin',activeSector:3};
global.localStorage={getItem:()=>JSON.stringify(saved)};
const {loadData}=load('src/lib/localStore.ts');const data=loadData();
assert.equal(data.plots.length,362);assert.equal(data.activeSector,3);
assert.deepEqual([1,2,3,4,5].map(s=>data.plots.filter(p=>p.sector===s).length),[12,8,7,20,315]);
assert.equal(data.plots.find(p=>p.id==='3-81').area,2000);assert.equal(data.plots.find(p=>p.id==='3-81').rate,650);
assert.equal(data.plots.find(p=>p.id==='3-81').polygon??null,null);
assert.equal(data.plots.find(p=>p.id==='5-906').area,null);assert.equal(data.plots.find(p=>p.id==='5-906').status,'sold');
assert.equal(data.bookings[0].customer,'Existing customer');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{MeasurementDetails}=load('src/components/MeasurementDetails.tsx');
const markup=renderToStaticMarkup(React.createElement(MeasurementDetails,{plot:seed.find(p=>p.id==='3-81')}));
assert.ok(markup.includes('(5.30 + 10.25) / 2 x 22.40'));assert.ok(markup.includes('1,874.66'));assert.ok(markup.includes('+0.66'));
assert.ok(!markup.includes('1,874.00'));
const missing=renderToStaticMarkup(React.createElement(MeasurementDetails,{plot:seed.find(p=>p.id==='5-4')}));
assert.equal(missing,'','Plots without a source-checked measurement should not show an empty dimensions card');
const audit=JSON.parse(fs.readFileSync(path.join(root,'public/inventory-reconciliation.json'),'utf8'));
assert.equal(audit.length,362);assert.equal(audit.filter(r=>r.measurementReview==='source-checked').length,7);
assert.equal(audit.filter(r=>r.mapping==='source-matched').length,315);
assert.equal(audit.filter(r=>r.mapping==='pending').length,47);
console.log('PASS: sector isolation, 133 checked measurements, repaired formulas, conversions, rendered dimension/area differences, all-sector audit, saved booking/rate migration');
