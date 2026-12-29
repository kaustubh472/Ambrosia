import { useState } from 'react'
import { MapPin } from 'lucide-react'
import artwork from '../data/amenity-artwork.json'

const details: Record<string, { src: string; sourceRef: string; sourceUrl?: string; illustrative?: boolean }> = artwork.details
const landmarkForSpace = new Map(artwork.areas.flatMap(area=>
  'parcel' in area && 'landmark' in area && area.parcel && area.landmark ? [[area.parcel, area.landmark]] : []))

export function LandmarkArtwork({ id, name, compact = false }: { id: string; name: string; compact?: boolean }) {
  const [failedImage, setFailedImage] = useState<string>()
  const detail = details[id] ?? details[landmarkForSpace.get(id) ?? '']

  if (compact) return <span className="amenity-search-icon" aria-hidden="true"><MapPin size={18}/></span>

  if (!detail || failedImage === id) return null
  return <figure className="landmark-artwork project-brochure-artwork">
    <img src={detail.src} alt={`${name}, ${detail.illustrative ? 'illustrative amenity photo' : 'artwork from the project brochure'}`} loading="lazy" onError={() => setFailedImage(id)} />
    <figcaption>
      <a href={detail.sourceUrl ?? '/project/source-layout.pdf#page=1'} target="_blank" rel="noreferrer" title={detail.sourceRef}>{detail.illustrative ? 'Illustrative photo · source & credit' : 'Project brochure artwork'}</a>
    </figcaption>
  </figure>
}
