// Stand-ins for what the agents will produce: a product page and a set of images.
// The wording is deliberately generic and says it is sample text.

import type { Job, PageSpec, ProductImage } from "./product-schema";

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A flat illustration with a label, as SVG markup. Used wherever a real image would be. */
export function placeholderSvg(label: string, hue: number): string {
  const safe = escapeHtml(label);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">` +
    `<rect width="800" height="600" fill="hsl(${hue} 45% 93%)"/>` +
    `<rect x="250" y="140" width="300" height="230" rx="28" fill="hsl(${hue} 40% 83%)"/>` +
    `<circle cx="400" cy="255" r="62" fill="hsl(${hue} 38% 72%)"/>` +
    `<text x="400" y="452" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="600" fill="hsl(${hue} 30% 30%)">${safe}</text>` +
    `<text x="400" y="494" text-anchor="middle" font-family="sans-serif" font-size="22" fill="hsl(${hue} 20% 42%)">Sample image</text>` +
    `</svg>`
  );
}

/** The same illustration as a data URL, for where no file can be stored. */
export function placeholderImage(label: string, hue: number): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(placeholderSvg(label, hue))}`;
}

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** A sample product page built around the job's own name and facts. `round` changes the wording after a rewrite. */
export function buildSamplePage(job: Job, round = 0, category = "Daily Living Aids"): PageSpec {
  const name = job.identity.name || "This product";
  const bold = `<strong>${escapeHtml(name)}</strong>`;
  const facts = job.facts;
  const specRows: [string, string][] = [["Brand", escapeHtml(facts.brand?.value ?? "Not stated in your file")]];
  if (facts.materials[0]) specRows.push(["Materials", escapeHtml(facts.materials[0].value)]);
  if (facts.dimensions) specRows.push(["Dimensions", escapeHtml(facts.dimensions.value)]);
  if (facts.weight) specRows.push(["Weight", escapeHtml(facts.weight.value)]);
  if (facts.capacity) specRows.push(["Capacity", escapeHtml(facts.capacity.value)]);
  if (facts.colours.length) specRows.push(["Colours", escapeHtml(facts.colours.map((c) => c.value).join(", "))]);
  for (const row of facts.specs) specRows.push([row.label, escapeHtml(row.value)]);

  const tagline = round === 0 ? "Comfort and support for every day" : "Everyday support you can rely on";

  return {
    slug: slugify(name),
    category,
    tags: ["home care", "daily living"],
    shortDescription: {
      tagline: `${tagline}.`,
      text: facts.summary?.value ?? `Sample summary for ${name}. The real text is written from your product file.`,
      bullets: [
        "<strong>Sample bullet:</strong> a key benefit from your file",
        "<strong>Sample bullet:</strong> a second benefit from your file",
        "<strong>Sample bullet:</strong> who the product is for",
      ],
    },
    description: [
      { type: "h2", text: tagline },
      {
        type: "lead",
        html:
          `The ${bold} is shown here with sample text. ` +
          (round === 0
            ? "The real description is written from the facts in your product file, and nothing is added that your file does not state."
            : "This is the rewritten version you asked for. It is still sample text, standing in for the real rewrite."),
      },
      { type: "h3", text: "Key features" },
      {
        type: "cards",
        items: [
          { icon: "shield-check", title: "Feature one", html: "A feature taken from your file, described in one or two sentences." },
          { icon: "sliders", title: "Feature two", html: "Another feature, with its <strong>key number</strong> in bold." },
          { icon: "feather", title: "Feature three", html: "A third feature, written for someone scanning the page." },
          { icon: "heart", title: "Feature four", html: "A fourth feature, focused on comfort or ease of use." },
          { icon: "sparkle", title: "Feature five", html: "How the product is cleaned or looked after." },
          { icon: "box", title: "Feature six", html: "What comes with the product." },
        ],
      },
      { type: "h3", text: "Who can benefit?" },
      {
        type: "checks",
        items: [
          "<strong>First group:</strong> why this product suits them",
          "<strong>Second group:</strong> why this product suits them",
        ],
      },
      { type: "note", html: "<strong>Good to know:</strong> limits and conditions from your file are stated here, in plain words." },
      { type: "foot", text: "Sample page. Nothing here is published." },
    ],
    tabs: [
      { title: "Specifications", blocks: [{ type: "spec", rows: specRows }] },
      {
        title: "Care & Safety",
        blocks: [
          { type: "checks", items: ["Care instructions from your file appear here."] },
          { type: "warn", items: ["Safety instructions from your file appear here."] },
        ],
      },
    ],
    seo: {
      title: `${name} | Sample Store`,
      description: `Sample search description for ${name}. The real one is written to fit search results and ends with where the product is available.`,
      focusKeywords: [name.toLowerCase(), "home care", "daily living aid"],
    },
  };
}

export const GENERATED_KINDS: { kind: ProductImage["kind"]; label: string; hue: number }[] = [
  { kind: "main", label: "White background", hue: 215 },
  { kind: "feature", label: "Features", hue: 165 },
  { kind: "close-up", label: "Close-up", hue: 35 },
  { kind: "in-use", label: "In use", hue: 280 },
];

/** The image set for a job: generated placeholders, or the client's own photos as they are. */
export function buildSampleImages(job: Job, round = 0): ProductImage[] {
  const name = job.identity.name || "Product";
  if (job.imageMode === "own") {
    return job.sourcePhotos.map((photo, index) => ({
      file: photo.file,
      url: photo.url ?? placeholderImage("Your photo", 215),
      title: index === 0 ? name : `${name}, photo ${index + 1}`,
      alt: `${name}, photo ${index + 1}`,
      kind: "original",
      position: index,
      status: "generated",
      sourcePhoto: photo.file,
    }));
  }
  return GENERATED_KINDS.map((item, index) => ({
    file: `${slugify(name)}-${item.kind}.jpg`,
    url: placeholderImage(item.label, (item.hue + round * 40) % 360),
    title: index === 0 ? name : `${name}: ${item.label.toLowerCase()}`,
    alt: `${name}, ${item.label.toLowerCase()}`,
    kind: item.kind,
    position: index,
    status: "generated",
    sourcePhoto: job.sourcePhotos[0]?.file,
  }));
}

/** A fresh take on one image, after the client asked for it to be redone. */
export function redoSampleImage(image: ProductImage, round: number): ProductImage {
  const base = GENERATED_KINDS.find((item) => item.kind === image.kind) ?? GENERATED_KINDS[0];
  return { ...image, url: placeholderImage(`${base.label}, redone`, (base.hue + 60 + round * 35) % 360), status: "generated" };
}
