import { inlineHtml } from "../../lib/html";
import type { Block, PageSpec } from "../../types/product-schema";

const Inline = ({ html, as: Tag = "span" }: { html: string; as?: "span" | "p" | "li" | "td" }) => (
  <Tag dangerouslySetInnerHTML={inlineHtml(html)} />
);

const Tick = () => (
  <span aria-hidden="true" className="mt-1 flex size-4 shrink-0 items-center justify-center rounded-full bg-ok-50 text-[10px] font-bold text-ok-700">
    ✓
  </span>
);

function CheckList({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2">
          <Tick />
          <Inline html={item} />
        </li>
      ))}
    </ul>
  );
}

function StepList({ items }: { items: string[] }) {
  return (
    <ol className="flex flex-col gap-2">
      {items.map((item, index) => (
        <li key={index} className="flex gap-3">
          <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">
            {index + 1}
          </span>
          <Inline html={item} />
        </li>
      ))}
    </ol>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "h2":
      return <h3 className="text-xl font-semibold tracking-tight">{block.text}</h3>;
    case "lead":
      return (
        <div className="flex flex-col gap-2 rounded-control bg-brand-50 px-4 py-3">
          {(Array.isArray(block.html) ? block.html : [block.html]).map((html, index) => (
            <Inline key={index} html={html} as="p" />
          ))}
        </div>
      );
    case "h3":
      return <h4 className="pt-2 text-base font-semibold">{block.text}</h4>;
    case "p":
      return <Inline html={block.html} as="p" />;
    case "cards":
      return (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {block.items.map((item, index) => (
            <li key={index} className="flex flex-col gap-1 rounded-control border border-line p-3">
              <span className="font-semibold">{item.title}</span>
              <span className="text-sm text-muted">
                <Inline html={item.html} />
              </span>
            </li>
          ))}
        </ul>
      );
    case "panels":
      return (
        <ul className={block.wide ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"}>
          {block.items.map((item, index) => (
            <li key={index} className="flex flex-col gap-2 overflow-hidden rounded-control border border-line">
              <span className="bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white">{item.title}</span>
              <div className="flex flex-col gap-2 px-3 pb-3 text-sm">
                {item.html && <Inline html={item.html} as="p" />}
                {item.steps && <StepList items={item.steps} />}
                {item.checks && <CheckList items={item.checks} />}
              </div>
            </li>
          ))}
        </ul>
      );
    case "checks":
      return <CheckList items={block.items} />;
    case "steps":
      return <StepList items={block.items} />;
    case "note":
      return (
        <div className="rounded-control border border-work-700/20 bg-work-50 px-4 py-3 text-work-700">
          <Inline html={block.html} />
        </div>
      );
    case "warn":
      return (
        <div className="flex flex-col gap-2 rounded-control border border-wait-700/25 bg-wait-50 px-4 py-3 text-wait-700">
          <span className="font-semibold">{block.title ?? "Safety"}</span>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {block.items.map((item, index) => (
              <Inline key={index} html={item} as="li" />
            ))}
          </ul>
        </div>
      );
    case "spec":
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-canvas text-left">
                <th scope="col" className="border border-line px-3 py-2 font-semibold">
                  {block.head?.[0] ?? "Specification"}
                </th>
                <th scope="col" className="border border-line px-3 py-2 font-semibold">
                  {block.head?.[1] ?? "Details"}
                </th>
              </tr>
            </thead>
            <tbody>
              {block.rows.map(([label, html], index) => (
                <tr key={index}>
                  <th scope="row" className="border border-line px-3 py-2 text-left font-medium">
                    {label}
                  </th>
                  <td className="border border-line px-3 py-2" dangerouslySetInnerHTML={inlineHtml(html)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "box":
      return (
        <div className="flex flex-col gap-2">
          <span className="font-semibold">{block.title ?? "What is in the box"}</span>
          <ul className="flex flex-col gap-1.5">
            {block.items.map((item, index) => (
              <li key={index} className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{item.qty}</span>
                <Inline html={item.html} />
              </li>
            ))}
          </ul>
        </div>
      );
    case "faq":
      return (
        <div className="flex flex-col gap-2">
          {block.items.map((item, index) => (
            <details key={index} className="rounded-control border border-line px-3 py-2">
              <summary className="cursor-pointer font-medium">{item.q}</summary>
              <div className="pt-2 text-muted">
                <Inline html={item.a} />
              </div>
            </details>
          ))}
        </div>
      );
    case "foot":
      return <p className="pt-2 text-sm italic text-muted">{block.text}</p>;
  }
}

const Blocks = ({ blocks }: { blocks: Block[] }) => (
  <div className="flex flex-col gap-3">
    {blocks.map((block, index) => (
      <BlockView key={index} block={block} />
    ))}
  </div>
);

const SectionLabel = ({ children }: { children: string }) => (
  <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{children}</h2>
);

/**
 * Shows a product page the way the store will lay it out: the short
 * description, the main description, the two tabs, and how it appears in search.
 */
export function PagePreview({ page, name }: { page: PageSpec; name: string }) {
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <SectionLabel>Next to the product photos</SectionLabel>
        {/* Styled like the page's title, but not a heading: the screen already has the name as its main heading. */}
        <p className="text-2xl font-semibold tracking-tight">{name}</p>
        <p className="font-medium">{page.shortDescription.tagline}</p>
        <p>{page.shortDescription.text}</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {page.shortDescription.bullets.map((bullet, index) => (
            <Inline key={index} html={bullet} as="li" />
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <SectionLabel>Description</SectionLabel>
        <Blocks blocks={page.description} />
      </section>

      {page.tabs.map((tab) => (
        <section key={tab.title} className="flex flex-col gap-3">
          <SectionLabel>{`Tab: ${tab.title}`}</SectionLabel>
          <Blocks blocks={tab.blocks} />
        </section>
      ))}

      <section className="flex flex-col gap-3">
        <SectionLabel>In search results</SectionLabel>
        <div className="flex flex-col gap-1 rounded-control border border-line p-3">
          <span className="text-lg text-brand-700">{page.seo.title}</span>
          <span className="text-sm text-muted">{page.seo.description}</span>
        </div>
        <p className="text-sm text-muted">Search terms this page is written for: {page.seo.focusKeywords.join(", ")}</p>
      </section>
    </div>
  );
}
