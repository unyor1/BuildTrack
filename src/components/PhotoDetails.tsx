import { useState } from "react"
import { photoTime, type GalleryPhoto } from "../lib/photoGalleryModel"
import { stampLabel } from "../lib/photoStamp"
import { reportDateLong } from "../lib/reportFormat"
import ImageMetadataDetails from "./ImageMetadataDetails"
import Modal from "./Modal"
import { buttonSecondary } from "./ui/PageParts"

export default function PhotoDetails({ photo, bucket }: { photo: GalleryPhoto; bucket: "pin-photos" | "daily-photos" | "qa-evidence" }) {
  const [metadataFor, setMetadataFor] = useState<string | null>(null)
  const metadataKey = `${bucket}:${photo.path}`
  const stamp = stampLabel({ taken_at: photo.taken_at ?? null, distance_m: photo.distance_m ?? null, stamp_flag: photo.stamp_flag ?? null })
  const fields = [
    ["Photo type", bucket === "daily-photos" ? "Daily report" : bucket === "qa-evidence" ? "QA / NCR evidence" : photo.checklist ? "Task evidence" : "Work progress"],
    ["Uploaded", `${photoTime(photo.created_at)} (Manila)`],
    ["Uploaded by", photo.uploaderName || (photo.uploaded_by ? "Team member (name unavailable)" : "Not recorded")],
    ["Recorded time", photo.taken_at ? `${photoTime(photo.taken_at)} (Manila)` : "Not recorded"],
    ["Caption", photo.caption || "No caption"],
    ...(photo.annotations?.length ? [["Markup", `${photo.annotations.length} mark${photo.annotations.length === 1 ? "" : "s"} drawn over the photo. The original file is unchanged.`]] : []),
    ["File", photo.path.split("/").pop() ?? photo.path],
    ...(photo.requestLabel ? [["QA request",photo.requestLabel]] : []),
  ]
  return <aside aria-label="Photo details" className="min-w-0 space-y-5 rounded-xl border border-line bg-surface-muted p-4">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-base font-extrabold">Photo details</h3>
      <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line bg-surface text-brand-text transition hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand" aria-label="View image metadata" title="Image metadata" aria-haspopup="dialog" onClick={() => setMetadataFor(metadataKey)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M12 16v3M12 12h.01" /></svg>
      </button>
    </div>
    <dl className="space-y-3 text-sm">
      {fields.map(([label, value]) => <div key={label}><dt className="text-xs font-bold text-fg-muted">{label}</dt><dd className="whitespace-pre-wrap break-words">{value}</dd></div>)}
    </dl>
    {metadataFor === metadataKey ? <Modal title="Image metadata" onClose={() => setMetadataFor(null)} footer={<button type="button" className={buttonSecondary} onClick={() => setMetadataFor(null)}>Close metadata</button>}>
      <ImageMetadataDetails bucket={bucket} path={photo.path} />
    </Modal> : null}
    {photo.work ? <section className="space-y-1 border-t border-line pt-3">
      <h4 className="text-xs font-extrabold uppercase text-fg-muted">Linked work</h4>
      <p className="break-words text-sm font-bold">{photo.work.title}</p>
      <p className="text-xs capitalize text-fg-muted">Current status: {photo.work.status.replace(/_/g, " ")}</p>
      {photo.work.description ? <p className="whitespace-pre-wrap break-words text-sm">{photo.work.description}</p> : null}
    </section> : null}
    {photo.checklist ? <section className="space-y-2 border-t border-line pt-3" aria-label="Linked task">
      <h4 className="text-xs font-extrabold uppercase text-fg-muted">Task</h4>
      <p className="whitespace-pre-wrap break-words text-sm font-bold">{photo.checklist.text}</p>
      <span className="inline-flex rounded-full border border-line bg-surface px-2 py-1 text-xs font-bold">{photo.checklist.done ? "Completed" : "Not completed"}</span>
      {photo.checklist.done_at ? <p className="text-xs text-fg-muted">Completed: {photoTime(photo.checklist.done_at)} (Manila)</p> : null}
      <div><h5 className="text-xs font-bold text-fg-muted">Foreman's remark</h5><p className="whitespace-pre-wrap break-words text-sm">{photo.checklist.remark || "No remark recorded"}</p></div>
      <p className="text-xs text-fg-muted">{photo.recordState === "snapshot" ? "Historical task snapshot from this request. Later corrections do not change it." : "Shows the current task record, not a snapshot of its state when uploaded."}</p>
    </section> : null}
    {photo.report ? <section className="space-y-1 border-t border-line pt-3">
      <h4 className="text-xs font-extrabold uppercase text-fg-muted">Daily report</h4>
      <p className="text-sm font-bold">{reportDateLong(photo.report.report_date)}</p>
      <p className="text-xs capitalize text-fg-muted">{photo.report.status}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{photo.report.work_done || "No work description yet"}</p>
    </section> : null}
    <section className="space-y-1 border-t border-line pt-3">
      <h4 className="text-xs font-extrabold uppercase text-fg-muted">Photo stamp</h4>
      <p className="text-sm font-bold">{stamp?.text ?? "Not recorded"}</p>
      {stamp ? <p className="text-xs text-fg-muted">{stamp.detail}</p> : null}
    </section>
  </aside>
}
