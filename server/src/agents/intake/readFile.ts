// Gets a client's product file into a form a model can read. A PDF is passed
// on as it is, because the models read PDFs themselves, scans and tables
// included. Word, Excel, CSV and text files are turned into plain text here.
//
// A client's file is untrusted. Nothing in it is run, and every way it can be
// unreadable ends in a sentence the client can act on.

import { extname } from "node:path";
import { unzipSync } from "fflate";
import mammoth from "mammoth";
import readExcelFile from "read-excel-file/node";
import type { ModelFile } from "../../models/types";
import { AgentError } from "../../pipeline/agents";

export type ReadFile = { kind: "pdf"; file: ModelFile } | { kind: "text"; text: string };

/** Longer than any single product's sheet. A file past this is a catalogue, not a product file. */
export const MAX_TEXT_CHARS = 200_000;
/** A .docx or .xlsx is a zip. One that unpacks to more than this is refused before it is opened. */
const MAX_UNPACKED_BYTES = 150 * 1024 * 1024;

const unreadable = (message: string) => new AgentError(message, { permanent: true });

/** Adds up what a zip says its files unpack to, without unpacking any of them. */
function unpackedSize(bytes: Buffer): number {
  let total = 0;
  unzipSync(bytes, {
    filter(file) {
      total += file.originalSize;
      return false;
    },
  });
  return total;
}

function checkZip(bytes: Buffer, kind: string): void {
  if (bytes.subarray(0, 2).toString("latin1") !== "PK") throw unreadable(`This file is named as ${kind} but is not one. Save it again from ${kind === "a Word file" ? "Word" : "Excel"}, or upload a PDF.`);
  let size: number;
  try {
    size = unpackedSize(bytes);
  } catch {
    throw unreadable(`This file is damaged and could not be opened. Save it again, or upload a PDF.`);
  }
  if (size > MAX_UNPACKED_BYTES) throw unreadable("This file is too large to read once opened. Remove any embedded pictures or videos, or upload a PDF.");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** Word's content as plain text: one line per paragraph or table row, cells separated by bars. */
function htmlToText(html: string): string {
  return html
    // A cell's own paragraphs must not break its row across lines.
    .replace(/<(td|th)[^>]*>([\s\S]*?)<\/\1>/gi, (_cell, tag: string, inner: string) => `<${tag}>${inner.replace(/<\/p>\s*<p[^>]*>/gi, " ").replace(/<\/?p[^>]*>/gi, "")}</${tag}>`)
    .replace(/<\/(td|th)>\s*<(td|th)[^>]*>/gi, " | ")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/(p|h[1-6]|li|tr|table|ul|ol|div)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
      const key = name.toLowerCase();
      if (key in ENTITIES) return ENTITIES[key];
      if (key.startsWith("#x")) return String.fromCodePoint(parseInt(key.slice(2), 16) || 0xfffd);
      if (key.startsWith("#")) return String.fromCodePoint(Number(key.slice(1)) || 0xfffd);
      return whole;
    });
}

async function readWord(bytes: Buffer): Promise<string> {
  checkZip(bytes, "a Word file");
  try {
    // Pictures are dropped: only the words are sent on.
    const result = await mammoth.convertToHtml({ buffer: bytes }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) });
    return htmlToText(result.value);
  } catch {
    throw unreadable("This Word file could not be opened. Save it again as .docx, or upload a PDF.");
  }
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).replace(/\s+/g, " ").trim();
}

async function readExcel(bytes: Buffer): Promise<string> {
  checkZip(bytes, "an Excel file");
  try {
    const sheets = (await readExcelFile(bytes)) as { sheet: string; data: unknown[][] }[];
    return sheets
      .map(({ sheet, data }) => {
        const rows = data.map((row) => row.map(cell)).filter((row) => row.some(Boolean));
        return rows.length ? `Sheet: ${sheet}\n${rows.map((row) => row.join(" | ")).join("\n")}` : "";
      })
      .filter(Boolean)
      .join("\n\n");
  } catch {
    throw unreadable("This Excel file could not be opened. Save it again as .xlsx, or upload a PDF.");
  }
}

function readPlain(bytes: Buffer): string {
  const utf8 = bytes.toString("utf8").replace(/^﻿/, "");
  // A file saved in an older Windows encoding shows up as many replacement characters when read as UTF-8.
  const broken = (utf8.match(/�/g) ?? []).length;
  return broken > utf8.length / 200 ? bytes.toString("latin1") : utf8;
}

/** Tidies text for sending: no control characters, no long runs of blank lines. */
const tidy = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export async function readProductFile(filename: string, bytes: Buffer): Promise<ReadFile> {
  const extension = extname(filename).toLowerCase();
  if (extension === ".pdf") {
    if (!bytes.subarray(0, 1024).includes("%PDF-")) throw unreadable("This file is named as a PDF but is not one. Export it as a PDF again and upload it.");
    return { kind: "pdf", file: { filename, contentType: "application/pdf", bytes } };
  }
  let text: string;
  if (extension === ".docx") text = await readWord(bytes);
  else if (extension === ".xlsx") text = await readExcel(bytes);
  else if (extension === ".csv" || extension === ".txt") text = readPlain(bytes);
  else throw unreadable(`We cannot read ${extension || "this kind of"} files. Upload the product details as a PDF, Word (.docx), Excel (.xlsx), CSV or text file.`);

  text = tidy(text);
  if (text.length < 20) throw unreadable("This file has no text we can read. If the details are in a picture or a scan, upload them as a PDF.");
  if (text.length > MAX_TEXT_CHARS) throw unreadable("This file is too long to be about one product. Upload a file that describes only this product.");
  return { kind: "text", text };
}
