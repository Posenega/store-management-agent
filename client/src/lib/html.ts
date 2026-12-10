/**
 * Page text may carry two inline tags, <strong> and <em>, and nothing else.
 * This escapes everything and then lets only those two back in, so text from a
 * client's file or from a model can be shown without running anything in it.
 */
export function inlineHtml(html: string): { __html: string } {
  const escaped = html
    .replace(/&(?!(?:amp|lt|gt|quot|#\d+);)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return { __html: escaped.replace(/&lt;(\/?)(strong|em)&gt;/g, "<$1$2>") };
}
