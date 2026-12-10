import { useState } from "react";
import { api } from "../../api";
import { UPLOAD_LIMITS } from "../../config";
import type { ImageKind, Job, ProductImage } from "../../types/product-schema";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { ChangeRequestModal } from "./ChangeRequestModal";

const KIND_LABEL: Record<ImageKind, string> = {
  main: "White background",
  "white-background": "White background",
  feature: "Features",
  "close-up": "Close-up",
  "how-to": "How to use",
  dimensions: "Dimensions",
  "in-use": "In use",
  original: "Your photo",
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

/** The second confirmation: put the images in order, fix any that are wrong, then confirm. */
export function ImageConfirmation({ job, onJob }: { job: Job; onJob: (job: Job) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The image being redone, "all" for the whole set, or null when the dialog is closed. */
  const [redo, setRedo] = useState<ProductImage | "all" | null>(null);

  const generated = job.imageMode === "generate";
  const images = [...job.images].sort((a, b) => a.position - b.position);
  const files = images.map((image) => image.file);

  const run = async (action: () => Promise<Job>) => {
    setBusy(true);
    setError(null);
    try {
      onJob(await action());
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const moveTo = (file: string, target: number) => {
    const next = files.filter((name) => name !== file);
    next.splice(target, 0, file);
    void run(() => api.reorderImages(job.jobId, next));
  };

  const replace = (image: ProductImage, upload: File) => {
    if (!UPLOAD_LIMITS.photoTypes.includes(upload.type)) return setError("Use a JPG, PNG or WebP photo.");
    if (upload.size > UPLOAD_LIMITS.photoMaxMb * 1024 * 1024) return setError(`That photo is larger than ${UPLOAD_LIMITS.photoMaxMb} MB.`);
    void run(() => api.replaceImage(job.jobId, image.file, upload));
  };

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex max-w-[60ch] flex-col gap-1">
          <h2 className="text-lg font-semibold">{generated ? "Check the images" : "Put your photos in order"}</h2>
          <p className="text-muted">
            {generated
              ? "We made these from your photos. Choose the main image and the order, and redo, replace or remove any you are not happy with."
              : "These are your own photos, used as they are. Choose the main image and the order. The main image is the one shoppers see first."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {generated && (
            <Button variant="secondary" onClick={() => setRedo("all")} disabled={busy}>
              Redo all images
            </Button>
          )}
          <Button onClick={() => run(() => api.confirmImages(job.jobId))} disabled={busy}>
            Confirm the images
          </Button>
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <ol aria-label="Images, in the order shoppers see them" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {images.map((image, index) => (
          <li key={image.file}>
            <Card className="flex h-full flex-col overflow-hidden">
              <div className="relative">
                <img src={image.url} alt={image.alt} className="aspect-[4/3] w-full bg-canvas object-cover" />
                {index === 0 && (
                  <span className="absolute left-3 top-3">
                    <Badge tone="ok">Main image</Badge>
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div>
                  <p className="font-medium">{KIND_LABEL[image.kind]}</p>
                  <p className="text-sm text-muted">Described to search engines as: {image.alt}</p>
                </div>
                <div className="mt-auto flex flex-wrap gap-2">
                  {index > 0 && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => moveTo(image.file, 0)}>
                      Make main
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" disabled={busy || index === 0} onClick={() => moveTo(image.file, index - 1)} aria-label={`Move ${KIND_LABEL[image.kind]} earlier`}>
                    ← Earlier
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy || index === images.length - 1}
                    onClick={() => moveTo(image.file, index + 1)}
                    aria-label={`Move ${KIND_LABEL[image.kind]} later`}
                  >
                    Later →
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  {generated && image.kind !== "original" && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRedo(image)}>
                      Redo
                    </Button>
                  )}
                  <label
                    className={`inline-flex h-8 cursor-pointer items-center rounded-control px-3 text-sm font-medium hover:bg-canvas has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-600 ${busy ? "pointer-events-none opacity-50" : ""}`}
                  >
                    Replace
                    <input
                      type="file"
                      className="sr-only"
                      accept={UPLOAD_LIMITS.photoTypes.join(",")}
                      disabled={busy}
                      aria-label={`Replace ${KIND_LABEL[image.kind]} with your own photo`}
                      onChange={(event) => {
                        const upload = event.target.files?.[0];
                        event.target.value = "";
                        if (upload) replace(image, upload);
                      }}
                    />
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-bad-700"
                    disabled={busy || images.length === 1}
                    onClick={() => run(() => api.removeImage(job.jobId, image.file))}
                    aria-label={`Remove ${KIND_LABEL[image.kind]}`}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ol>

      {generated && job.sourcePhotos.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Your original photos, for comparison</h3>
          <ul className="flex flex-wrap gap-3">
            {job.sourcePhotos.map((photo) => (
              <li key={photo.file} className="flex w-32 flex-col gap-1">
                <img src={photo.url} alt={`Your photo ${photo.file}`} className="aspect-square w-full rounded-control border border-line bg-canvas object-cover" />
                <span className="truncate text-[13px] text-muted">{photo.file}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ChangeRequestModal
        open={redo !== null}
        title={redo === "all" ? "Redo all images" : redo ? `Redo: ${KIND_LABEL[redo.kind]}` : ""}
        hint="For example: the product looks too dark, or show it from the front."
        submitLabel={redo === "all" ? "Redo all images" : "Redo this image"}
        onClose={() => setRedo(null)}
        onSubmit={async (note) => onJob(await api.requestChanges(job.jobId, "images", note, redo === "all" || redo === null ? undefined : redo.file))}
      />
    </div>
  );
}
