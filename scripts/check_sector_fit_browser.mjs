import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

const pages=await(await fetch('http://127.0.0.1:9223/json')).json()
const page=pages.find(p=>p.type==='page')
const ws=new WebSocket(page.webSocketDebuggerUrl)
await new Promise(resolve=>ws.onopen=resolve)
let sequence=0
const pending=new Map()
ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const item=pending.get(message.id);pending.delete(message.id);message.error?item.reject(message.error):item.resolve(message.result)}}
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})
const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value}
const until=async expression=>{for(let i=0;i<80;i++){if(await evaluate(expression))return;await new Promise(resolve=>setTimeout(resolve,100))}throw Error(`Timed out: ${expression}`)}
let saved
try{
 await send('Runtime.enable');await send('Page.enable')
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
 await send('Page.navigate',{url:'http://localhost:5199'})
 await until(`document.querySelectorAll('path.source-parcel').length>1000`)
 saved=await evaluate(`localStorage.getItem('amh-local-v1')`)
 const initialSector=await evaluate(`Number(document.querySelector('.sector-chip').textContent.match(/Sector (\\d+)/)?.[1])`)
 const view=()=>evaluate(`JSON.stringify([document.querySelector('.leaflet-map-pane')?.style.transform,...Array.from(document.querySelectorAll('.leaflet-zoom-animated')).map(e=>e.style.transform)])`)
 let prior=await view()
 for(const sector of [...[1,2,3,4,5].filter(id=>id!==initialSector),initialSector]){
  await evaluate(`document.querySelector('.sector-chip').click()`)
  await until(`!!document.querySelector('.sector-options')`)
  await evaluate(`Array.from(document.querySelectorAll('.sector-options button')).find(b=>b.querySelector('strong')?.textContent==='Sector ${sector}').click()`)
  await until(`document.querySelector('.fit-sector-select').value==='${sector}'`)
  await until(`JSON.stringify([document.querySelector('.leaflet-map-pane')?.style.transform,...Array.from(document.querySelectorAll('.leaflet-zoom-animated')).map(e=>e.style.transform)])!==${JSON.stringify(prior)}`)
  await new Promise(resolve=>setTimeout(resolve,450))
  prior=await view()
  console.log(`Sector ${sector} view: ${prior}`)
  assert.equal(await evaluate(`!!document.querySelector('.selection-panel')`),false,'A sector cutout should not be obscured by a stale plot panel')
  if(sector===2)await fs.writeFile('.cache/sector-2-road-check.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 }
 prior=await view()
 await evaluate(`document.querySelector('.map-fit-controls button:last-child').click()`)
 await until(`JSON.stringify([document.querySelector('.leaflet-map-pane')?.style.transform,...Array.from(document.querySelectorAll('.leaflet-zoom-animated')).map(e=>e.style.transform)])!==${JSON.stringify(prior)}`)
 await fs.writeFile('.cache/sector-fit-whole-project.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
 await evaluate(`document.querySelector('.sector-chip').click()`)
 await until(`!!document.querySelector('.sector-options')`)
 await evaluate(`Array.from(document.querySelectorAll('.sector-options button')).find(b=>b.querySelector('strong')?.textContent==='Sector 3').click()`)
 await until(`document.querySelector('.fit-sector-select').value==='3'`)
 await until(`document.documentElement.scrollWidth<=innerWidth`)
 assert.equal(await evaluate(`document.querySelector('.map-attribution')!==null`),true)
 console.log('PASS: selecting each inventory sector frames its map cutout, clears stale panels, Fit project restores the whole map, and mobile sector selection fits the viewport')
}finally{
 if(saved!==undefined)await evaluate(`localStorage.setItem('amh-local-v1',${JSON.stringify(saved)});location.reload()`)
 ws.close()
}
