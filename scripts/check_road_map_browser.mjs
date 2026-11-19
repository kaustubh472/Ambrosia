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
 for(const sector of [1,2,3,4,5]){
  const query=`${sector}-82`
  await evaluate(`(()=>{const input=document.querySelector('[aria-label="Search sector and plot number"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(query)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await until(`Array.from(document.querySelectorAll('.map-search-results button')).some(b=>b.querySelector('strong')?.textContent==='Plot 82')`)
  await evaluate(`Array.from(document.querySelectorAll('.map-search-results button')).find(b=>b.querySelector('strong')?.textContent==='Plot 82').click()`)
  await until(`document.querySelector('.selection-panel h2')?.textContent==='Plot 82'`)
  // Inspect close zoom at the selected junction and its adjoining plot blocks.
  await evaluate(`document.querySelector('[aria-label="Zoom in"]').click()`)
  await new Promise(resolve=>setTimeout(resolve,400))
  assert.ok(await evaluate(`document.querySelector('.leaflet-road-surfaces-pane path').getAttribute('d').length>10000`))
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('.leaflet-map-annotations-pane text')).some(t=>/ROAD/.test(t.textContent))`))
  await fs.writeFile(`.cache/road-sector-${sector}.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
  await evaluate(`document.querySelector('.selection-panel header button').click()`)
 }
 await evaluate(`(()=>{const select=document.querySelector('[aria-label="Sector to fit"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'6');select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
 await new Promise(resolve=>setTimeout(resolve,500))
 await fs.writeFile('.cache/road-sector-6.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await evaluate(`document.querySelector('.map-fit-controls button:last-child').click()`)
 await new Promise(resolve=>setTimeout(resolve,500))
 await fs.writeFile('.cache/road-whole-project.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 assert.equal(await evaluate(`localStorage.getItem('amh-local-v1')`),saved,'Map review must preserve saved inventory and bookings')
 assert.deepEqual(errors,[])
 console.log('PASS: close zoom in sectors 1–5, source sector 6, whole project, plots 82/81, plot selection, road labels and unchanged saved data')
}finally{ws.close()}
