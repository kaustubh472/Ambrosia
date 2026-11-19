import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const expectedSourceCount=(await(await fetch('http://localhost:5199/project/features.json')).json()).parcels.filter(p=>!p.inventoryId&&(!p.featureKind||p.featureKind==='plot')).length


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
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const until=async expression=>{for(let i=0;i<50;i++){if(await evaluate(expression))return;await pause(100)}throw Error('Timed out: '+expression)}
const screenshot=async name=>fs.writeFile(`.cache/${name}.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
let saved
try{
 await send('Runtime.enable');await send('Page.enable')
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
 await send('Page.navigate',{url:'http://localhost:5199'})
 await until(`document.querySelectorAll('path.source-parcel').length===${expectedSourceCount}`)
 saved=await evaluate(`localStorage.getItem('amh-local-v1')`)
 assert.equal(await evaluate(`document.querySelectorAll('.source-sector-label').length`),6)
 await screenshot('detailed-map-overview')
 const plot=await evaluate(`JSON.parse(localStorage.getItem('amh-local-v1')).plots.find(p=>p.sector===5&&p.status==='available')`)
 assert.ok(plot)
 for(const width of [1440,320,390,767]){
  await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768})
  await evaluate(`document.querySelector('[aria-label="Sector 5, plot ${plot.number}, Available"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`)
  await until(`document.querySelector('.selection-panel .badge')?.textContent==='Available'`)
  assert.ok(await evaluate(`(()=>{const b=document.querySelector('.selection-panel footer button'),r=b.getBoundingClientRect();return b.textContent.includes('Book token')&&r.top>0&&r.bottom<innerHeight&&r.right<=innerWidth})()`))
  assert.equal(await evaluate(`document.documentElement.scrollWidth>innerWidth`),false)
  if(width===1440){
   await until(`!!document.querySelector('img[src="/project/area-labels.svg"]')`)
   await screenshot('detailed-map-plot')
  }
  if(width===390)await screenshot('detailed-map-mobile-token')
  await evaluate(`document.querySelector('.selection-panel footer button').click()`)
  await until(`!!document.querySelector('#booking-form')`)
  assert.ok(await evaluate(`document.body.textContent.includes('Book token')`))
  await evaluate(`document.querySelector('[role="dialog"] header button').click()`)
 }
 // Submit a token request in the isolated QA browser and check persistence.
 await evaluate(`document.querySelector('[aria-label="Sector 5, plot ${plot.number}, Available"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`)
 await until(`!!document.querySelector('.selection-panel footer button')`)
 await evaluate(`document.querySelector('.selection-panel footer button').click()`)
 await until(`!!document.querySelector('#booking-form')`)
 await evaluate(`(()=>{const values=['Map QA customer','9999999999','1000',new Date(Date.now()+86400000).toISOString().slice(0,10)];document.querySelectorAll('#booking-form input').forEach((input,index)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,values[index]);input.dispatchEvent(new Event('input',{bubbles:true}))})})()`)
 await evaluate(`document.querySelector('#booking-form').requestSubmit()`)
 await until(`JSON.parse(localStorage.getItem('amh-local-v1')).plots.find(p=>p.id===${JSON.stringify(plot.id)}).status==='pending_approval'`)
 assert.equal(await evaluate(`JSON.parse(localStorage.getItem('amh-local-v1')).bookings.length`),JSON.parse(saved).bookings.length+1)
 // Source boundaries without inventory data are independently bookable.
 await evaluate(`document.querySelector('button[title="Map"]').click()`)
 await until(`document.querySelectorAll('path.source-parcel').length===${expectedSourceCount}`)
 await evaluate(`document.querySelector('path.source-parcel').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`)
 await until(`document.querySelector('.selection-panel .badge')?.textContent==='Available'`)
 await evaluate(`document.querySelector('.selection-panel footer button').click()`)
 await until(`!!document.querySelector('#booking-form')`)
 await evaluate(`(()=>{const values=['Source boundary QA','9999999999','2000',new Date(Date.now()+86400000).toISOString().slice(0,10)];document.querySelectorAll('#booking-form input').forEach((input,index)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,values[index]);input.dispatchEvent(new Event('input',{bubbles:true}))})})()`)
 await evaluate(`document.querySelector('#booking-form').requestSubmit()`)
 await until(`JSON.parse(localStorage.getItem('amh-local-v1')).bookings.some(b=>b.customer==='Source boundary QA')`)
 const sourceId=await evaluate(`JSON.parse(localStorage.getItem('amh-local-v1')).bookings.find(b=>b.customer==='Source boundary QA').plotId`)
 assert.ok(sourceId.startsWith('source-path-'))
 assert.equal(await evaluate(`JSON.parse(localStorage.getItem('amh-local-v1')).sourceStatuses[${JSON.stringify(sourceId)}]`),'pending_approval')
 await evaluate(`(()=>{const d=JSON.parse(localStorage.getItem('amh-local-v1'));d.role='admin';localStorage.setItem('amh-local-v1',JSON.stringify(d));location.reload()})()`)
 await until(`document.querySelectorAll('path.source-parcel').length===${expectedSourceCount}`)
 await evaluate(`document.querySelector('path.source-parcel').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`)
 await until(`document.querySelector('.selection-panel .badge')?.textContent==='Pending approval'`)
 assert.equal(await evaluate(`!!document.querySelector('.selection-panel footer')`),false)
 await evaluate(`document.querySelector('button[title="Requests"]').click()`)
 await until(`Array.from(document.querySelectorAll('.request-card')).some(c=>c.textContent.includes('Source boundary QA'))`)
 await evaluate(`Array.from(document.querySelectorAll('.request-card')).find(c=>c.textContent.includes('Source boundary QA')).querySelector('.actions button').click()`)
 await until(`JSON.parse(localStorage.getItem('amh-local-v1')).sourceStatuses[${JSON.stringify(sourceId)}]==='token_taken'`)
 await evaluate(`Array.from(document.querySelectorAll('.request-card')).find(c=>c.textContent.includes('Source boundary QA')).querySelector('.actions button').click()`)
 await until(`JSON.parse(localStorage.getItem('amh-local-v1')).sourceStatuses[${JSON.stringify(sourceId)}]==='sold'`)
 await evaluate(`location.reload()`)
 await until(`document.querySelectorAll('path.source-parcel').length===${expectedSourceCount}`)
 await evaluate(`document.querySelector('path.source-parcel').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`)
 await until(`document.querySelector('.selection-panel .badge')?.textContent==='Sold'`)
 assert.equal(await evaluate(`!!document.querySelector('.selection-panel footer')`),false)
 // Persist a sale in the isolated QA browser and confirm that it cannot be booked.
 await evaluate(`(()=>{const d=JSON.parse(localStorage.getItem('amh-local-v1'));d.plots.find(p=>p.id===${JSON.stringify(plot.id)}).status='sold';localStorage.setItem('amh-local-v1',JSON.stringify(d));location.reload()})()`)
 await until(`!!document.querySelector('[aria-label="Sector 5, plot ${plot.number}, Sold"]')`)
 await evaluate(`document.querySelector('[aria-label="Sector 5, plot ${plot.number}, Sold"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`)
 await until(`document.querySelector('.selection-panel .badge')?.textContent==='Sold'`)
 assert.equal(await evaluate(`!!document.querySelector('.selection-panel footer')`),false)
 assert.deepEqual(errors,[])
 console.log('PASS: whole-project labels, square-foot layer, Available and Sold selection, visible mobile Book token action, saved token request, and no booking for sold plots')
}finally{
 if(saved!==undefined){await evaluate(`localStorage.setItem('amh-local-v1',${JSON.stringify(saved)});location.reload()`)}
 ws.close()
}
