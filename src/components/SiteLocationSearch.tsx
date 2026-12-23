import { useEffect, useId, useRef, useState } from "react"
import { searchSiteLocations, siteLocationSearchConfigured, type SiteLocationResult } from "../lib/siteLocationSearch"
import { buttonSecondary } from "./ui/PageParts"

export default function SiteLocationSearch({ address, disabled, error: addressError, onAddressChange, onSelect }: {
  address: string
  disabled?: boolean
  error?: string
  onAddressChange: (address: string) => void
  onSelect: (place: SiteLocationResult) => void
}) {
  const id = useId()
  const [results, setResults] = useState<SiteLocationResult[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => { request.current?.abort(); request.current = null }, [])
  useEffect(() => {
    request.current?.abort()
    request.current = null
    setLoading(false)
    setResults(null)
    setError("")
  }, [address])

  const search = async () => {
    if (disabled || request.current || !siteLocationSearchConfigured) return
    setError("")
    setResults(null)
    if (address.trim().length < 3) {
      setError("Enter at least 3 characters to search.")
      return
    }
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    const timeout = window.setTimeout(() => controller.abort(), 12_000)
    try {
      const places = await searchSiteLocations(address, controller.signal)
      if (request.current === controller) setResults(places)
    } catch (reason) {
      if (request.current === controller) setError(controller.signal.aborted
        ? "Search timed out. Please try again."
        : reason instanceof TypeError ? "Could not connect to address search. Check your connection and retry."
        : reason instanceof Error ? reason.message : "Could not search for this address. Please try again.")
    } finally {
      window.clearTimeout(timeout)
      if (request.current === controller) {
        request.current = null
        setLoading(false)
      }
    }
  }

  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="text-sm font-semibold">Site address</label>
      <span className="rounded-full border border-line bg-surface-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fg-muted">Philippines</span>
    </div>
    <div className="flex gap-2">
      <input
        id={id}
        type="search"
        autoComplete="off"
        maxLength={200}
        value={address}
        disabled={disabled}
        placeholder="Street or landmark, barangay, city, province"
        aria-describedby={`${id}-help${addressError ? ` ${id}-error` : ""}`}
        aria-invalid={Boolean(addressError)}
        className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-brand"
        onChange={event => {
          request.current?.abort()
          request.current = null
          setLoading(false)
          setResults(null)
          setError("")
          onAddressChange(event.target.value)
        }}
        onKeyDown={event => {
          if (event.key === "Enter") {
            event.preventDefault()
            event.stopPropagation()
            if (!event.nativeEvent.isComposing) void search()
          }
        }}
      />
      <button type="button" className={buttonSecondary} disabled={disabled || loading || !siteLocationSearchConfigured || address.trim().length < 3} onClick={() => void search()}>{loading ? "Searching..." : "Search"}</button>
    </div>
    <p id={`${id}-help`} className="text-xs leading-relaxed text-fg-muted">Include the barangay, city or municipality, and province for a closer match.</p>
    {addressError ? <p id={`${id}-error`} className="text-xs text-danger-fg">{addressError}</p> : null}
    {!siteLocationSearchConfigured ? <p className="rounded-lg bg-surface-muted px-3 py-2 text-xs text-fg-muted">Address search is not connected yet. You can enter the address and place the pin on the map.</p> : null}
    <div role="status" aria-live="polite" aria-atomic="true" className="text-xs text-fg-muted">
      {loading ? <p>Searching Philippine addresses...</p> : null}
      {error ? <p className="text-danger-fg">{error}</p> : null}
      {results !== null ? <p>{results.length ? `${results.length} matches. Choose your site below.` : "No matching addresses found. Add the barangay, city and province, or place the pin on the map."}</p> : null}
    </div>
    {results?.length ? <ul aria-label="Address search results" className="max-h-60 divide-y divide-line overflow-y-auto rounded-xl border border-line">
      {results.map((place, index) => <li key={`${place.lat}:${place.lng}:${index}`}>
        <button type="button" disabled={disabled} className="w-full space-y-1 px-3 py-3 text-left hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-brand" onClick={() => {
          onSelect(place)
          setResults(null)
        }}>
          <span className="block break-words text-sm font-semibold">{place.title}</span>
          {place.context ? <span className="block break-words text-xs leading-relaxed text-fg-muted">{place.context}</span> : null}
          <span className="inline-block rounded-md bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-fg-muted">{place.precision}</span>
        </button>
      </li>)}
    </ul> : null}
    <p className="text-[10px] text-fg-muted">Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline">Geoapify</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap contributors</a></p>
  </div>
}
