import { useEffect, useId, useRef, useState } from "react"
import * as L from "leaflet"
import "leaflet/dist/leaflet.css"
import "./SiteLocationMap.css"

type SitePoint = { lat: number; lng: number }
type Props = {
  latitude: string
  longitude: string
  radius: string
  disabled?: boolean
  onChange: (point: SitePoint) => void
}

function readPoint(latitude: string, longitude: string): SitePoint | null {
  if (!latitude.trim() || !longitude.trim()) return null
  const lat = Number(latitude), lng = Number(longitude)
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

export default function SiteLocationMap(props: Props) {
  const helpId = useId()
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const circleRef = useRef<L.Circle | null>(null)
  const lastPoint = useRef<SitePoint | null>(null)
  const latest = useRef(props)
  latest.current = props
  const [tileError, setTileError] = useState(false)
  const point = readPoint(props.latitude, props.longitude)
  const radius = Number(props.radius)
  const validRadius = Number.isFinite(radius) && radius >= 20 && radius <= 5000

  const choosePoint = (position: L.LatLng) => {
    if (latest.current.disabled) return
    const wrapped = position.wrap()
    const next = { lat: Number(wrapped.lat.toFixed(6)), lng: Number(wrapped.lng.toFixed(6)) }
    lastPoint.current = next
    latest.current.onChange(next)
  }

  useEffect(() => {
    if (!container.current) return
    const initial = readPoint(latest.current.latitude, latest.current.longitude)
    const map = L.map(container.current, { scrollWheelZoom: false, worldCopyJump: true, doubleClickZoom: false })
      .setView(initial ? [initial.lat, initial.lng] : [12.8797, 121.774], initial ? 16 : 5)
    mapRef.current = map
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
      referrerPolicy: "strict-origin-when-cross-origin",
    }).on("loading", () => setTileError(false)).on("tileerror", () => setTileError(true)).addTo(map)
    map.on("click", (event: L.LeafletMouseEvent) => choosePoint(event.latlng))
    // The form can change width as results open or the viewport changes.
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      map.remove()
      mapRef.current = null
      markerRef.current = null
      circleRef.current = null
      lastPoint.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!point) {
      markerRef.current?.remove()
      circleRef.current?.remove()
      markerRef.current = null
      circleRef.current = null
      lastPoint.current = null
      return
    }
    const coordinates: L.LatLngExpression = [point.lat, point.lng]
    if (!markerRef.current) {
      const icon = L.divIcon({
        className: "bt-site-pin",
        html: '<svg viewBox="0 0 32 44" width="32" height="44" aria-hidden="true"><path d="M16 42C12 35 2 26 2 16a14 14 0 0 1 28 0c0 10-10 19-14 26Z" fill="#9e1f93" stroke="white" stroke-width="2"/><circle cx="16" cy="16" r="5" fill="white"/></svg>',
        iconSize: [32, 44],
        iconAnchor: [16, 42],
      })
      const marker = L.marker(coordinates, { icon, draggable: !props.disabled, title: "Site location pin. Drag to adjust.", alt: "Site location" }).addTo(map)
      marker.on("drag", () => circleRef.current?.setLatLng(marker.getLatLng()))
      marker.on("dragend", () => choosePoint(marker.getLatLng()))
      markerRef.current = marker
    } else markerRef.current.setLatLng(coordinates)
    if (props.disabled) markerRef.current.dragging?.disable()
    else markerRef.current.dragging?.enable()

    if (validRadius) {
      if (!circleRef.current) circleRef.current = L.circle(coordinates, { radius, color: "#9e1f93", weight: 2, fillOpacity: 0.12, interactive: false }).addTo(map)
      else circleRef.current.setLatLng(coordinates).setRadius(radius)
    } else {
      circleRef.current?.remove()
      circleRef.current = null
    }
    if (!lastPoint.current || lastPoint.current.lat !== point.lat || lastPoint.current.lng !== point.lng) {
      if (circleRef.current) map.fitBounds(circleRef.current.getBounds(), { padding: [30, 30], maxZoom: 18, animate: false })
      else map.setView(coordinates, 16, { animate: false })
    }
    lastPoint.current = point
  }, [props.latitude, props.longitude, props.radius, props.disabled])

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold">Confirm the exact site</p>
      <button type="button" disabled={props.disabled || !point} className="min-h-8 text-xs font-bold text-brand-text hover:underline disabled:opacity-50" onClick={() => {
        const map = mapRef.current
        if (!map || !point) return
        if (circleRef.current) map.fitBounds(circleRef.current.getBounds(), { padding: [30, 30], maxZoom: 18 })
        else map.setView([point.lat, point.lng], 16)
      }}>Recenter</button>
    </div>
    <p id={helpId} className="text-xs text-fg-muted">Click the map or drag the pin to your site.<span className="sr-only"> Use arrow keys to move the map, then press Enter to place the pin at the center.</span></p>
    <div ref={container} role="region" tabIndex={0} aria-label="Site location map" aria-describedby={helpId} className="bt-site-map relative isolate z-0 h-64 w-full overflow-hidden rounded-xl border border-line sm:h-72" onKeyDown={event => {
      if (event.key !== "Enter" || event.target !== event.currentTarget) return
      event.preventDefault()
      event.stopPropagation()
      const center = mapRef.current?.getCenter()
      if (center) choosePoint(center)
    }} />
    {tileError ? <p role="status" className="text-xs text-danger-fg">Map tiles could not load. Check your connection. You can still search or enter coordinates below.</p> : null}
    <p aria-live="polite" className="text-xs text-fg-muted">{point ? <>Site pin selected.<span className="sr-only"> {point.lat.toFixed(6)}, {point.lng.toFixed(6)}</span></> : "No site pin selected yet."}</p>
  </div>
}
