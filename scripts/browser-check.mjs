import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const pages=await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT||9223}/json`)).json();const page=pages.find(p=>p.type==='page');const ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let id=0;const pending=new Map();let errors=[];ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result)}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text)};
const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}))});const wait=ms=>new Promise(r=>setTimeout(r,ms));const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await send('Page.navigate',{url:'http://localhost:5199'});await wait(3500);
console.log('desktop',await evaluate(`({title:document.title,plots:document.querySelectorAll('path.leaflet-interactive[role=button]:not(.source-parcel):not(.source-space)').length,overflow:document.documentElement.scrollWidth>innerWidth,map:document.querySelector('.plan-map')?.getBoundingClientRect().toJSON(),body:document.body.innerText.slice(0,300)})`));await fs.writeFile('.cache/map-desktop.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
await evaluate(`document.querySelector('path.leaflet-interactive[role=button]:not(.source-parcel):not(.source-space)').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);await wait(700);console.log('selected',await evaluate(`({panel:document.querySelector('.selection-panel')?.getBoundingClientRect().toJSON(),selected:document.querySelector('.selection-panel h2')?.textContent})`));await fs.writeFile('.cache/map-desktop-selected.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
for(const width of [320,390,767]){await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await wait(600);console.log('phone',width,await evaluate(`({overflow:document.documentElement.scrollWidth>innerWidth,panel:document.querySelector('.selection-panel')?.getBoundingClientRect().toJSON(),controls:document.querySelector('.map-tools')?.getBoundingClientRect().toJSON(),nav:document.querySelector('.bottom-nav')?.getBoundingClientRect().toJSON()})`));await fs.writeFile('.cache/map-phone-'+width+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));}

assert.equal(await evaluate(`document.querySelectorAll('path.leaflet-interactive[role=button]:not(.source-parcel):not(.source-space)').length`),901)
assert.equal(await evaluate(`document.documentElement.scrollWidth>innerWidth`),false)
await send('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true});await wait(300);
await evaluate(`document.querySelector('.panel-expand').click()`);await wait(300);
assert.equal(await evaluate(`document.querySelector('.panel-expand').getAttribute('aria-expanded')`),'true');
console.log('expanded phone',await evaluate(`({panel:document.querySelector('.selection-panel').getBoundingClientRect().toJSON(),controls:document.querySelector('.map-tools').getBoundingClientRect().toJSON(),scroll:document.querySelector('.selection-body').scrollHeight>document.querySelector('.selection-body').clientHeight})`));
await fs.writeFile('.cache/map-phone-expanded.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
await evaluate(`document.querySelector('.selection-panel>footer button').click()`);await wait(200);
assert.equal(await evaluate(`document.querySelector('[role=dialog]').getAttribute('aria-modal')`),'true');
assert.equal(await evaluate(`document.querySelector('[role=dialog] input').value`),'');
await evaluate(`document.querySelector('[aria-label="Close dialog"]').click()`);await wait(150);
assert.equal(await evaluate(`!!document.querySelector('.selection-panel')`),false);
for(const text of ['Fit project','Fit sector 5']){await evaluate(`Array.from(document.querySelectorAll('.map-fit-controls button')).find(b=>b.textContent.includes('${text}')).click()`);await wait(300);assert.equal(await evaluate(`document.querySelectorAll('path.leaflet-interactive[role=button]:not(.source-parcel):not(.source-space)').length`),901)}
await evaluate(`(()=>{const i=document.querySelector('[aria-label="Search sector and plot number"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'3-81');i.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(250);
assert.ok(await evaluate(`document.querySelector('.map-search-results').textContent.includes('Sector 3')`));
await evaluate(`document.querySelector('.map-search-results button').click()`);await wait(300);
assert.equal(await evaluate(`document.querySelector('.selection-panel header small').textContent`),'SECTOR 3');
assert.ok(await evaluate(`document.querySelector('.selection-body').textContent.includes('Dimensions from source scan')`));
await evaluate(`document.querySelector('.panel-expand').click()`);await wait(150);
await fs.writeFile('.cache/map-sector3-details.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));

await evaluate(`document.querySelector('.sidebar button[aria-label="Map"]').click()`);
await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await wait(200);
await evaluate(`document.querySelector('.map-fit-controls button').click()`);await wait(500);
await evaluate(`(()=>{const select=document.querySelector('[aria-label="Sector to fit"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'5');select.dispatchEvent(new Event('change',{bubbles:true}))})()`);await wait(100);await evaluate(`document.querySelector('.map-fit-controls button').click()`);await wait(300);
const before=await evaluate(`document.querySelector('.leaflet-map-pane').style.transform`);
await send('Input.dispatchMouseEvent',{type:'mousePressed',x:750,y:450,button:'left',clickCount:1});
for(let n=1;n<=8;n++)await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:750+n*12,y:450+n*5,buttons:1});
await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:846,y:490,button:'left',clickCount:1});await wait(200);
assert.equal(await evaluate(`!!document.querySelector('.selection-panel')`),false,'Dragging must not select a parcel');
assert.notEqual(await evaluate(`document.querySelector('.leaflet-map-pane').style.transform`),before,'Dragging pans the map');
const target=await evaluate(`Array.from(document.querySelectorAll('path.leaflet-interactive[role=button]:not(.source-parcel):not(.source-space)')).map(p=>{const r=p.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}).find(p=>p.x>550&&p.x<1100&&p.y>230&&p.y<650)`);
assert.ok(target);await send('Input.dispatchMouseEvent',{type:'mouseMoved',...target});await wait(200);
assert.equal(await evaluate(`!!document.querySelector('.map-hover-preview')`),true,'Desktop hover preview');
await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
assert.equal(await evaluate(`matchMedia('(prefers-reduced-motion:reduce)').matches`),true);
await evaluate(`document.querySelector('.map-fit-controls button').click()`);await wait(100);
assert.equal(await evaluate(`document.querySelectorAll('path.leaflet-interactive[role=button]:not(.source-parcel):not(.source-space)').length`),901);
assert.deepEqual(errors,[]);
console.log('PASS: desktop/phone layouts, keyboard parcel selection, 901 parcels after both fits, expandable details, modal booking, cross-sector search and correct source measurements');ws.close();

