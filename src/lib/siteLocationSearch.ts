export type SiteLocationResult = {
  label: string
  title: string
  context: string
  precision: string
  lat: number
  lng: number
}

const apiKey = import.meta.env?.VITE_GEOAPIFY_API_KEY?.trim() || ""
export const siteLocationSearchConfigured = Boolean(apiKey)
const cache = new Map<string, SiteLocationResult[]>()
let lastRequestAt = 0

const text = (value: unknown): string => typeof value === "string" ? value.trim() : ""
const uniqueParts = (parts: unknown[]): string[] => [...new Map(parts.map(text).filter(Boolean).map(part => [part.toLocaleLowerCase(), part])).values()]

export function parseSiteLocations(data: unknown): SiteLocationResult[] {
  if (!data || typeof data !== "object" || !("features" in data) || !Array.isArray(data.features)) {
    throw new Error("Location search returned an unexpected response. Please try again.")
  }
  const results: SiteLocationResult[] = []
  for (const feature of data.features) {
    const coordinates = feature?.geometry?.coordinates
    const p = feature?.properties
    if (feature?.geometry?.type !== "Point" || !Array.isArray(coordinates) || !p) continue
    const [lng, lat] = coordinates
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue
    // Barangays may appear as suburb, quarter, neighbourhood or district in
    // upstream data. Keep supplied names; don't invent missing divisions.
    const street = [text(p.housenumber), text(p.street)].filter(Boolean).join(" ")
    const locality = text(p.suburb) || text(p.quarter) || text(p.neighbourhood) || text(p.district)
    const city = text(p.city) || text(p.town) || text(p.municipality) || text(p.village)
    const title = text(p.address_line1) || text(p.name) || street || locality || city || text(p.formatted)
    const context = uniqueParts([locality, city, p.county, p.state, p.postcode, p.country]).filter(part => part.toLocaleLowerCase() !== title.toLocaleLowerCase()).join(", ")
    const label = uniqueParts([p.name, street || p.address_line1, locality, city, p.county, p.state, p.postcode, p.country]).join(", ") || text(p.formatted)
    if (!label || results.some(result => result.label === label && result.lat === lat && result.lng === lng)) continue
    const confidence = p.rank?.confidence
    const approximate = typeof confidence === "number" && confidence < 0.7
    const precision = approximate ? "Approximate match" : p.result_type === "building" ? "Building match" : p.result_type === "amenity" ? "Place match" : p.result_type === "street" ? "Street match" : "Area match"
    results.push({ label, title: title || label, context, precision, lat, lng })
    if (results.length === 5) break
  }
  return results
}

export async function searchSiteLocations(query: string, signal: AbortSignal): Promise<SiteLocationResult[]> {
  const trimmed = query.trim().replace(/\s+/g, " ")
  if (trimmed.length < 3) throw new Error("Enter at least 3 characters to search.")
  if (!siteLocationSearchConfigured) throw new Error("Address search is not connected yet. You can still enter an address and choose the site on the map.")
  const key = trimmed.toLocaleLowerCase()
  const cached = cache.get(key)
  if (cached) return cached
  if (Date.now() - lastRequestAt < 1000) throw new Error("Please wait a moment before searching again.")
  const url = new URL("https://api.geoapify.com/v1/geocode/search")
  url.searchParams.set("apiKey", apiKey)
  url.searchParams.set("text", trimmed)
  url.searchParams.set("filter", "countrycode:ph")
  url.searchParams.set("bias", "countrycode:ph")
  url.searchParams.set("format", "geojson")
  url.searchParams.set("limit", "5")
  url.searchParams.set("lang", "en")
  lastRequestAt = Date.now()
  const response = await fetch(url, { signal, credentials: "omit", headers: { Accept: "application/json" } })
  if (!response.ok) {
    throw new Error(response.status === 401 || response.status === 403
      ? "Address search could not be authorized. Ask an administrator to check its configuration."
      : response.status === 429 ? "Address search limit reached. Try later or choose the site on the map." : "Location search is unavailable. Please try again later.")
  }
  const results = parseSiteLocations(await response.json())
  signal.throwIfAborted()
  if (cache.size >= 50) cache.delete(cache.keys().next().value!)
  cache.set(key, results)
  return results
}
