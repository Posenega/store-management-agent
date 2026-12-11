import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, ApiError } from "../api";
import { FileDrop } from "../components/form/FileDrop";
import { Alert } from "../components/ui/Alert";
import { Button, ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { UPLOAD_LIMITS } from "../config";
import { useAsync } from "../hooks/useAsync";
import { cx } from "../lib/format";
import type { ImageMode } from "../types/product-schema";

const MB = 1024 * 1024;

const MODES: { value: ImageMode; title: string; text: string }[] = [
  { value: "generate", title: "Create images for me", text: "We make a set of product images from your photos. You check them before anything is published." },
  { value: "own", title: "Use my photos as they are", text: "Your photos go on the page unchanged. You only choose the main image and the order." },
];

const extensionOf = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();

export function UploadPage() {
  const navigate = useNavigate();
  const usage = useAsync(useCallback(() => api.getPlanUsage(), []));

  const [productFile, setProductFile] = useState<File | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [imageMode, setImageMode] = useState<ImageMode>("generate");
  const [fileError, setFileError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; capReached: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // Local addresses for the thumbnails, released when the photos change or the screen closes.
  const previews = useMemo(() => photos.map((photo) => ({ photo, url: URL.createObjectURL(photo) })), [photos]);
  useEffect(() => () => previews.forEach((preview) => URL.revokeObjectURL(preview.url)), [previews]);

  const remaining = usage.status === "ready" ? usage.data.productsPerMonth - usage.data.productsUsed : null;
  const capReached = remaining !== null && remaining <= 0;

  const chooseFile = ([file]: File[]) => {
    if (!UPLOAD_LIMITS.productFileTypes.includes(extensionOf(file.name))) {
      return setFileError("Use a PDF, Word (.docx), Excel (.xlsx), CSV or text file.");
    }
    if (file.size > UPLOAD_LIMITS.productFileMaxMb * MB) {
      return setFileError(`That file is larger than ${UPLOAD_LIMITS.productFileMaxMb} MB.`);
    }
    setProductFile(file);
    setFileError(null);
  };

  const addPhotos = (files: File[]) => {
    const accepted = files.filter((file) => UPLOAD_LIMITS.photoTypes.includes(file.type) && file.size <= UPLOAD_LIMITS.photoMaxMb * MB);
    const fresh = accepted.filter((file) => !photos.some((photo) => photo.name === file.name && photo.size === file.size));
    const next = [...photos, ...fresh].slice(0, UPLOAD_LIMITS.maxPhotos);
    const problems: string[] = [];
    if (accepted.length < files.length) problems.push(`Some files were skipped. Photos must be JPG, PNG or WebP and under ${UPLOAD_LIMITS.photoMaxMb} MB.`);
    if (photos.length + fresh.length > UPLOAD_LIMITS.maxPhotos) problems.push(`Only the first ${UPLOAD_LIMITS.maxPhotos} photos were kept.`);
    setPhotos(next);
    setPhotoError(problems.length ? problems.join(" ") : null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!productFile) setFileError("Choose the file that describes your product.");
    if (photos.length === 0) setPhotoError("Add at least one photo of the product.");
    if (!productFile || photos.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const job = await api.createJob({ productFile, photos, imageMode });
      navigate(`/products/${job.jobId}`);
    } catch (failure) {
      setError({
        message: failure instanceof Error ? failure.message : "The upload did not go through. Try again.",
        capReached: failure instanceof ApiError && failure.code === "cap-reached",
      });
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Add a product" hint="Give us a file that describes the product and a few photos. We write the page and prepare the images for you to confirm." />

      {capReached && (
        <Alert tone="warning" title="You have used all the products in your plan for this month" action={<ButtonLink to="/plan" variant="secondary" size="sm">See your plan</ButtonLink>}>
          You can add more when your plan renews.
        </Alert>
      )}

      <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
        <Card className="flex flex-col gap-4 p-5">
          <div>
            <h2 className="text-lg font-semibold">1. Product file</h2>
            <p className="text-sm text-muted">A supplier sheet, a spec document or your own notes. We only use what the file says and never fill gaps with guesses.</p>
          </div>
          {productFile ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-canvas px-4 py-3">
              <span className="min-w-0 truncate font-medium">{productFile.name}</span>
              <Button variant="secondary" size="sm" onClick={() => setProductFile(null)}>
                Remove
              </Button>
            </div>
          ) : (
            <FileDrop
              label="File that describes the product"
              hint={`PDF, Word (.docx), Excel (.xlsx), CSV or text, up to ${UPLOAD_LIMITS.productFileMaxMb} MB`}
              accept={UPLOAD_LIMITS.productFileTypes.join(",")}
              error={fileError}
              onFiles={chooseFile}
            />
          )}
        </Card>

        <Card className="flex flex-col gap-4 p-5">
          <div>
            <h2 className="text-lg font-semibold">2. Photos</h2>
            <p className="text-sm text-muted">Clear photos of the real product, from more than one side if you can.</p>
          </div>
          <FileDrop
            label="Photos of the product"
            hint={`JPG, PNG or WebP, up to ${UPLOAD_LIMITS.maxPhotos} photos of ${UPLOAD_LIMITS.photoMaxMb} MB each`}
            accept={UPLOAD_LIMITS.photoTypes.join(",")}
            multiple
            error={photoError}
            onFiles={addPhotos}
          />
          {previews.length > 0 && (
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
              {previews.map(({ photo, url }) => (
                <li key={`${photo.name}-${photo.size}`} className="flex flex-col gap-1">
                  <img src={url} alt={`Selected photo ${photo.name}`} className="aspect-square w-full rounded-control border border-line bg-canvas object-cover" />
                  <button
                    type="button"
                    className="self-start rounded text-[13px] font-medium text-bad-700 underline-offset-2 hover:underline"
                    onClick={() => setPhotos((current) => current.filter((item) => item !== photo))}
                    aria-label={`Remove photo ${photo.name}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-lg font-semibold">3. Images for the page</h2>
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <legend className="sr-only">How should the images for the page be made?</legend>
            {MODES.map((mode) => (
              <label
                key={mode.value}
                className={cx(
                  "flex cursor-pointer gap-3 rounded-control border p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600",
                  imageMode === mode.value ? "border-brand-600 bg-brand-50" : "border-line-strong bg-surface hover:bg-canvas",
                )}
              >
                <input
                  type="radio"
                  name="image-mode"
                  className="mt-1 accent-brand-600"
                  checked={imageMode === mode.value}
                  onChange={() => setImageMode(mode.value)}
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{mode.title}</span>
                  <span className="text-sm text-muted">{mode.text}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </Card>

        {error && (
          <Alert tone="error" action={error.capReached ? <Link to="/plan" className="font-medium underline">See your plan</Link> : undefined}>
            {error.message}
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            {remaining === null
              ? " "
              : capReached
                ? "No products left in your plan this month."
                : `This uses 1 of the ${remaining} products left in your plan this month.`}
          </p>
          <Button type="submit" disabled={busy || capReached}>
            {busy ? "Uploading" : "Upload product"}
          </Button>
        </div>
      </form>
    </>
  );
}
