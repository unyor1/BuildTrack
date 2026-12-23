import SiteLocationSearch from "./SiteLocationSearch"
import SiteLocationMap from "./SiteLocationMap"

export type SiteLocationFields = {
  location: string
  site_lat: string
  site_lng: string
  site_radius_m: string
}

export default function SiteLocationEditor({ value, disabled, locating, errors, onChange, onUseCurrentLocation }: {
  value: SiteLocationFields
  disabled: boolean
  locating: boolean
  errors: Partial<Record<keyof SiteLocationFields, string>>
  onChange: (patch: Partial<SiteLocationFields>) => void
  onUseCurrentLocation: () => void
}) {
  const locked = disabled || locating
  const input = "mt-1 min-h-10 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal text-fg"
  const hasLocation = Boolean(value.location || value.site_lat || value.site_lng)
  return <fieldset className="space-y-4 rounded-2xl border border-line p-4">
    <legend className="px-1 text-xs font-bold uppercase tracking-wider text-brand-text">Site location <span className="font-normal normal-case tracking-normal text-fg-muted">(optional)</span></legend>
    <SiteLocationSearch
      address={value.location}
      error={errors.location}
      disabled={locked}
      onAddressChange={location => onChange({ location })}
      onSelect={place => onChange({ location: place.label.slice(0, 200), site_lat: place.lat.toFixed(6), site_lng: place.lng.toFixed(6) })}
    />
    <div className="flex items-center justify-between gap-3">
      <button type="button" disabled={locked} className="inline-flex min-h-8 items-center gap-1.5 text-xs font-bold text-brand-text hover:underline disabled:opacity-50" onClick={onUseCurrentLocation}>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4" aria-hidden="true"><circle cx="10" cy="10" r="5.5" /><circle cx="10" cy="10" r="1.5" /><path d="M10 1v3m0 12v3M1 10h3m12 0h3" /></svg>
        {locating ? "Finding your location..." : "Use current location"}
      </button>
      {hasLocation ? <button type="button" disabled={locked} className="min-h-8 text-xs font-semibold text-fg-muted hover:text-danger-fg disabled:opacity-50" onClick={() => onChange({ location: "", site_lat: "", site_lng: "" })}>Clear location</button> : null}
    </div>
    <SiteLocationMap latitude={value.site_lat} longitude={value.site_lng} radius={value.site_radius_m} disabled={locked} onChange={point => onChange({ site_lat: point.lat.toFixed(6), site_lng: point.lng.toFixed(6) })} />
    <div className="grid items-start gap-3 rounded-xl bg-surface-muted p-3 sm:grid-cols-[9rem_1fr]">
      <label className="block text-xs font-semibold">Site radius (metres)
        <input type="number" min={20} max={5000} step={1} disabled={locked} className={input} value={value.site_radius_m} aria-invalid={Boolean(errors.site_radius_m)} onChange={event => onChange({ site_radius_m: event.target.value })} />
        {errors.site_radius_m ? <span role="alert" className="mt-1 block text-xs font-normal text-danger-fg">{errors.site_radius_m}</span> : null}
      </label>
      <p className="text-xs leading-relaxed text-fg-muted sm:pt-5">The shaded area marks the site boundary. Photos are labelled “At the site” or “Away from site”; uploads are never blocked.</p>
    </div>
    <details open={errors.site_lat ? true : undefined} className="border-t border-line pt-3">
      <summary className="w-fit cursor-pointer text-xs font-semibold text-fg-muted">Manual coordinates</summary>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold">Latitude<input className={input} disabled={locked} inputMode="decimal" value={value.site_lat} aria-invalid={Boolean(errors.site_lat)} onChange={event => onChange({ site_lat: event.target.value })} placeholder="14.540211" /></label>
        <label className="block text-xs font-semibold">Longitude<input className={input} disabled={locked} inputMode="decimal" value={value.site_lng} aria-invalid={Boolean(errors.site_lat)} onChange={event => onChange({ site_lng: event.target.value })} placeholder="121.110062" /></label>
      </div>
      {errors.site_lat ? <p role="alert" className="mt-1 text-xs text-danger-fg">{errors.site_lat}</p> : null}
    </details>
  </fieldset>
}
