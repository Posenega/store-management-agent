/** What a client may upload for one product. The web app checks these first; the server checks them again. */
export const UPLOAD_LIMITS = {
  // The older .doc and .xls formats are not accepted: the agents cannot read them reliably.
  productFileTypes: [".pdf", ".docx", ".xlsx", ".csv", ".txt"],
  productFileMaxMb: 20,
  photoTypes: ["image/jpeg", "image/png", "image/webp"],
  photoMaxMb: 10,
  maxPhotos: 12,
};
