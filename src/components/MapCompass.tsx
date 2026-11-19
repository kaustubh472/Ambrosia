export function MapCompass({northAngle=0}:{northAngle?:number}){
 return <div className="map-compass" role="img" aria-label="Map compass: north is up">
  <svg viewBox="0 0 80 80" aria-hidden="true">
   <text x="40" y="12" textAnchor="middle">N</text><text x="71" y="44" textAnchor="middle">E</text><text x="40" y="76" textAnchor="middle">S</text><text x="9" y="44" textAnchor="middle">W</text>
   <g transform={`rotate(${northAngle} 40 40)`}><circle cx="40" cy="40" r="22" fill="none" stroke="#9aaa91"/><path d="m40 17 6 17 17 6-17 6-6 17-6-17-17-6 17-6Z" fill="#315c43"/><path d="m40 17 6 17-6 6Z" fill="#d6b363"/></g>
  </svg>
 </div>
}
