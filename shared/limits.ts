/** What a client may upload for one product. The web app checks these first; the server checks them again. */
export const UPLOAD_LIMITS = {
  productFileTypes: [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt"],
  productFileMaxMb: 20,
  photoTypes: ["image/jpeg", "image/png", "image/webp"],
  photoMaxMb: 10,
  maxPhotos: 12,
};
