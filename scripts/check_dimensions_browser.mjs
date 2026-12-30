import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

const pages=await(await fetch('http://127.0.0.1:9223/json')).json()
const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl)
await new Promise(resolve=>ws.onopen=resolve)
let sequence=0
const pending=new Map(),errors=[]
ws.onmessage=event=>{
 const message=JSON.parse(event.data)
 if(message.id){const callback=pending.get(message.id);pending.delete(message.id);message.error?callback.reject(message.error):callback.resolve(message.result)}
 if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.text)
}
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})
const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value}
const until=async expression=>{for(let i=0;i<80;i++){if(await evaluate(expression))return;await new Promise(resolve=>setTimeout(resolve,100))}throw Error('Timed out: '+expression)}
try{
 await send('Runtime.enable');await send('Page.enable')
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
 await send('Page.navigate',{url:'http://localhost:5199'})
 await until(`document.querySelectorAll('path.source-parcel').length>1000`)
 const saved=await evaluate(`localStorage.getItem('amh-local-v1')`)
 const select=async query=>{
  await evaluate(`(()=>{const input=document.querySelector('[aria-label="Search sector and plot number"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(query)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  const number=query.split('-')[1]
  await until(`Array.from(document.querySelectorAll('.map-search-results button')).some(b=>b.querySelector('strong')?.textContent==='Plot ${number}')`)
  await evaluate(`Array.from(document.querySelectorAll('.map-search-results button')).find(b=>b.querySelector('strong')?.textContent==='Plot ${number}').click()`)
  await until(`!!document.querySelector('[data-source-area-labels] text')`)
 }

 await select('3-81')
 await until(`!!document.querySelector('.plot-dimension-callout')`)
 assert.equal(await evaluate(`document.querySelector('.measurement-panel select').value`),'ft')
 assert.ok(await evaluate(`document.querySelector('.plot-dimension-callout').textContent.includes('73.49 ft')`))
 assert.equal(await evaluate(`document.querySelectorAll('[data-plot-dimension="source-path-245"]').length`),0,'Selected plot must not have duplicate inline dimensions')
 await fs.writeFile('.cache/dimensions-selected-plot.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 const focus=await evaluate(`(()=>{const r=document.querySelector('[data-source-id="source-path-245"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
 await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:focus.x,y:focus.y,deltaX:0,deltaY:-240})
 await new Promise(resolve=>setTimeout(resolve,500))
 const layout=await evaluate(`(async()=>{
  await document.fonts.ready
  const project=await(await fetch('/project/features.json')).json(),parcels=new Map(project.parcels.map(p=>[p.id,p]))
  const inside=(point,polygon)=>{let result=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>point.y)!==(b[1]>point.y)&&point.x<(b[0]-a[0])*(point.y-a[1])/(b[1]-a[1])+a[0])result=!result}return result}
  const elements=Array.from(document.querySelectorAll('[data-plot-dimension]')),outside=[]
  for(const el of elements){const plot=parcels.get(el.dataset.plotDimension),rect=el.querySelector('rect'),box=rect.getBBox(),matrix=el.transform.baseVal.consolidate().matrix;for(const x of [box.x,box.x+box.width])for(const y of [box.y,box.y+box.height])if(!inside(new DOMPoint(x,y).matrixTransform(matrix),plot.polygon))outside.push(plot.id)}
  return {count:elements.length,outside,minFont:Math.min(...elements.map(e=>Number(e.dataset.fontPixels))),sectors:[...new Set(elements.map(e=>parcels.get(e.dataset.plotDimension).sector))]}
 })()`)
 assert.ok(layout.count>0,JSON.stringify(layout));assert.deepEqual(layout.outside,[]);assert.ok(layout.minFont>=10);assert.deepEqual(layout.sectors,[3])
 const collisions=await evaluate(`(()=>{const errors=[];for(const label of document.querySelectorAll('[data-plot-dimension]')){const area=document.querySelector('[data-plot-area="'+label.dataset.plotDimension+'"]');if(!area)continue;const box=area.getBBox(),toLocal=label.transform.baseVal.consolidate().matrix.inverse().multiply(area.transform.baseVal.consolidate().matrix),corners=[new DOMPoint(box.x,box.y),new DOMPoint(box.x+box.width,box.y),new DOMPoint(box.x,box.y+box.height),new DOMPoint(box.x+box.width,box.y+box.height)].map(p=>p.matrixTransform(toLocal)),xs=corners.map(p=>p.x),ys=corners.map(p=>p.y),rect=label.querySelector('rect').getBBox();if(Math.min(...xs)<rect.x+rect.width&&Math.max(...xs)>rect.x&&Math.min(...ys)<rect.y+rect.height&&Math.max(...ys)>rect.y)errors.push(label.dataset.plotDimension)}return errors})()`)
 assert.deepEqual(collisions,[],'Dimension labels must not cover printed areas')
 await fs.writeFile('.cache/dimensions-close-zoom.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 const conversions=await evaluate(`(async()=>{const {getMeasurement,mapDimensionLines}=await import('/src/lib/measurements.ts');return {simple:mapDimensionLines(getMeasurement(3,11)),grouped:JSON.stringify(mapDimensionLines(getMeasurement(3,12)))===JSON.stringify(mapDimensionLines(getMeasurement(3,13))),crossSector:getMeasurement(5,81)===undefined}})()`)
 assert.deepEqual(conversions.simple,['36.09 \u00d7 39.37 ft']);assert.equal(conversions.grouped,true);assert.equal(conversions.crossSector,true)
 await select('3-11')
 await until(`document.querySelector('.plot-dimension-callout')?.textContent.includes('Plot 11')`)
 assert.ok(await evaluate(`document.querySelector('.measurement-panel').textContent.includes('Two dimensions are printed')`))
 await evaluate(`document.querySelector('[aria-label="Map layers"]').click()`);await until(`!!document.querySelector('.map-layer-menu')`)
 assert.equal(await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(l=>l.textContent.trim()==='Plot dimensions (ft)').querySelector('input').checked`),true)
 await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(l=>l.textContent.trim()==='Plot dimensions (ft)').querySelector('input').click()`)
 await until(`document.querySelectorAll('[data-plot-dimension],.plot-dimension-callout').length===0`)
 await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(l=>l.textContent.trim()==='Plot dimensions (ft)').querySelector('input').click();document.querySelector('[aria-label="Map layers"]').click()`)
 await evaluate(`document.querySelector('.selection-panel header button').click()`)
 await select('5-81')
 assert.equal(await evaluate(`document.querySelector('.measurement-unavailable').textContent`),'Dimensions not available')
 assert.equal(await evaluate(`document.querySelectorAll('.plot-dimension-callout').length`),0)
 await evaluate(`document.querySelector('.selection-panel header button').click()`)
 for(const width of [320,390,767]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true})
  await select('3-81');await until(`!!document.querySelector('.plot-dimension-callout')`)
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),true)
  assert.ok(await evaluate(`(()=>{const r=document.querySelector('.plot-dimension-callout').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0})()`),'Selected dimensions must stay within the viewport')
  await fs.writeFile(`.cache/dimensions-mobile-${width}.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  await evaluate(`document.querySelector('.panel-expand').click()`)
  assert.ok(await evaluate(`document.querySelector('.measurement-panel').textContent.includes('73.49')`))
  await evaluate(`document.querySelector('.selection-panel header button').click()`)
 }
 assert.equal(await evaluate(`localStorage.getItem('amh-local-v1')`),saved)
 assert.deepEqual(errors,[])
 console.log(`PASS: ${layout.count} fitted inline dimensions, selected source/inventory plots, feet conversions, grouped and irregular formulas, missing records, layer toggle, 320/390/767px mobile layouts, unchanged saved data`)
}finally{ws.close()}

