// Checks on what a client uploads. The web app checks the same limits first,
// for a quicker answer; these are the ones that count.

import { extname } from "node:path";
import { UPLOAD_LIMITS } from "../../../shared/limits";
import { invalid } from "../errors";

export interface Upload {
  filename: string;
  /** What the browser said the file is. Not trusted for photos: the bytes are checked. */
  mimetype: string;
  size: number;
  /** Where the upload was put while the request is handled. */
  path: string;
}

const MB = 1024 * 1024;

/** What kind of picture these bytes are, going by how the file starts. Null if it is not one we accept. */
export function sniffImage(head: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head.length >= 12 && head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

const PRODUCT_FILE_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".txt": "text/plain",
};

/** A file name that is safe to show and to store: no folders, no control characters, not too long. */
export function cleanFilename(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").trim().slice(0, 120);
  return cleaned || "file";
}

/** Checks a product file and says what type to record for it. */
export function checkProductFile(upload: Upload): { filename: string; contentType: string } {
  const filename = cleanFilename(upload.filename);
  const extension = extname(filename).toLowerCase();
  if (!UPLOAD_LIMITS.productFileTypes.includes(extension)) {
    throw invalid(`The product file must be one of: ${UPLOAD_LIMITS.productFileTypes.join(", ")}.`);
  }
  if (upload.size === 0) throw invalid("The product file is empty.");
  if (upload.size > UPLOAD_LIMITS.productFileMaxMb * MB) throw invalid(`The product file is larger than ${UPLOAD_LIMITS.productFileMaxMb} MB.`);
  return { filename, contentType: PRODUCT_FILE_TYPES[extension] };
}

/** Checks a photo by its bytes and says what type it really is. */
export function checkPhoto(upload: Upload, head: Buffer): { filename: string; contentType: string } {
  const filename = cleanFilename(upload.filename);
  if (upload.size > UPLOAD_LIMITS.photoMaxMb * MB) throw invalid(`"${filename}" is larger than ${UPLOAD_LIMITS.photoMaxMb} MB.`);
  const contentType = sniffImage(head);
  if (!contentType) throw invalid(`"${filename}" is not a JPG, PNG or WebP picture.`);
  return { filename, contentType };
}
