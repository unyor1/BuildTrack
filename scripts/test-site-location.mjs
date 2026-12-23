import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import ts from "typescript"

const source = path => readFileSync(new URL(path, import.meta.url), "utf8")
const compiled = ts.transpileModule(source("../src/lib/siteLocationSearch.ts"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const loadService = async key => import(`data:text/javascript;base64,${Buffer.from(compiled.replaceAll("import.meta.env", JSON.stringify({ VITE_GEOAPIFY_API_KEY: key }))).toString("base64")}`)
const { parseSiteLocations, searchSiteLocations } = await loadService("test-key")
const feature = (coordinates, properties = {}) => ({ geometry: { type: "Point", coordinates }, properties })
const place = { label: "Quezon City Hall, Diliman, Quezon City, Metro Manila, Philippines", title: "Quezon City Hall", context: "Diliman, Quezon City, Metro Manila, Philippines", precision: "Place match", lat: 14.6463769, lng: 121.0500069 }
const payload = { features: [feature([place.lng, place.lat], { name: "Quezon City Hall", suburb: "Diliman", city: "Quezon City", state: "Metro Manila", country: "Philippines", result_type: "amenity", rank: { confidence: 1 } })] }
assert.deepEqual(parseSiteLocations(payload), [place], "GeoJSON longitude/latitude must not be reversed")
assert.deepEqual(parseSiteLocations({ features: [feature([0, 0], { name: "Origin" }), feature([181, 91], { name: "Invalid" }), feature([null, 1], { name: "Invalid" }), feature([1, 2]), ...payload.features, ...payload.features] }), [{ label: "Origin", title: "Origin", context: "", precision: "Area match", lat: 0, lng: 0 }, place])
const localAddress = parseSiteLocations({ features: [feature([121.1, 14.3], { housenumber: "12", street: "Mabini Street", quarter: "Barangay San Antonio", city: "Biñan", county: "Laguna", state: "Calabarzon", country: "Philippines", result_type: "street", rank: { confidence: 0.5 } })] })[0]
assert.match(localAddress.context, /Barangay San Antonio, Biñan, Laguna/)
assert.equal(localAddress.precision, "Approximate match", "A weak match must not look like an exact building match")
assert.equal(localAddress.title, "12 Mabini Street")
assert.equal(parseSiteLocations({ features: [feature([1, 2], { name: "Mabini", result_type: "street" })] })[0].precision, "Street match")
assert.deepEqual(parseSiteLocations({ features: [] }), [])
assert.throws(() => parseSiteLocations({ error: "unavailable" }), /unexpected response/)

const realFetch = globalThis.fetch
const realNow = Date.now
let time = 10_000, calls = 0
globalThis.window = { location: { origin: "http://localhost:8443" }, setTimeout, clearTimeout }
Date.now = () => time
try {
  globalThis.fetch = async (url, options) => {
    calls++
    assert.equal(url.origin, "https://api.geoapify.com")
    assert.equal(url.searchParams.get("text"), "Quezon City Hall")
    assert.equal(url.searchParams.get("filter"), "countrycode:ph")
    assert.equal(url.searchParams.get("bias"), "countrycode:ph")
    assert.equal(url.searchParams.get("apiKey"), "test-key")
    assert.equal(options.credentials, "omit")
    return { ok: true, json: async () => payload }
  }
  const signal = new AbortController().signal
  await assert.rejects(searchSiteLocations("ab", signal), /at least 3/)
  assert.equal(calls, 0)
  assert.deepEqual(await searchSiteLocations(" Quezon City Hall ", signal), [place])
  assert.deepEqual(await searchSiteLocations("quezon city hall", signal), [place])
  assert.equal(calls, 1, "Repeated searches should use cached results")
  await assert.rejects(searchSiteLocations("Manila", signal), /wait a moment/)
  time += 1100
  globalThis.fetch = async () => ({ ok: false, status: 429 })
  await assert.rejects(searchSiteLocations("Manila", signal), /limit reached/)
  time += 1100
  globalThis.fetch = async () => ({ ok: false, status: 403 })
  await assert.rejects(searchSiteLocations("Manila", signal), /authorized/)
  time += 1100
  globalThis.fetch = async () => ({ ok: false, status: 503 })
  await assert.rejects(searchSiteLocations("Manila", signal), /unavailable/)
  time += 1100
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [] }) })
  assert.deepEqual(await searchSiteLocations("Unknown place", signal), [])
  const missing = await loadService("")
  assert.equal(missing.siteLocationSearchConfigured, false)
  await assert.rejects(missing.searchSiteLocations("Manila", signal), /not connected/)
} finally {
  globalThis.fetch = realFetch
  Date.now = realNow
}

