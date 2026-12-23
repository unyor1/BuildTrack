import exifr from "exifr"
import type { PhotoStamp, CaptureSource } from "./photoStamp"

export type ImageMetadata = {
  schemaVersion: 1
  source: CaptureSource | "derived"
  originalName: string | null
  originalMimeType: string
  originalSizeBytes: number
  fileModifiedAt: string | null
  recordedAt: string
  capturedAt: string | null
  capturedLocalTime: string | null
  captureTimeSource: "camera" | "exif" | "not_recorded"
  latitude: number | null
  longitude: number | null
  accuracyM: number | null
  locationSource: "camera" | "exif" | "not_recorded"
  cameraMake: string | null
  cameraModel: string | null
  originalWidth: number | null
  originalHeight: number | null
  width: number | null
  height: number | null
  mimeType: string
  sizeBytes: number
  metadataStatus: "read" | "not_present" | "unreadable" | "not_applicable"
}
export type StoredImageMetadata = { buildtrack: ImageMetadata }
type Dimensions = { width: number; height: number }
const cache = new WeakMap<Blob, Promise<ImageMetadata>>()
const string = (value: unknown) => typeof value === "string" && value.trim() ? value.trim().slice(0, 240) : null
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
const positive = (value: unknown) => finite(value) && value > 0 ? Math.round(value) : null
const iso = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
const validPosition = (lat: unknown, lng: unknown): boolean => finite(lat) && finite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

