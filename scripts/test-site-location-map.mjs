import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import ts from "typescript"

// Exercise the real React/Leaflet bridge without changing saved project data.
const states = [], refs = [], effectSlots = []
let stateIndex = 0, refIndex = 0, effectIndex = 0, tree, pending = [], map, marker, circle, disconnected = false
const calls = { fits: 0, changes: [], circles: [], tiles: [] }
const react = {
  useId: () => "map-help",
  useState(initial) {
    const i = stateIndex++
    if (!(i in states)) states[i] = initial
    return [states[i], value => { states[i] = typeof value === "function" ? value(states[i]) : value }]
  },
  useRef(initial) { return refs[refIndex++] ??= { current: initial } },
  useEffect(run, deps) {
    const i = effectIndex++, previous = effectSlots[i]
    if (!previous || deps.some((value, index) => value !== previous.deps[index])) pending.push(() => {
      previous?.cleanup?.()
      effectSlots[i] = { deps, cleanup: run() }
    })
  },
}
const position = (lat, lng) => ({ lat, lng, wrap: () => position(lat, ((lng + 180) % 360 + 360) % 360 - 180) })
const layer = coordinates => ({
  point: position(...coordinates), handlers: {}, removed: false,
  on(event, handler) { this.handlers[event] = handler; return this },
  addTo() { return this },
  setLatLng(value) { this.point = Array.isArray(value) ? position(...value) : value; return this },
  getLatLng() { return this.point },
  remove() { this.removed = true },
})
const leaflet = {
  map: () => (map = {
    handlers: {}, removed: false,
    setView(point, zoom) { this.view = point; this.zoom = zoom; return this },
    on(event, handler) { this.handlers[event] = handler; return this },
    fitBounds() { calls.fits++ }, invalidateSize() {}, remove() { this.removed = true },
    getCenter: () => position(14.6, 121.1),
  }),
  tileLayer: (url, options) => { calls.tiles.push({ url, options }); return layer([0, 0]) },
  divIcon: value => value,
  marker: (coordinates, options) => {
    marker = layer(coordinates)
    marker.draggable = options.draggable
    marker.dragging = { enable() { marker.draggable = true }, disable() { marker.draggable = false } }
    return marker
  },
  circle: (coordinates, options) => {
    circle = layer(coordinates)
    circle.radius = options.radius
    circle.setRadius = radius => { circle.radius = radius; return circle }
    circle.getBounds = () => ({})
    calls.circles.push(circle)
    return circle
  },
}
globalThis.ResizeObserver = class { observe() {} disconnect() { disconnected = true } }
const jsx = (type, props) => ({ type, props: props || {} })
const modules = { react, leaflet, "react/jsx-runtime": { jsx, jsxs: jsx } }
const source = readFileSync(new URL("../src/components/SiteLocationMap.tsx", import.meta.url), "utf8")
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
const output = { exports: {} }
new Function("require", "exports", compiled)(name => modules[name] || {}, output.exports)
const props = { latitude: "", longitude: "", radius: "150", disabled: false, onChange(point) {
  calls.changes.push(point)
  props.latitude = point.lat.toFixed(6)
  props.longitude = point.lng.toFixed(6)
} }
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === "object" ? [node, ...nodes(node.props?.children)] : []
const text = node => Array.isArray(node) ? node.map(text).join("") : node && typeof node === "object" ? text(node.props?.children) : String(node ?? "")
const render = () => {
  stateIndex = refIndex = effectIndex = 0
  pending = []
  tree = output.exports.default(props)
  nodes(tree).find(node => node.props.ref)?.props.ref && (nodes(tree).find(node => node.props.ref).props.ref.current = {})
  pending.forEach(run => run())
}
render()
assert.deepEqual(map.view, [12.8797, 121.774])
assert.equal(calls.changes.length, 0, "The default map center must not set a project location")
assert.equal(marker, undefined)
assert.equal(calls.tiles[0].url, "https://tile.openstreetmap.org/{z}/{x}/{y}.png")
assert.match(calls.tiles[0].options.attribution, /OpenStreetMap contributors/)
map.handlers.click({ latlng: position(14.5402114, 121.1100624) })
render()
assert.equal(props.latitude, "14.540211")
assert.equal(props.longitude, "121.110062")
assert.equal(circle.radius, 150)
assert.equal(marker.draggable, true)

marker.point = position(14.541, 121.111)
marker.handlers.drag()
assert.equal(circle.point.lat, 14.541, "The radius circle should follow the moving pin")
marker.handlers.dragend()
render()
assert.equal(props.latitude, "14.541000")
assert.equal(props.longitude, "121.111000")

const previousFits = calls.fits
props.latitude = "14.646377"
props.longitude = "121.050007"
render()
assert.equal(calls.fits, previousFits + 1, "Search/current-location/manual edits must recenter the map")
assert.equal(marker.point.lat, 14.646377)
assert.equal(calls.changes.length, 2, "Updating map props must not write coordinates back again")
props.radius = "350"
render()
assert.equal(circle.radius, 350)
assert.equal(props.latitude, "14.646377")
props.radius = ""
render()
assert.equal(circle.removed, true, "Invalid radius must not render an incorrect circle")

props.disabled = true
render()
assert.equal(marker.draggable, false)
map.handlers.click({ latlng: position(1, 2) })
marker.handlers.dragend()
assert.equal(calls.changes.length, 2, "Saving must block pin edits")
props.disabled = false
render()
const mapRegion = nodes(tree).find(node => node.props["aria-label"] === "Site location map")
mapRegion.props.onKeyDown({ key: "Enter", target: mapRegion, currentTarget: mapRegion, preventDefault() {}, stopPropagation() {} })
render()
assert.equal(props.latitude, "14.600000")
assert.equal(props.longitude, "121.100000")

map.handlers.click({ latlng: position(0, 190) })
render()
assert.equal(props.longitude, "-170.000000", "Wrapped map clicks must produce valid longitude")
props.latitude = ""
props.longitude = ""
render()
assert.equal(marker.removed, true)
effectSlots.forEach(effect => effect.cleanup?.())
assert.equal(map.removed, true)
assert.equal(disconnected, true)
console.log("Site location map: click, drag, search/coordinate sync, radius, empty state, disabled edits and cleanup passed")
