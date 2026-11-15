import seed from '../data/inventory.json'
export const sectors=[1,2,3,4,5].map(id=>({id,name:`Sector ${id}`,sourceCount:seed.filter(p=>p.sector===id).length,mapReady:id===5}))
export const sectorFromPlotId=(id:string)=>Number(id.split('-')[0])
