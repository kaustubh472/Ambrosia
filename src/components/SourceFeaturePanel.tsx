import { DetailPanel } from './SelectionPanel'
import type { SourceSelection } from '../lib/mapFeatures'
import { ExternalLink, MapPin } from 'lucide-react'
import { LandmarkArtwork } from './LandmarkArtwork'
export function SourceFeaturePanel({selection,onClose}:{selection:SourceSelection;onClose:()=>void}){
 const title=selection.kind==='landmark'?selection.landmark.name:selection.kind==='sector'?`Sector ${selection.sector.id}`:selection.parcel.number!==null?`Source plot ${selection.parcel.number}`:'Source plot boundary'
 const source=selection.kind==='landmark'?selection.landmark.sourceRef:selection.kind==='sector'?selection.sector.sourceRef:selection.parcel.sourceRef
 const id=selection.kind==='landmark'?selection.landmark.id:selection.kind==='sector'?String(selection.sector.id):selection.parcel.id
 return <DetailPanel id={`${selection.kind}-${id}`} title={title} eyebrow={selection.kind==='landmark'?'PROJECT LANDMARK':'SOURCE PROJECT LAYOUT'} summary={selection.kind==='parcel'?'Availability and sector association unverified':selection.kind==='sector'?'Source-labelled area':'Position checked against the supplied layout'} onClose={onClose}>
 <div className="source-feature-heading"><MapPin size={28}/><h3>{title}</h3></div>
 {selection.kind==='landmark'?<><LandmarkArtwork id={selection.landmark.id} name={selection.landmark.name}/><p className="source-feature-description">{selection.landmark.description}</p><div className="information"><strong>From the project layout</strong><p>The marker is located within the named source artwork. This is a project amenity reference, not a geographic location or operating-status confirmation.</p></div></>:selection.kind==='parcel'?<div className="information"><strong>Original source boundary</strong><p>This shape is copied from the full PDF. Its inventory sector association has not been verified, so availability, pricing and booking are not assigned.</p><p>Repeated plot numbers are kept separate. An inventory record is linked only after a source review.</p></div>:<div className="information"><strong>Sector label from the source</strong><p>{selection.sector.id===6?'Sector 6 appears in the supplied project layout. No Sector 6 inventory has been supplied.':'This camera view shows the area around the source sector label. Individual inventory links outside the reviewed Sector 5 records remain pending.'}</p><p>The view extent is not a verified sector perimeter.</p></div>}
 <dl className="detail-list"><div><dt>Evidence</dt><dd>Source PDF · page 1</dd></div><div><dt>Review</dt><dd>{selection.kind==='parcel'?'Inventory link pending':'Source position reviewed'}</dd></div></dl><p className="source-feature-ref">{source}</p>
 <a className="secondary full" href="/project/source-layout.pdf#page=1" target="_blank" rel="noreferrer">View original project PDF <ExternalLink size={16}/></a>
 <a className="source-report-link" href="/project/extraction-report.json" target="_blank" rel="noreferrer">View extraction evidence</a>
 </DetailPanel>
}
