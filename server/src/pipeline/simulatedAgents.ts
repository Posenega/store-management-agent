// Stand-ins for the agents, until the real ones are built in Phase 4. They
// read nothing from the uploaded file and contact no model, image tool, Odoo
// or website. What they produce is labelled sample text and sample pictures,
// and their "costs" are invented figures under providers named "Simulated",
// each marked as simulated so it can be told apart from money really paid.

import { lettersForProduct, nextSku, skuStem } from "../../../shared/sku";
import { createHash } from "node:crypto";
import { buildSamplePage, GENERATED_KINDS, placeholderSvg, slugify } from "../../../shared/sample-content";
import type { Job } from "../../../shared/product-schema";
import type { JobRecord } from "../data/types";
import { categoriesOf, findProfile, skuPrefixOf } from "../profiles";
import type { Agents, Charge, ImageOutput } from "./agents";

const MODEL = "Simulated model";
const IMAGES = "Simulated image tool";
const PRICE = { intake: 0.04, content: 0.09, altText: 0.01, image: 0.05, qa: 0.03 };
const model = (usd: number): Charge => ({ kind: "model", provider: MODEL, usd, simulated: true });
/** One call makes one image. */
const image = (usd: number): Charge => ({ kind: "image", provider: IMAGES, usd, images: 1, simulated: true });

const pause = (ms: number) => (ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

/** A number that is always the same for the same text. Stands in for the ids the real systems would give. */
const numberFrom = (text: string, modulo: number) => parseInt(createHash("sha256").update(text).digest("hex").slice(0, 8), 16) % modulo;

/** The sample page builder works on the shared Job shape; a stored job has everything it reads. */
const asJob = (job: JobRecord): Job => ({ ...job, sourcePhotos: [], images: [], costUsd: 0 });

function generatedImage(name: string, kind: (typeof GENERATED_KINDS)[number], index: number, round: number, redone: boolean, sourcePhoto?: string): ImageOutput {
  const label = redone ? `${kind.label}, redone` : kind.label;
  const hue = (kind.hue + (redone ? 60 : 0) + round * 40) % 360;
  return {
    file: `${slugify(name) || "product"}-${kind.kind}.svg`,
    title: index === 0 ? name : `${name}: ${kind.label.toLowerCase()}`,
    alt: `${name}, ${kind.label.toLowerCase()}`,
    kind: kind.kind,
    sourcePhoto,
    bytes: Buffer.from(placeholderSvg(label, hue)),
    contentType: "image/svg+xml",
  };
}

/** `stepMs` is how long each step of the job appears to take. Tests pass 0. */
export function createSimulatedAgents(stepMs: number): Agents {
  return {
    async intake({ job }, meter) {
      await pause(stepMs);
      await meter(model(PRICE.intake));
      const name = job.identity.name.trim();
      const letters = (name.match(/\b[a-z]/gi) ?? ["P"]).slice(0, 3).join("").toUpperCase().padEnd(3, "X");
      return {
        // The simulation keeps the working title taken from the file's name, and proposes a sample SKU.
        identity: name ? { sku: job.identity.sku || `SMP-${letters}-${String(numberFrom(job.jobId, 1000)).padStart(3, "0")}` } : {},
        facts: job.facts,
        questions: name ? [] : [{ field: "identity.name", question: "Your file does not give a product name. What should this product be called?", blocking: true }],
      };
    },

    async content({ job, store }, meter) {
      await pause(stepMs / 2);
      await meter(model(PRICE.content));
      const category = job.page?.category || categoriesOf(store)[1] || categoriesOf(store)[0] || "Uncategorised";
      return { page: buildSamplePage(asJob(job), job.redoCounts.page, category) };
    },

    async image({ job, imageFile }, meter) {
      await pause(stepMs / 2);
      const name = job.identity.name || "Product";
      if (job.imageMode === "own") {
        // The client's photos are used as they are. Only titles and alt text are written.
        await meter(model(PRICE.altText));
        return {
          images: job.sourcePhotos.map((photo, index) => ({
            file: photo.file,
            title: index === 0 ? name : `${name}, photo ${index + 1}`,
            alt: `${name}, photo ${index + 1}`,
            kind: "original" as const,
            sourcePhoto: photo.file,
            assetId: photo.assetId,
          })),
        };
      }
      const round = job.redoCounts.images;
      if (imageFile) {
        const existing = job.images.find((item) => item.file === imageFile);
        const kind = GENERATED_KINDS.find((item) => item.kind === existing?.kind) ?? GENERATED_KINDS[0];
        await meter(image(PRICE.image));
        return { images: [{ ...generatedImage(name, kind, existing?.position ?? 0, round, true, job.sourcePhotos[0]?.file), file: imageFile }] };
      }
      const images: ImageOutput[] = [];
      for (const [index, kind] of GENERATED_KINDS.entries()) {
        await meter(image(PRICE.image));
        images.push(generatedImage(name, kind, index, round, false, job.sourcePhotos[0]?.file));
      }
      return { images };
    },

    async qa(_input, meter) {
      await pause(stepMs);
      await meter(model(PRICE.qa));
      return { ok: true };
    },

    // Neither of these contacts Odoo or the website, whatever is connected. The ids are made up.
    async catalog({ job, store }) {
      await pause(stepMs / 2);
      // A product with no SKU gets one in the store's pattern, as the real agent would give it.
      const letters = lettersForProduct(findProfile(store.profileId)?.sku.letters ?? [], job.page?.seo.focusKeywords[0] ?? "", job.identity.name);
      const sku = job.identity.sku || nextSku(skuStem(skuPrefixOf(store), letters), []);
      return { odooId: 500 + numberFrom(`odoo:${job.jobId}`, 9000), sku, note: "Simulated: nothing was written to Odoo." };
    },

    async publisher({ job }) {
      await pause(stepMs / 2);
      return { wooId: 1800 + numberFrom(`woo:${job.jobId}`, 9000), note: "Simulated: nothing was changed on your website." };
    },
  };
}
