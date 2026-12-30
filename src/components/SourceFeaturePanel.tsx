import { DetailPanel } from './SelectionPanel'
import type { SourceSelection } from '../lib/mapFeatures'
import type { ReactNode } from 'react'
import { ExternalLink, MapPin } from 'lucide-react'
import { LandmarkArtwork } from './LandmarkArtwork'
import { labels } from '../lib/localStore'
import type { PlotStatus } from '../types'
import { parcelArea,parcelNumber } from '../lib/plotDetails'
import { MeasurementDetails } from './MeasurementDetails'
export function SourceFeaturePanel({selection,onClose,status='unverified',statusLine,dimensionOverride,canEditDimensions,onEditDimensions,salesActions,onEdit}:{selection:SourceSelection;onClose:()=>void;status?:PlotStatus;statusLine?:ReactNode;dimensionOverride?:{a:number;b:number};canEditDimensions?:boolean;onEditDimensions?:()=>void;salesActions?:ReactNode;onEdit?:()=>void}){
 const utility=selection.kind==='parcel'&&(selection.parcel.featureKind==='utility'||selection.parcel.featureKind==='space')
 const title=selection.kind==='landmark'?selection.landmark.name:selection.kind==='sector'?`Sector ${selection.sector.id}`:selection.parcel.displayName??(parcelNumber(selection.parcel)!==null?`Plot ${parcelNumber(selection.parcel)}`:'Plot')
 const source=selection.kind==='landmark'?selection.landmark.sourceRef:selection.kind==='sector'?selection.sector.sourceRef:selection.parcel.sourceRef
 const id=selection.kind==='landmark'?selection.landmark.id:selection.kind==='sector'?String(selection.sector.id):selection.parcel.id
 return <DetailPanel id={`${selection.kind}-${id}`} title={title} eyebrow={selection.kind==='landmark'?'PROJECT LANDMARK':selection.kind==='parcel'&&selection.parcel.sector?`SECTOR ${selection.parcel.sector}`:'PROJECT MAP'} summary={utility?(selection.kind==='parcel'&&selection.parcel.featureKind==='space'?'Project amenity':'Project utility'):selection.kind==='parcel'?<span className={`badge ${status}`} role="status">{labels[status]}</span>:selection.kind==='sector'?'Source-labelled area':'Position checked against the supplied layout'} onClose={onClose} footer={salesActions||onEdit?<div className="plot-detail-actions">{salesActions}{onEdit&&<button className="secondary full" onClick={onEdit}>Edit plot details</button>}</div>:undefined}>
 <div className="source-feature-heading"><MapPin size={28}/><h3>{title}</h3></div>
 {statusLine}
 {selection.kind==='parcel'&&parcelArea(selection.parcel)!=null&&<div className="area-display"><strong>{parcelArea(selection.parcel)!.toLocaleString('en-IN')}</strong><span>sq ft</span></div>}
 {selection.kind==='parcel'&&!utility&&<MeasurementDetails key={selection.parcel.id} plot={{sector:selection.parcel.sector??0,number:parcelNumber(selection.parcel)??0,area:parcelArea(selection.parcel)}} override={dimensionOverride} canEdit={canEditDimensions} onEdit={onEditDimensions}/>}
 {selection.kind==='parcel'&&selection.parcel.featureKind==='space'&&<LandmarkArtwork id={selection.parcel.id} name={title}/>}
 {selection.kind==='landmark'?<><LandmarkArtwork id={selection.landmark.id} name={selection.landmark.name}/><p className="source-feature-description">{selection.landmark.description}</p><div className="information"><strong>From the project layout</strong><p>The marker is located within the named source artwork. This is a project amenity reference, not a geographic location or operating-status confirmation.</p></div></>:selection.kind==='sector'?<div className="information"><strong>Sector label from the source</strong><p>{selection.sector.id===6?'Sector 6 appears in the supplied project layout. No Sector 6 inventory has been supplied.':'This camera view shows the area around the source sector label. Individual inventory links outside the reviewed Sector 5 records remain pending.'}</p><p>The view extent is not a verified sector perimeter.</p></div>:null}
 {selection.kind!=='parcel'&&<><dl className="detail-list"><div><dt>Evidence</dt><dd>Source PDF · page 1</dd></div><div><dt>Review</dt><dd>Source position reviewed</dd></div></dl><p className="source-feature-ref">{source}</p></>}
 <a className="secondary full" href="/project/source-layout.pdf#page=1" target="_blank" rel="noreferrer">View original project PDF <ExternalLink size={16}/></a>
 {selection.kind!=='parcel'&&<a className="source-report-link" href="/project/extraction-report.json" target="_blank" rel="noreferrer">View extraction evidence</a>}
 </DetailPanel>
}
