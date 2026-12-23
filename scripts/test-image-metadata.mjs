import assert from "node:assert/strict"
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { exifCaptureTime, metadataFromExif, readImageMetadata, registerCameraImage, inheritImageMetadata, imageUploadMetadata, imageEvidenceStamp, storedImageMetadata } from "../src/lib/imageMetadata.ts"

// Real JPEG APP1/TIFF bytes: camera date with offset and GPS in EXIF. No mock parser.
function jpegWithExif() {
  const bytes = new Uint8Array(1024), view = new DataView(bytes.buffer)
  bytes.set([0x49, 0x49, 42, 0, 8, 0, 0, 0])
  let data = 170
  const ascii = value => { const encoded = new TextEncoder().encode(value + "\0"), offset = data; bytes.set(encoded, data); data += encoded.length; return { offset, length: encoded.length } }
  const rational = values => { const offset = data; for (const value of values) { view.setUint32(data, value, true); view.setUint32(data + 4, 1, true); data += 8 } return offset }
  const entry = (at, tag, type, count, value) => { view.setUint16(at, tag, true); view.setUint16(at + 2, type, true); view.setUint32(at + 4, count, true); view.setUint32(at + 8, value, true) }
  view.setUint16(8, 3, true)
  const make = ascii("Test Camera")
  entry(10, 0x010f, 2, make.length, make.offset)
  entry(22, 0x8769, 4, 1, 50)
  entry(34, 0x8825, 4, 1, 104)
  view.setUint16(50, 4, true)
  const date = ascii("2026:12:14 15:20:30"), offset = ascii("+08:00")
  entry(52, 0x9003, 2, date.length, date.offset)
  entry(64, 0x9011, 2, offset.length, offset.offset)
  entry(76, 0xa002, 4, 1, 4000)
  entry(88, 0xa003, 4, 1, 3000)
  view.setUint16(104, 5, true)
  entry(106, 1, 2, 2, 0x4e)
  entry(118, 2, 5, 3, rational([14, 30, 0]))
  entry(130, 3, 2, 2, 0x45)
  entry(142, 4, 5, 3, rational([121, 5, 0]))
  entry(154, 0x001f, 5, 1, rational([6]))
  const exif = new Uint8Array(6 + data)
  exif.set([0x45, 0x78, 0x69, 0x66, 0, 0]); exif.set(bytes.slice(0, data), 6)
  const jpeg = new Uint8Array(4 + 2 + exif.length + 2)
  jpeg.set([0xff, 0xd8, 0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255])
  jpeg.set(exif, 6); jpeg.set([0xff, 0xd9], jpeg.length - 2)
  return new File([jpeg], "original-site.jpg", { type: "image/jpeg", lastModified: Date.parse("2026-12-15T01:00:00Z") })
}
const original = jpegWithExif()
const metadata = await readImageMetadata(original)
assert.equal(metadata.capturedAt, "2026-12-14T07:20:30.000Z")
assert.equal(metadata.latitude, 14.5)
assert.ok(Math.abs(metadata.longitude - 121.0833333333) < 0.000001)
assert.equal(metadata.accuracyM, 6)
assert.equal(metadata.cameraMake, "Test Camera")
assert.equal(metadata.originalWidth, 4000)
assert.equal(metadata.originalHeight, 3000)
assert.equal(metadata.originalName, "original-site.jpg")
assert.equal(metadata.captureTimeSource, "exif")

const resized = inheritImageMetadata(original, new Blob(["resized jpeg"], { type: "image/jpeg" }), { width: 1600, height: 1200 })
const prepared = inheritImageMetadata(resized, new File([resized], "generated-name.jpg", { type: "image/jpeg" }))
const upload = await imageUploadMetadata(prepared, { source: "upload", stamp: { taken_at: "2026-12-15T01:00:00Z", lat: -30, lng: -80 } })
assert.equal(upload.buildtrack.originalName, original.name)
assert.equal(upload.buildtrack.originalSizeBytes, original.size)
assert.equal(upload.buildtrack.sizeBytes, prepared.size)
assert.deepEqual([upload.buildtrack.width, upload.buildtrack.height], [1600, 1200])
assert.equal(upload.buildtrack.capturedAt, metadata.capturedAt)
assert.equal(upload.buildtrack.latitude, metadata.latitude, "Uploaded images must use original GPS, not the uploader's position")
assert.equal(imageEvidenceStamp(upload).taken_at, metadata.capturedAt)

const queued = structuredClone({ file: prepared, metadata: upload })
const replay = await imageUploadMetadata(queued.file, { source: "upload", inherited: queued.metadata })
assert.deepEqual(replay, upload, "Metadata must survive IndexedDB structured cloning and offline replay")
assert.deepEqual(storedImageMetadata({ metadata: replay }), upload.buildtrack)

