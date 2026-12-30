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
 const select=async query=>{
  await evaluate(`(()=>{const input=document.querySelector('[aria-label="Search sector and plot number"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(query)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  const number=query.split('-')[1]
  await until(`Array.from(document.querySelectorAll('.map-search-results button')).some(b=>b.querySelector('strong')?.textContent==='Plot ${number}')`)
  await evaluate(`Array.from(document.querySelectorAll('.map-search-results button')).find(b=>b.querySelector('strong')?.textContent==='Plot ${number}').click()`)
  await until(`!!document.querySelector('[data-source-area-labels] text')`)
 }
 await select('5-700')
 const fitting=await evaluate(`(async()=>{
  await document.fonts.ready
  const project=await(await fetch('/project/features.json')).json(),plots=new Map(project.parcels.map(p=>[p.id,p]))
  const inside=(point,polygon)=>{let result=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>point.y)!==(b[1]>point.y)&&point.x<(b[0]-a[0])*(point.y-a[1])/(b[1]-a[1])+a[0])result=!result}return result}
  const elements=Array.from(document.querySelectorAll('[data-plot-area]')),outside=[]
  for(const el of elements){const box=el.getBBox(),transform=el.transform.baseVal.consolidate().matrix,plot=plots.get(el.dataset.plotArea);for(const x of [box.x,box.x+box.width])for(const y of [box.y,box.y+box.height])if(!inside(new DOMPoint(x,y).matrixTransform(transform),plot.polygon)){outside.push(plot.id);break}}
  return {count:elements.length,outside:[...new Set(outside)]}
 })()`)
 assert.ok(fitting.count>1900,JSON.stringify(fitting))
 assert.deepEqual(fitting.outside,[],'Area labels must fit within their own plot')
 await fs.writeFile('.cache/labels-narrow-plots.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await evaluate(`document.querySelector('.selection-panel header button').click()`)
 await select('3-82')
 await evaluate(`document.querySelector('.selection-panel header button').click();document.querySelector('[aria-label="Zoom out"]').click();document.querySelector('[aria-label="Zoom out"]').click()`)
 await new Promise(resolve=>setTimeout(resolve,500))
 assert.ok(await evaluate(`Array.from(document.querySelectorAll('[data-map-label-kind="road"]')).some(e=>e.textContent==='50 FEET PANDHAN ROAD')`),'Outlined source road names must be visible at neighbourhood zoom')
 await fs.writeFile('.cache/labels-central-road-names.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await evaluate(`document.querySelector('[aria-label="Map layers"]').click()`)
 await until(`!!document.querySelector('.map-layer-menu')`)
 await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(e=>e.textContent.trim()==='Road & sector labels').querySelector('input').click()`)
 assert.equal(await evaluate(`document.querySelectorAll('[data-map-label-kind="road"]').length`),0)
 await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(e=>e.textContent.trim()==='Road & sector labels').querySelector('input').click();document.querySelector('[aria-label="Map layers"]').click()`)
 assert.deepEqual(errors,[])
 console.log(`PASS: ${fitting.count} area labels fit within source plots, recovered road names at neighbourhood zoom, label layer toggle, no browser errors`)
}finally{ws.close()}