// Exercise the actual search control without a live account or project writes.
const states = [], refs = []
let cursor = 0, refCursor = 0, tree, result = null, serviceCalls = 0, resolveSearch
const react = {
  useId: () => "site-search",
  useState(initial) {
    const index = cursor++
    if (!(index in states)) states[index] = initial
    return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value }]
  },
  useRef(initial) { const index = refCursor++; return refs[index] ??= { current: initial } },
  useEffect() {},
}
const jsx = (type, props) => ({ type, props: props || {} })
const modules = {
  react,
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "./ui/PageParts": { buttonSecondary: "secondary" },
  "../lib/siteLocationSearch": { siteLocationSearchConfigured: true, searchSiteLocations: async () => { serviceCalls++; return new Promise(resolve => { resolveSearch = resolve }) } },
}
const output = { exports: {} }
const componentCode = ts.transpileModule(source("../src/components/SiteLocationSearch.tsx"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
new Function("require", "exports", componentCode)(name => modules[name], output.exports)
const props = { address: "", onAddressChange: value => { props.address = value }, onSelect: selected => { result = selected; props.address = selected.label } }
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === "object" ? [node, ...nodes(node.props?.children)] : []
const render = () => { cursor = 0; refCursor = 0; tree = output.exports.default(props) }
const input = () => nodes(tree).find(node => node.type === "input")
const searchButton = () => nodes(tree).find(node => node.type === "button")
const settle = () => new Promise(resolve => setImmediate(resolve))
render()
assert.equal(searchButton().props.disabled, true)
input().props.onChange({ target: { value: "Quezon City Hall" } })
render()
let prevented = false
input().props.onKeyDown({ key: "Enter", preventDefault() { prevented = true }, stopPropagation() {}, nativeEvent: { isComposing: false } })
assert.equal(prevented, true, "Enter must search without submitting the project form")
render()
assert.equal(searchButton().props.disabled, true)
resolveSearch([place])
await settle()
render()
nodes(tree).find(node => node.type === "li").props.children.props.onClick()
render()
assert.deepEqual(result, place)
assert.equal(props.address, place.label)
assert.ok(!nodes(tree).some(node => node.type === "a" && node.props.href.includes("mlat=")), "The embedded map replaces the redundant external map link")
assert.ok(!nodes(tree).some(node => node.type === "li"), "Choosing a result closes the result list")

input().props.onChange({ target: { value: "Old query" } })
render()
searchButton().props.onClick()
render()
input().props.onChange({ target: { value: "New query" } })
resolveSearch([place])
await settle()
render()
assert.equal(input().props.value, "New query")
assert.ok(!nodes(tree).some(node => node.type === "li"), "Results from an older query must be discarded")
props.disabled = true
render()
searchButton().props.onClick()
assert.equal(serviceCalls, 2, "Saving must disable searches")
console.log("Site location search: coordinates, validation, caching, service failures, Enter, selection and stale results passed")

const editorOutput = { exports: {} }
function SearchControl() {}
function MapControl() {}
const editorModules = { "react/jsx-runtime": { jsx, jsxs: jsx }, "./SiteLocationSearch": { default: SearchControl }, "./SiteLocationMap": { default: MapControl } }
const editorCode = ts.transpileModule(source("../src/components/SiteLocationEditor.tsx"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
new Function("require", "exports", editorCode)(name => editorModules[name], editorOutput.exports)
const editorValue = { location: "", site_lat: "", site_lng: "", site_radius_m: "150" }
const editorProps = { value: editorValue, errors: {}, disabled: false, locating: false, onChange: patch => Object.assign(editorValue, patch), onUseCurrentLocation() {} }
const renderEditor = () => editorOutput.exports.default(editorProps)
let editor = renderEditor()
assert.ok(!nodes(editor).find(node => node.type === "details").props.open, "Manual coordinates should be collapsed by default")
nodes(editor).find(node => node.type === SearchControl).props.onSelect(place)
editor = renderEditor()
assert.equal(editorValue.location, place.label)
assert.equal(editorValue.site_lat, "14.646377")
assert.equal(editorValue.site_lng, "121.050007")
assert.equal(editorValue.site_radius_m, "150", "Searching must preserve the chosen radius")
nodes(editor).find(node => node.type === MapControl).props.onChange({ lat: 14.65, lng: 121.06 })
editor = renderEditor()
assert.equal(editorValue.location, place.label, "Moving the pin must preserve the address")
const childText = node => Array.isArray(node) ? node.map(childText).join("") : node && typeof node === "object" ? childText(node.props?.children) : String(node ?? "")
nodes(editor).find(node => node.type === "button" && childText(node) === "Clear location").props.onClick()
assert.deepEqual(editorValue, { location: "", site_lat: "", site_lng: "", site_radius_m: "150" })
editorProps.errors = { site_lat: "Enter both coordinates" }
assert.equal(nodes(renderEditor()).find(node => node.type === "details").props.open, true, "Coordinate errors must be visible")
console.log("Site location editor: selection, pin adjustment, collapsed coordinates and clearing optional location passed")

if (process.argv.includes("--live")) {
  const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8")
  const key = env.match(/^VITE_GEOAPIFY_API_KEY=(.*)$/m)?.[1].trim()
  assert.ok(key, "Configure VITE_GEOAPIFY_API_KEY before live verification")
  const live = await loadService(key)
  const results = await live.searchSiteLocations("Quezon City Hall, Diliman, Quezon City, Metro Manila", AbortSignal.timeout(12000))
  assert.ok(results.length && results.some(result => /Quezon City Hall/.test(result.label)))
  console.log(`Live Geoapify lookup passed: ${results.length} Philippine results`)
  const response = await fetch("http://localhost:8443/src/lib/siteLocationSearch.ts", { signal: AbortSignal.timeout(4000) })
  assert.equal(response.status, 200)
  assert.ok((await response.text()).includes(key), "The running Vite server must load the configured Geoapify key")
  console.log("Running preview has loaded the local Geoapify configuration")
}