const plain = new File(["no exif"], "plain.webp", { type: "image/webp", lastModified: Date.parse("2020-01-01T00:00:00Z") })
const unknown = await imageUploadMetadata(plain, { stamp: { taken_at: "2026-12-15T02:00:00Z", lat: 14.5, lng: 121 } })
assert.equal(unknown.buildtrack.capturedAt, null)
assert.equal(unknown.buildtrack.latitude, null)
assert.equal(imageEvidenceStamp(unknown).lat, undefined)
assert.equal(imageEvidenceStamp(unknown).taken_at, "2026-12-15T02:00:00Z")
assert.equal(unknown.buildtrack.captureTimeSource, "not_recorded", "File modification time must never become capture time")
const noTimezone = metadataFromExif(plain, { DateTimeOriginal: "2026:12:14 15:20:30" })
assert.equal(noTimezone.capturedAt, null)
assert.match(noTimezone.capturedLocalTime, /timezone not recorded/)
assert.equal(exifCaptureTime({ DateTimeOriginal: "2026:02:31 12:00:00", OffsetTimeOriginal: "+08:00" }).capturedAt, null)
assert.equal(metadataFromExif(plain, { latitude: Infinity, longitude: 0 }).latitude, null)

const cameraStamp = { taken_at: "2026-12-15T03:00:00Z", lat: 14.5, lng: 121.1, accuracy_m: 8 }
const camera = registerCameraImage(new File(["camera jpeg"], "camera.jpg", { type: "image/jpeg" }), cameraStamp, { width: 1200, height: 1600 })
const cameraMetadata = await imageUploadMetadata(camera, { source: "camera", stamp: cameraStamp })
assert.equal(cameraMetadata.buildtrack.source, "camera")
assert.equal(cameraMetadata.buildtrack.capturedAt, "2026-12-15T03:00:00.000Z")
assert.equal(cameraMetadata.buildtrack.locationSource, "camera")
assert.equal(cameraMetadata.buildtrack.accuracyM, 8)
const privateProfile = await imageUploadMetadata(camera, { includeLocation: false })
assert.equal(privateProfile.buildtrack.latitude, null)
assert.equal(privateProfile.buildtrack.longitude, null)
assert.equal(privateProfile.buildtrack.locationSource, "not_recorded")
assert.equal(privateProfile.buildtrack.capturedAt, cameraMetadata.buildtrack.capturedAt)
const denied = registerCameraImage(new Blob(["camera"], { type: "image/jpeg" }), { taken_at: cameraStamp.taken_at }, { width: 10, height: 10 })
assert.equal((await imageUploadMetadata(denied)).buildtrack.latitude, null)
assert.equal(storedImageMetadata({ metadata: {} }), null, "Older images must not acquire invented original metadata")
const malformed = storedImageMetadata({ metadata: { buildtrack: { schemaVersion: 1, recordedAt: cameraStamp.taken_at, latitude: "14", longitude: undefined, width: Infinity } } })
assert.equal(malformed.latitude, null)
assert.equal(malformed.width, null, "Untrusted storage metadata must not crash the details viewer")

