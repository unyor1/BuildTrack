import { useEffect, useState } from "react"
import { supabase } from "../lib/supabase"
import { storedImageMetadata, type ImageMetadata } from "../lib/imageMetadata"
import { photoTime } from "../lib/photoGalleryModel"

type Loaded = { key: string; metadata: ImageMetadata | null; size?: number; type?: string; uploadedAt?: string; error: boolean }
const sizeLabel = (size: number | undefined) => typeof size === "number" ? size < 1048576 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1048576).toFixed(2)} MB` : "Not recorded"

// Uses the same authenticated Storage SELECT permission as the image itself.
// No new table grants or public bucket access is needed for image metadata.
export default function ImageMetadataDetails({ bucket, path, showUploadTime = true }: { bucket: string; path: string; showUploadTime?: boolean }) {
  const key = `${bucket}:${path}`
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setLoaded(null)
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from(bucket).info(path)
        if (!active) return
        setLoaded({ key, metadata: storedImageMetadata(data), size: data?.size, type: data?.contentType, uploadedAt: data?.createdAt, error: Boolean(error) })
      } catch { if (active) setLoaded({ key, metadata: null, error: true }) }
    })()
    return () => { active = false }
  }, [bucket, path, retry])
  const current = loaded?.key === key ? loaded : null
  const metadata = current?.metadata
  const fields = metadata ? [
    ["Source", metadata.source === "camera" ? "In-app camera" : metadata.source === "derived" ? "Generated preview / thumbnail" : "Uploaded file"],
    ["Added on device", `${photoTime(metadata.recordedAt)} (Manila)`],
    ["Original capture time", metadata.capturedAt ? `${photoTime(metadata.capturedAt)} (Manila)` : metadata.capturedLocalTime || "Not recorded in the image"],
    ["Time source", metadata.captureTimeSource === "camera" ? "Device clock at capture" : metadata.captureTimeSource === "exif" ? "Original image EXIF" : "Capture time unavailable; recorded time is when the file was added"],
    ["Capture location", metadata.latitude !== null && metadata.longitude !== null ? `${metadata.latitude.toFixed(6)}, ${metadata.longitude.toFixed(6)} (${metadata.locationSource === "camera" ? "device GPS at capture" : "original image GPS"})` : "Not recorded / unavailable"],
    ...(metadata.accuracyM !== null ? [["GPS accuracy", `About ${Math.round(metadata.accuracyM)} metres`]] : []),
    ["Original file", metadata.originalName || "Not recorded"],
    ["Original file type / size", `${metadata.originalMimeType || "Unknown"} · ${sizeLabel(metadata.originalSizeBytes)}`],
    ["Stored file type / size", `${metadata.mimeType || current?.type || "Unknown"} · ${sizeLabel(current?.size ?? metadata.sizeBytes)}`],
    ["Stored dimensions", metadata.width && metadata.height ? `${metadata.width} × ${metadata.height} px` : "Not recorded"],
    ...(metadata.originalWidth && metadata.originalHeight ? [["Original dimensions", `${metadata.originalWidth} × ${metadata.originalHeight} px`]] : []),
    ...(metadata.cameraMake || metadata.cameraModel ? [["Camera", [metadata.cameraMake, metadata.cameraModel].filter(Boolean).join(" ")]] : []),
    ...(metadata.fileModifiedAt ? [["Original file modified", `${photoTime(metadata.fileModifiedAt)} (Manila) — not a capture timestamp`]] : []),
  ] : [["Stored file type", current?.type || "Not recorded"], ["Stored file size", sizeLabel(current?.size)]]
  return <section aria-label="Image metadata" className="space-y-3 border-t border-line pt-3">
    <h4 className="text-xs font-extrabold uppercase text-fg-muted">Image metadata</h4>
    {!current ? <p role="status" className="text-xs text-fg-muted">Loading image metadata...</p>
      : current.error ? <p role="status" className="text-xs text-fg-muted">Metadata could not be loaded. <button type="button" className="min-h-6 font-bold text-brand-text underline" onClick={() => setRetry(value => value + 1)}>Retry metadata</button></p>
      : <>
        <dl className="space-y-2 text-sm">{showUploadTime && current.uploadedAt ? <div><dt className="text-xs font-bold text-fg-muted">Uploaded (server)</dt><dd>{photoTime(current.uploadedAt)} (Manila)</dd></div> : null}{fields.map(([label, value]) => <div key={label}><dt className="text-xs font-bold text-fg-muted">{label}</dt><dd className="break-words">{value}</dd></div>)}</dl>
        <p className="text-xs text-fg-muted">{metadata ? "Capture details are reported by the file or device; missing time or GPS is never filled in from the upload location." : "Extended metadata was not saved with this image. Original capture time and location may be unavailable."}</p>
      </>}
  </section>
}
