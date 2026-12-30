import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const expectedSourceCount=(await(await fetch('http://localhost:5199/project/features.json')).json()).parcels.filter(p=>!p.inventoryId&&(!p.featureKind||p.featureKind==='plot')).length

const pages=await(await fetch('http://127.0.0.1:9223/json')).json(),page=pages.find(p=>p.type==='page'),ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let seq=0;const pending=new Map(),errors=[];
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result)}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text)};
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
const wait=ms=>new Promise(r=>setTimeout(r,ms));const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value};
const shot=async name=>fs.writeFile(`.cache/${name}.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
const query=async text=>{await evaluate(`(()=>{const i=document.querySelector('[aria-label="Search sector and plot number"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(text)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(150)};
await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:'http://localhost:5199'});await wait(2500);
assert.equal(await evaluate(`document.querySelectorAll('path.source-parcel').length`),expectedSourceCount);
assert.equal(await evaluate(`document.querySelectorAll('path.leaflet-interactive[role=button]:not(.source-parcel):not(.source-space)').length`),901);
await evaluate(`document.querySelector('.map-fit-controls button:last-child').click()`);await wait(400);await shot('full-project-desktop');
const saved=await evaluate(`localStorage.getItem('amh-local-v1')`);
for(const name of ['Club House','Party Lawn','Statue of Liberty','Taj Mahal','Water Park']){
 await query(name);assert.ok(await evaluate(`document.querySelectorAll('.map-search-results button').length>=1`));
 await evaluate(`document.querySelector('.map-search-results button').click()`);await wait(200);
 assert.ok(await evaluate(`document.querySelector('.selection-panel h2').textContent.includes(${JSON.stringify(name)})`));
 assert.equal(await evaluate(`!!document.querySelector('.selection-panel footer')`),false,'Landmarks cannot be booked');
 assert.equal(await evaluate(`document.querySelector('.selection-panel a').getAttribute('href')`),'/project/source-layout.pdf#page=1');
 await evaluate(`document.querySelector('.selection-panel header button').click()`)
}
await query('Sector 6');await evaluate(`document.querySelector('.map-search-results button').click()`);await wait(200);
assert.equal(await evaluate(`document.querySelector('.selection-panel h2').textContent`),'Sector 6');
assert.ok(await evaluate(`document.querySelector('.selection-body').textContent.includes('No Sector 6 inventory')`));
await evaluate(`document.querySelector('.selection-panel header button').click();document.querySelector('path.source-parcel').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);await wait(200);
assert.equal(await evaluate(`!!document.querySelector('.selection-body .detail-list, .selection-body .source-feature-ref')`),false);
assert.equal(await evaluate(`!!document.querySelector('.selection-panel footer button')`),false);
await evaluate(`document.querySelector('.selection-panel header button').click()`);
assert.ok(await evaluate(`(()=>{const before=${saved},after=JSON.parse(localStorage.getItem('amh-local-v1'));return ['plots','bookings','sourceStatuses','role'].every(key=>JSON.stringify(before[key])===JSON.stringify(after[key]))})()`),'Source selections must preserve inventory, bookings and recorded statuses');
await evaluate(`document.querySelector('[aria-label="Map layers"]').click()`);await wait(100);
for(const layer of ['Project landmarks','Canals & water','Named spaces','Plot boundaries','Source road surfaces','Road & sector labels','Source scan']){
 await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(l=>l.textContent.trim()===${JSON.stringify(layer)}).querySelector('input').click()`);await wait(100);
}
assert.equal(await evaluate(`document.querySelectorAll('.project-place').length`),0);assert.equal(await evaluate(`document.querySelectorAll('path.source-parcel').length`),0);
assert.equal(await evaluate(`Array.from(document.querySelectorAll('img.leaflet-image-layer')).some(i=>i.src.endsWith('/layout-full.jpg'))`),true);
for(const layer of ['Project landmarks','Canals & water','Named spaces','Plot boundaries','Source road surfaces','Road & sector labels','Source scan'])await evaluate(`Array.from(document.querySelectorAll('.map-layer-menu label')).find(l=>l.textContent.trim()===${JSON.stringify(layer)}).querySelector('input').click()`);
await evaluate(`document.querySelector('[aria-label="Map layers"]').click()`);await wait(150);
for(const width of [320,390,767]){
 await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await wait(200);await evaluate(`document.querySelector('.map-fit-controls button:last-child').click()`);await wait(300);
 assert.equal(await evaluate(`document.documentElement.scrollWidth>innerWidth`),false);
 await shot(`full-project-phone-${width}`);
 await query('Taj Mahal');await evaluate(`document.querySelector('.map-search-results button').click()`);await wait(250);
 assert.ok(await evaluate(`(()=>{const p=document.querySelector('.selection-panel').getBoundingClientRect(),n=document.querySelector('.bottom-nav').getBoundingClientRect();return p.right<=innerWidth&&p.bottom<n.top})()`));
 await evaluate(`document.querySelector('.panel-expand').click()`);await wait(200);
 await shot(`full-project-landmark-${width}`);
 assert.ok(await evaluate(`(()=>{const p=document.querySelector('.selection-panel').getBoundingClientRect(),c=document.querySelector('.map-tools').getBoundingClientRect();return p.top>=c.bottom})()`));
 await evaluate(`document.querySelector('.selection-panel header button').click()`)
}
assert.deepEqual(errors,[]);console.log(`PASS: ${901+expectedSourceCount} plot outlines; landmarks; Sector 6; preview booking protection; independent layers; preserved saved data; desktop and 320/390/767px phones`);ws.close();