// EXIF camera clocks often omit a timezone. Preserve that text but don't invent
// a UTC capture time using the uploader's timezone or the file's modified date.
export function exifCaptureTime(raw: Record<string, unknown>): { capturedAt: string | null; capturedLocalTime: string | null } {
  const value = string(raw.DateTimeOriginal)
  const match = value?.match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/)
  if (!match) return { capturedAt: null, capturedLocalTime: null }
  const local = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`
  const check = new Date(`${local}Z`)
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 19) !== local) return { capturedAt: null, capturedLocalTime: null }
  const offset = string(raw.OffsetTimeOriginal)
  const validOffset = offset && /^([+-])(0\d|1[0-4]):[0-5]\d$/.test(offset) && !(offset.slice(1, 3) === "14" && offset.slice(4) !== "00")
  return { capturedAt: validOffset ? iso(`${local}${offset}`) : null, capturedLocalTime: `${local.replace("T", " ")}${validOffset ? ` ${offset}` : " (timezone not recorded)"}` }
}

export function metadataFromExif(file: Blob, raw: Record<string, unknown> | undefined, dimensions?: Dimensions, status?: ImageMetadata["metadataStatus"]): ImageMetadata {
  const original = file as Partial<File>
  const position = raw && validPosition(raw.latitude, raw.longitude)
  const time = exifCaptureTime(raw ?? {})
  const width = positive(dimensions?.width ?? raw?.ExifImageWidth ?? raw?.ImageWidth)
  const height = positive(dimensions?.height ?? raw?.ExifImageHeight ?? raw?.ImageHeight)
  return {
    schemaVersion: 1, source: "upload", originalName: string(original.name), originalMimeType: file.type, originalSizeBytes: file.size,
    fileModifiedAt: finite(original.lastModified) && original.lastModified > 0 && Number.isFinite(new Date(original.lastModified).getTime()) ? new Date(original.lastModified).toISOString() : null,
    recordedAt: new Date().toISOString(), ...time, captureTimeSource: time.capturedLocalTime ? "exif" : "not_recorded",
    latitude: position ? raw!.latitude as number : null, longitude: position ? raw!.longitude as number : null,
    accuracyM: position && finite(raw?.GPSHPositioningError) && raw.GPSHPositioningError >= 0 ? raw.GPSHPositioningError : null,
    locationSource: position ? "exif" : "not_recorded", cameraMake: string(raw?.Make), cameraModel: string(raw?.Model),
    originalWidth: width, originalHeight: height, width, height, mimeType: file.type, sizeBytes: file.size,
    metadataStatus: status ?? (raw && Object.keys(raw).length ? "read" : "not_present"),
  }
}

export function readImageMetadata(file: Blob): Promise<ImageMetadata> {
  let pending = cache.get(file)
  if (!pending) {
    pending = (async () => {
      if (!file.type.startsWith("image/")) return metadataFromExif(file, undefined, undefined, "not_applicable")
      let raw: Record<string, unknown> | undefined, dimensions: Dimensions | undefined
      let status: ImageMetadata["metadataStatus"] | undefined
      try {
        // Bound parsing to image headers. Huge vendor comments and maker notes
        // are neither needed nor copied into the saved metadata record.
        raw = await exifr.parse(new Uint8Array(await file.slice(0, 1024 * 1024).arrayBuffer()), {
          reviveValues: false, translateValues: false, pick: ["DateTimeOriginal", "OffsetTimeOriginal", "Make", "Model", "ExifImageWidth", "ExifImageHeight", "ImageWidth", "ImageHeight", "GPSLatitude", "GPSLongitude", "GPSLatitudeRef", "GPSLongitudeRef", "GPSHPositioningError"],
        })
      } catch { status = "unreadable" }
      if (typeof createImageBitmap === "function") {
        try {
          const bitmap = await createImageBitmap(file)
          dimensions = { width: bitmap.width, height: bitmap.height }
          bitmap.close?.()
        } catch { /* File validation owns image errors; basic metadata survives. */ }
      }
      return metadataFromExif(file, raw, dimensions, status)
    })()
    cache.set(file, pending)
  }
  return pending
}

// Called whenever canvas output is wrapped in a new Blob/File. This retains
// original file details through compression/cropping without changing pixels.
export function inheritImageMetadata<T extends Blob>(original: Blob, output: T, dimensions?: Dimensions): T {
  cache.set(output, readImageMetadata(original).then(metadata => ({ ...metadata, mimeType: output.type, sizeBytes: output.size,
    width: positive(dimensions?.width) ?? metadata.width, height: positive(dimensions?.height) ?? metadata.height,
  })))
  return output
}

export function registerCameraImage<T extends Blob>(file: T, stamp: PhotoStamp, dimensions: Dimensions): T {
  const metadata = metadataFromExif(file, undefined, dimensions)
  const position = validPosition(stamp.lat, stamp.lng)
  cache.set(file, Promise.resolve({ ...metadata, source: "camera", recordedAt: stamp.taken_at, capturedAt: iso(stamp.taken_at), captureTimeSource: "camera",
    latitude: position ? stamp.lat! : null, longitude: position ? stamp.lng! : null,
    accuracyM: position && finite(stamp.accuracy_m) && stamp.accuracy_m >= 0 ? stamp.accuracy_m : null,
    locationSource: position ? "camera" : "not_recorded",
  }))
  return file
}

export async function imageUploadMetadata(file: Blob, options: { source?: CaptureSource | "derived"; stamp?: PhotoStamp | null; inherited?: StoredImageMetadata; includeLocation?: boolean } = {}): Promise<StoredImageMetadata> {
  const original = options.inherited?.buildtrack ?? await readImageMetadata(file)
  const source = options.source ?? original.source
  let metadata = { ...original, source, mimeType: file.type, sizeBytes: file.size }
  if (source === "camera" && options.stamp) {
    const position = validPosition(options.stamp.lat, options.stamp.lng)
    metadata = { ...metadata, capturedAt: iso(options.stamp.taken_at), captureTimeSource: "camera", recordedAt: options.stamp.taken_at,
      latitude: position ? options.stamp.lat! : null, longitude: position ? options.stamp.lng! : null,
      accuracyM: position && finite(options.stamp.accuracy_m) && options.stamp.accuracy_m >= 0 ? options.stamp.accuracy_m : null,
      locationSource: position ? "camera" : "not_recorded" }
  } else if (options.stamp) metadata.recordedAt = options.stamp.taken_at
  // Public avatars and identity/profile images don't need site geolocation.
  if (options.includeLocation === false) metadata = { ...metadata, latitude: null, longitude: null, accuracyM: null, locationSource: "not_recorded" }
  return { buildtrack: metadata }
}

// Evidence records retain their required recorded-time field. When the original
// has no timezone-aware time, metadata explicitly marks capture time unknown.
// Uploads use only the FILE's GPS, never the uploader's current position.
export function imageEvidenceStamp(metadata: StoredImageMetadata, fallback?: PhotoStamp | null): PhotoStamp {
  const photo = metadata.buildtrack
  return { taken_at: photo.capturedAt ?? fallback?.taken_at ?? photo.recordedAt,
    ...(validPosition(photo.latitude, photo.longitude) ? { lat: photo.latitude!, lng: photo.longitude!, ...(photo.accuracyM !== null ? { accuracy_m: photo.accuracyM } : {}) } : {}),
  }
}

export function storedImageMetadata(info: unknown): ImageMetadata | null {
  if (!info || typeof info !== "object") return null
  const data = info as Record<string, any>
  const metadata = data.metadata?.buildtrack ?? data.userMetadata?.buildtrack ?? data.user_metadata?.buildtrack
  if (metadata?.schemaVersion !== 1 || !iso(metadata.recordedAt)) return null
  const position = validPosition(metadata.latitude, metadata.longitude) && ["camera", "exif"].includes(metadata.locationSource)
  const size = (value: unknown) => finite(value) && value >= 0 ? Math.round(value) : 0
  return {
    schemaVersion: 1, recordedAt: metadata.recordedAt,
    source: ["camera", "derived"].includes(metadata.source) ? metadata.source : "upload",
    originalName: string(metadata.originalName), originalMimeType: string(metadata.originalMimeType) || "", originalSizeBytes: size(metadata.originalSizeBytes),
    fileModifiedAt: iso(metadata.fileModifiedAt) ? metadata.fileModifiedAt : null,
    capturedAt: iso(metadata.capturedAt) ? metadata.capturedAt : null, capturedLocalTime: string(metadata.capturedLocalTime),
    captureTimeSource: ["camera", "exif"].includes(metadata.captureTimeSource) ? metadata.captureTimeSource : "not_recorded",
    latitude: position ? metadata.latitude : null, longitude: position ? metadata.longitude : null,
    accuracyM: position && finite(metadata.accuracyM) && metadata.accuracyM >= 0 ? metadata.accuracyM : null,
    locationSource: position ? metadata.locationSource : "not_recorded",
    cameraMake: string(metadata.cameraMake), cameraModel: string(metadata.cameraModel),
    originalWidth: positive(metadata.originalWidth), originalHeight: positive(metadata.originalHeight),
    width: positive(metadata.width), height: positive(metadata.height), mimeType: string(metadata.mimeType) || "", sizeBytes: size(metadata.sizeBytes),
    metadataStatus: ["read", "unreadable", "not_applicable"].includes(metadata.metadataStatus) ? metadata.metadataStatus : "not_present",
  }
}
