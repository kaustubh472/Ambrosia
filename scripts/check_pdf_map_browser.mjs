import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const project=await(await fetch('http://localhost:5199/project/features.json')).json()
const pages=await(await fetch('http://127.0.0.1:9223/json')).json()
const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl)
await new Promise(resolve=>ws.onopen=resolve)
let sequence=0;const pending=new Map(),errors=[]
ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const callback=pending.get(message.id);pending.delete(message.id);message.error?callback.reject(message.error):callback.resolve(message.result)}if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.text)}
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})
const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value}
const until=async expression=>{for(let i=0;i<60;i++){if(await evaluate(expression))return;await new Promise(resolve=>setTimeout(resolve,100))}throw Error('Timed out: '+expression)}
const screenshot=async name=>fs.writeFile(`.cache/${name}.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
const query=async value=>{await evaluate(`(()=>{const input=document.querySelector('[aria-label="Search sector and plot number"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`);await until(`!!document.querySelector('.map-search-results button')`)}
const layers=()=>evaluate(`document.querySelector('[aria-label="Map layers"]').click()`)
const toggle=label=>evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(l=>l.textContent.trim()===${JSON.stringify(label)}).querySelector('input').click()`)
const colors=mode=>evaluate(`(()=>{const select=document.querySelector('[aria-label="Plot colors"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,${JSON.stringify(mode)});select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
let saved
try{
 await send('Runtime.enable');await send('Page.enable')
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
 await send('Page.navigate',{url:'http://localhost:5199'})
 await until(`document.querySelectorAll('path.source-parcel').length===${project.parcels.filter(p=>!p.inventoryId&&p.featureKind==='plot').length}`)
 saved=await evaluate(`localStorage.getItem('amh-local-v1')`)
 assert.equal(await evaluate(`document.querySelectorAll('path.source-parcel[stroke-width="3"]').length`),0,'Opening the map must not select or focus an arbitrary parcel')
 assert.equal(await evaluate(`!!document.querySelector('[data-source-area-labels]')`),false,'Opening view must fit the whole project')
 assert.equal(await evaluate(`!!document.querySelector('.map-compass')`),true)
 await layers();assert.equal(await evaluate(`document.querySelector('[aria-label="Plot colors"]').value`),'pdf');await layers()
 assert.equal(await evaluate(`(async()=>{const p=await(await fetch('/project/features.json')).json(),fills=new Map(p.parcels.map(f=>[f.id,f.sourceFill]));return Array.from(document.querySelectorAll('path.source-parcel')).filter(el=>el.getAttribute('fill')!==fills.get(el.dataset.sourceId)).length})()`),0)
 await screenshot('pdf-map-whole-project')
 await query('4-45')
 assert.equal(await evaluate(`document.querySelectorAll('.map-search-results button').length`),1)
 await evaluate(`document.querySelector('.map-search-results button').click()`)
 await until(`document.querySelector('.selection-panel h2')?.textContent==='Plot 45'`)
 assert.equal(await evaluate(`document.querySelector('.selection-panel .badge').textContent`),'Available')
 assert.ok(await evaluate(`document.querySelector('.selection-panel footer button').textContent.includes('Book token')`))
 assert.equal(await evaluate(`!!document.querySelector('.selection-body .source-feature-ref, .selection-body .detail-list')`),false)
 await until(`!!document.querySelector('[data-source-area-labels]')`)
 await screenshot('pdf-map-recovered-plot')
 const example=project.parcels.find(p=>p.featureKind==='plot'&&p.sector===4&&p.number===45)
 await layers();await colors('availability')
 await until(`document.querySelector('[data-source-id="${example.id}"]').getAttribute('fill')==='#78a88a'`)
 await colors('pdf')
 await until(`document.querySelector('[data-source-id="${example.id}"]').getAttribute('fill')===${JSON.stringify(example.sourceFill)}`)
 await toggle('Original PDF appearance')
 await until(`Array.from(document.querySelectorAll('img.leaflet-image-layer')).some(i=>i.src.endsWith('/project/original-layout.webp')&&i.complete&&i.naturalWidth>0)`)
 await layers();await screenshot('pdf-map-original-appearance');await layers();await toggle('Original PDF appearance')
 await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu button')).find(b=>b.textContent==='Amenities gallery').click()`)
 await until(`document.querySelector('[role="dialog"][aria-label="Amenities gallery"]')&&document.querySelectorAll('.amenities-gallery img').length===5`)
 await until(`Array.from(document.querySelectorAll('.amenities-gallery img')).every(i=>i.complete&&i.naturalWidth>0)`)
 await screenshot('pdf-map-amenities-gallery')
 await evaluate(`document.querySelector('[aria-label="Close dialog"]').click();document.querySelector('.selection-panel header button').click()`)
 for(const width of [320,390,767]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true})
  await until(`document.documentElement.scrollWidth<=innerWidth`)
  assert.ok(await evaluate(`(()=>{const r=document.querySelector('.map-compass').getBoundingClientRect();return r.width>0&&r.right<=innerWidth&&r.top>0&&r.bottom<innerHeight})()`))
  await screenshot(`pdf-map-mobile-${width}`)
 }
 // A pre-existing source booking also blocks booking through its inventory alias.
 const linked=project.parcels.find(p=>p.inventoryMatchId==='3-81')
 await evaluate(`(()=>{const d=JSON.parse(localStorage.getItem('amh-local-v1'));d.sourceStatuses[${JSON.stringify(linked.id)}]='sold';d.plots.find(p=>p.id==='3-81').status='available';localStorage.setItem('amh-local-v1',JSON.stringify(d));location.reload()})()`)
 await until(`document.querySelectorAll('path.source-parcel').length>1000`)
 await query('3-81');await evaluate(`document.querySelector('.map-search-results button').click()`)
 await until(`document.querySelector('.selection-panel .badge')?.textContent==='Sold'`)
 assert.equal(await evaluate(`!!document.querySelector('.selection-panel footer')`),false)
 assert.deepEqual(errors,[])
 console.log('PASS: PDF fill colours, recovered sector/plot search, square-foot labels, status colour option, source appearance, gallery, compass, mobile layout and cross-inventory booking protection')
}finally{
 if(saved!==undefined)await evaluate(`localStorage.setItem('amh-local-v1',${JSON.stringify(saved)});location.reload()`)
 ws.close()
}
