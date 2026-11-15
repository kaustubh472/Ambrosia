import { useState } from 'react'

const artwork: Record<string, string> = {
  'club-house': '/project/landmarks/club-house.jpg',
  'party-lawn': '/project/landmarks/party-lawn.jpg',
  'statue-of-liberty': '/project/landmarks/statue-of-liberty.jpg',
  'taj-mahal': '/project/landmarks/taj-mahal.jpg',
  'adventure-water-park': '/project/landmarks/adventure-water-park.jpg',
}

export function landmarkArtwork(id: string) {
  return artwork[id]
}

export function LandmarkArtwork({ id, name, compact = false }: { id: string; name: string; compact?: boolean }) {
  const [failed, setFailed] = useState(false)
  const src = landmarkArtwork(id)
  return <figure className={`landmark-artwork ${compact ? 'is-compact' : ''} ${failed || !src ? 'is-unavailable' : ''}`}>
    {src && <img src={src} alt={`${name} — project brochure artwork`} loading="lazy" onError={() => setFailed(true)} />}
    <figcaption>Project brochure artwork.</figcaption>
    <span className="landmark-artwork-fallback" role="img" aria-label={`${name} artwork unavailable`}>Artwork unavailable</span>
  </figure>
}