// Every upload boundary must send the metadata; preparing a File alone is insufficient.
let uploads = 0
function audit(folder) {
  for (const file of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, file.name)
    if (file.isDirectory()) { audit(path); continue }
    if (!/\.tsx?$/.test(file.name)) continue
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true)
    function visit(node) {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "upload") {
        uploads++
        const options = node.arguments[2]
        assert.ok(options && ts.isObjectLiteralExpression(options) && options.properties.some(property => property.name?.getText(source) === "metadata"), `${path}: image upload must carry metadata`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
}
audit(fileURLToPath(new URL("../src", import.meta.url)))
assert.ok(uploads >= 13)
console.log(`Image metadata: real EXIF/GPS parsing, timezone handling, compression, camera/denied GPS, privacy, offline replay and ${uploads} upload boundaries passed`)

// The actual details component: legacy files, permission/network errors, retry,
// and out-of-order responses must never show another photo's location.
const states = [], effects = []
let cursor = 0, effectIndex = 0, jobs = [], pendingInfo = [], tree
const react = {
  useState(initial) { const index = cursor++; if (!(index in states)) states[index] = initial; return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value }] },
  useEffect(fn, deps) { const index = effectIndex++, previous = effects[index]; if (!previous || deps.some((value, i) => value !== previous.deps[i])) jobs.push(() => { previous?.cleanup?.(); effects[index] = { deps, cleanup: fn() } }) },
}
const jsx = (type, props) => ({ type, props: props || {} })
const uiModules = {
  react, "react/jsx-runtime": { jsx, jsxs: jsx }, "../lib/imageMetadata": { storedImageMetadata },
  "../lib/photoGalleryModel": { photoTime: value => value || "Not recorded" },
  "../lib/supabase": { supabase: { storage: { from: () => ({ info: path => new Promise(resolve => pendingInfo.push({ path, resolve })) }) } } },
}
const componentCode = ts.transpileModule(readFileSync(new URL("../src/components/ImageMetadataDetails.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
const uiOutput = { exports: {} }
new Function("require", "exports", componentCode)(name => uiModules[name], uiOutput.exports)
const props = { bucket: "pin-photos", path: "photo-a.jpg" }
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === "object" ? [node, ...nodes(node.props.children)] : []
const content = node => Array.isArray(node) ? node.map(content).join(" ") : node && typeof node === "object" ? content(node.props.children) : String(node ?? "")
const renderDetails = () => { cursor = effectIndex = 0; jobs = []; tree = uiOutput.exports.default(props); jobs.forEach(run => run()) }
const tick = () => new Promise(resolve => setImmediate(resolve))
renderDetails()
assert.match(content(tree), /Loading image metadata/)
pendingInfo.shift().resolve({ data: { metadata: upload, size: prepared.size, contentType: "image/jpeg", createdAt: "2026-12-15T01:00:00Z" }, error: null })
await tick(); renderDetails()
assert.match(content(tree), /original-site.jpg/)
assert.match(content(tree), /14.500000, 121.083333/)
assert.match(content(tree), /1600 × 1200/)
props.path = "legacy.jpg"; renderDetails()
assert.doesNotMatch(content(tree), /original-site.jpg/)
pendingInfo.shift().resolve({ data: { metadata: {}, size: 100, contentType: "image/png" }, error: null })
await tick(); renderDetails()
assert.match(content(tree), /Extended metadata was not saved/)
assert.doesNotMatch(content(tree), /14.500000/)
props.path = "unavailable.jpg"; renderDetails()
pendingInfo.shift().resolve({ data: null, error: new Error("Denied") })
await tick(); renderDetails()
assert.match(content(tree), /Metadata could not be loaded/)
nodes(tree).find(node => node.type === "button").props.onClick(); renderDetails()
const stale = pendingInfo.shift()
props.path = "new-photo.jpg"; renderDetails()
pendingInfo.shift().resolve({ data: { metadata: { buildtrack: { ...cameraMetadata.buildtrack, originalName: "new-photo.jpg" } } }, error: null })
await tick(); renderDetails()
stale.resolve({ data: { metadata: upload }, error: null })
await tick(); renderDetails()
assert.match(content(tree), /new-photo.jpg/)
assert.doesNotMatch(content(tree), /original-site.jpg/)
effects.forEach(effect => effect.cleanup?.())
console.log("Image metadata viewer: capture/source/file details, legacy files, retry, permission errors and photo-switch races passed")

// Optional read-only verification against this repository's configured project.
// Uses the existing management credential, never prints it, never changes data.
if (process.argv.includes("--verify-storage")) {
  const secrets = new URL("../.env.secrets", import.meta.url)
  const token = process.env.SUPABASE_ACCESS_TOKEN || (existsSync(secrets) ? readFileSync(secrets, "utf8").match(/^SUPABASE_ACCESS_TOKEN=(.+)$/m)?.[1].trim() : "")
  assert.ok(token, "Hosted storage verification needs the existing SUPABASE_ACCESS_TOKEN")
  const response = await fetch("https://api.supabase.com/v1/projects/ruimjlhsfpaezkgfphsz/database/query", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ query: "select id,public,exists(select 1 from information_schema.columns where table_schema='storage' and table_name='objects' and column_name='user_metadata' and data_type='jsonb') as supports_metadata from storage.buckets where id in ('pin-photos','daily-photos','qa-evidence','issue-photos','snag-photos','blueprints','identity-docs','worker-photos','avatars') order by id" }),
  })
  assert.ok(response.ok, `Hosted storage verification returned HTTP ${response.status}`)
  const buckets = await response.json()
  assert.ok(buckets.length >= 8)
  for (const bucket of buckets) {
    assert.equal(bucket.supports_metadata, true)
    if (bucket.id !== "avatars") assert.equal(bucket.public, false, `${bucket.id} must keep project/identity metadata private`)
  }
  console.log(`Hosted storage query passed: custom metadata supported and ${buckets.length} bucket privacy settings verified`)
}
