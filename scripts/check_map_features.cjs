const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),path=require('node:path');
const filename=path.resolve(__dirname,'../src/lib/mapFeatures.ts');
const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
const m={exports:{}};new Function('require','module','exports',code)(require('node:module').createRequire(filename),m,m.exports);
const {toProject,parcelFeature,projectLayers}=m.exports;
const config=require('../src/data/map-config.json'),boundaries=require('../src/data/boundaries.json');
assert.deepEqual(toProject([config.height,0]),[projectLayers.height-config.cropPdfPoints[1],config.cropPdfPoints[0]]);
let count=0;
for(const [number,b] of Object.entries(boundaries)){
 const plot={id:`5-${number}`,number:Number(number),sector:5,area:null,status:'unverified',polygon:b.polygon};
 const snapshot=JSON.stringify(plot),f=parcelFeature(plot);
 assert.equal(f.plot,plot);assert.equal(JSON.stringify(plot),snapshot,'Rendering must not change saved crop geometry');
 for(let i=0;i<f.boundary.length;i++){
  const [y,x]=f.boundary[i];assert.ok(x>=0&&x<=projectLayers.width&&y>=0&&y<=projectLayers.height);
  assert.ok(Math.abs((projectLayers.height-y-config.cropPdfPoints[1])*config.scale-(config.height-b.polygon[i][0]))<1e-8);
  assert.ok(Math.abs((x-config.cropPdfPoints[0])*config.scale-b.polygon[i][1])<1e-8);
 }
 count++;
}
assert.equal(count,901);assert.ok(projectLayers.roadPath.startsWith('M'));
assert.ok(projectLayers.labels.some(l=>l.kind==='road'&&l.needsReview));
for(const l of projectLayers.labels)assert.ok(l.x>=0&&l.x<=projectLayers.width&&l.y>=0&&l.y<=projectLayers.height);
console.log('PASS: 901 immutable parcel transforms, crop/project round trips, source road layers and unreadable width flags');
