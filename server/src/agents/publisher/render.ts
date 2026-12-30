// Turns a product page (blocks of text) into the HTML the shop shows. With a
// client's own layout the result is the exact markup of their existing pages;
// without one it is plain HTML that any theme can style.
//
// Page text comes from a model that read a client's file, so nothing in it is
// trusted: only <strong> and <em> survive as markup, and square brackets are
// written as codes, because WordPress runs [shortcodes] it finds in a page.

import type { Block, PageSpec } from "../../../../shared/product-schema";
import type { ShopPage } from "../../profiles";

const ENTITY = /&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)/g;
const brackets = (value: string) => value.replace(/\[/g, "&#91;").replace(/\]/g, "&#93;");
const unescape = (value: string) => value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&");
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** Plain text as HTML text. */
export const escapeText = (value: string): string => brackets(oneLine(unescape(value)).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));

/** Text that may carry <strong> and <em>. Everything else that looks like markup is shown as text. */
export function inlineHtml(value: string): string {
  const parts = oneLine(value).split(/(<\/?(?:strong|em)>)/);
  const open: string[] = [];
  let paired = true;
  for (const part of parts) {
    const tag = /^<(\/?)(strong|em)>$/.exec(part);
    if (!tag) continue;
    if (!tag[1]) open.push(tag[2]);
    else if (open.pop() !== tag[2]) paired = false;
  }
  const keepTags = paired && open.length === 0;
  return parts.map((part) => (/^<\/?(?:strong|em)>$/.test(part) ? (keepTags ? part : "") : brackets(part.replace(ENTITY, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")))).join("");
}

export interface RenderedPage {
  description: string;
  shortDescription: string;
  /** Empty when the shop has no tabs of its own: their contents are then at the end of the description. */
  tabs: { title: string; html: string }[];
}

/** A block after one of these gets some space above it. */
const SPACE_AFTER = new Set<Block["type"]>(["checks", "warn", "spec", "faq"]);

function createRenderer(layout: ShopPage["layout"] | null) {
  /** A class attribute, or nothing when the shop has no layout of its own. */
  const cls = (...names: (string | false)[]) => {
    const used = names.filter(Boolean);
    return layout && used.length ? ` class="${used.map((name) => `${layout.prefix}-${name}`).join(" ")}"` : "";
  };
  const icon = (name: string) => {
    if (!layout) return "";
    const drawing = layout.icons[name] ?? layout.icons["check-circle"];
    return drawing ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${drawing}"/></svg>` : "";
  };
  const items = (lines: string[]) => lines.map((line) => `<li>${inlineHtml(line)}</li>`).join("");
  const checks = (lines: string[]) => `<ul${cls("check")}>${items(lines)}</ul>`;
  const steps = (lines: string[]) => `<ol${cls("steps")}>${items(lines)}</ol>`;

  function block(entry: Block, space: boolean): string {
    const gap = space && "gap";
    switch (entry.type) {
      case "h2":
        return `<h2>${escapeText(entry.text)}</h2>`;
      case "h3":
        return `<h3${cls(gap)}>${escapeText(entry.text)}</h3>`;
      case "lead":
        return `<div${cls("lead")}>${(Array.isArray(entry.html) ? entry.html : [entry.html]).map((text) => `<p>${inlineHtml(text)}</p>`).join("")}</div>`;
      case "p":
        return `<p>${inlineHtml(entry.html)}</p>`;
      case "cards":
        return `<div${cls("grid")}>${entry.items.map((item) => `<div${cls("card")}>${layout ? `<div${cls("ic")}>${icon(item.icon)}</div>` : ""}<h4>${escapeText(item.title)}</h4><p>${inlineHtml(item.html)}</p></div>`).join("")}</div>`;
      case "panels":
        return `<div${cls(entry.wide ? "two" : "three")}>${entry.items
          .map((item) => {
            const body = `${item.html ? `<p>${inlineHtml(item.html)}</p>` : ""}${item.steps?.length ? steps(item.steps) : ""}${item.checks?.length ? checks(item.checks) : ""}`;
            return `<div${cls("base")}><div${cls("base-h")}>${icon(item.icon)}<h3>${escapeText(item.title)}</h3></div><div${cls("base-b")}>${body}</div></div>`;
          })
          .join("")}</div>`;
      case "checks":
        return checks(entry.items);
      case "steps":
        return steps(entry.items);
      case "note":
        return `<div${cls("note", gap)}><p>${inlineHtml(entry.html)}</p></div>`;
      case "warn":
        return `<div${cls("warn", gap)}><h3>${icon("warning")}${escapeText(entry.title ?? "Safety")}</h3><ul>${items(entry.items)}</ul></div>`;
      case "spec": {
        const [label, value] = entry.head ?? ["Specification", "Details"];
        return `<table${cls("spec")}><thead><tr><th scope="col">${escapeText(label)}</th><th scope="col">${escapeText(value)}</th></tr></thead><tbody>${entry.rows.map(([name, text]) => `<tr><th scope="row">${escapeText(name)}</th><td>${inlineHtml(text)}</td></tr>`).join("")}</tbody></table>`;
      }
      case "box": {
        const title = `<h3>${escapeText(entry.title ?? "What is in the box")}</h3>`;
        if (!layout) return `${title}<ul>${entry.items.map((item) => `<li>${Number(item.qty)} × ${inlineHtml(item.html)}</li>`).join("")}</ul>`;
        return `<div${cls("gap")}>${title}<div${cls("box")}>${entry.items.map((item) => `<div${cls("item")}><div${cls("qty")}>${Number(item.qty)}</div><div>${inlineHtml(item.html)}</div></div>`).join("")}</div></div>`;
      }
      case "faq":
        return entry.items.map((item) => `<details><summary>${escapeText(item.q)}</summary><p>${inlineHtml(item.a)}</p></details>`).join("");
      case "foot":
        return `<p${cls("foot")}>${escapeText(entry.text)}</p>`;
    }
  }
  return (blocks: Block[]) => blocks.map((entry, at) => block(entry, at > 0 && SPACE_AFTER.has(blocks[at - 1].type))).join("");
}

export function renderPage(page: PageSpec, shop: ShopPage | null | undefined): RenderedPage {
  const blocks = createRenderer(shop?.layout ?? null);
  const { tagline, text, bullets } = page.shortDescription;
  const shortDescription = `<p>${tagline ? `<strong>${escapeText(tagline)}</strong> ` : ""}${inlineHtml(text)}</p>${bullets.length ? `<ul>${bullets.map((bullet) => `<li>${inlineHtml(bullet)}</li>`).join("")}</ul>` : ""}`;
  if (!shop) {
    const sections = page.tabs.filter((tab) => tab.blocks.length > 0).map((tab) => `<h2>${escapeText(tab.title)}</h2>${blocks(tab.blocks)}`);
    return { description: `${blocks(page.description)}${sections.join("")}`, shortDescription, tabs: [] };
  }
  const { prefix, css } = shop.layout;
  return {
    description: `<div class="${prefix}"><style>${css}</style>${blocks(page.description)}</div>`,
    shortDescription,
    tabs: page.tabs.filter((tab) => tab.blocks.length > 0).map((tab) => ({ title: tab.title, html: `<div class="${prefix}">${blocks(tab.blocks)}</div>` })),
  };
}
