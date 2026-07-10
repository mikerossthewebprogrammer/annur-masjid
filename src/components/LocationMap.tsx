import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { T } from '../i18n'

const MASJID_LOCATION: L.LatLngExpression = [24.707614, 90.20485]
const DIRECTIONS_URL = 'https://www.google.com/maps/dir/?api=1&destination=24.707614%2C90.204850'

export function LocationMap() {
  const mapNodeRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<L.Map | null>(null)

  useEffect(() => {
    if (!mapNodeRef.current || mapInstanceRef.current) return

    const map = L.map(mapNodeRef.current, {
      center: MASJID_LOCATION,
      zoom: 17,
      scrollWheelZoom: false,
      zoomControl: true,
    })

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Imagery &copy; <a href="https://www.esri.com/">Esri</a>, Vantor, Earthstar Geographics',
      maxZoom: 19,
    }).addTo(map)

    const mosqueIcon = L.divIcon({
      className: 'masjid-map-marker',
      html: `
        <span class="masjid-map-marker__pulse"></span>
        <span class="masjid-map-marker__pin">
          <svg viewBox="0 0 42 42" aria-hidden="true">
            <path d="M10 30V18h22v12M7 30h28M14 18v-5h14v5M18 13c0-5 3-8 3-8s3 3 3 8M11 18V9M8 9h6" />
            <path class="masjid-map-marker__moon" d="M28 6a5 5 0 1 0 5 7 6 6 0 1 1-5-7Z" />
          </svg>
        </span>
      `,
      iconSize: [56, 72],
      iconAnchor: [28, 66],
      tooltipAnchor: [0, -62],
    })

    L.marker(MASJID_LOCATION, {
      icon: mosqueIcon,
      title: T.mapTitle,
      alt: T.mapTitle,
      keyboard: true,
    })
      .addTo(map)
      .bindTooltip('সোনারগাঁও সরকারবাড়ী জামে মসজিদ', {
        permanent: true,
        direction: 'top',
        className: 'masjid-map-tooltip',
        opacity: 1,
      })

    mapInstanceRef.current = map

    return () => {
      map.remove()
      mapInstanceRef.current = null
    }
  }, [])

  return (
    <div className="location-map" role="region" aria-label={T.mapOpenLabel}>
      <div ref={mapNodeRef} className="location-map__canvas" />
      <span className="location-map__note">{T.mapInteractiveLabel}</span>
      <a
        className="location-map__action"
        href={DIRECTIONS_URL}
        target="_blank"
        rel="noreferrer"
        aria-label={T.mapDirectionsLabel}
      >
        {T.mapOpenAction}
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M7 4h9v9M16 4 8 12M13 10v5H4V6h5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </a>
    </div>
  )
}
