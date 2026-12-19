export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_THUMBNAIL_BYTES = 64 * 1024;
export const validPhotoId = value => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);

export function validatePhotoFile(file) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw Error("Choose a JPEG, PNG or WebP photo.");
  if (!file.size || file.size > MAX_FILE_BYTES) throw Error("Choose a photo smaller than 8 MB.");
}

export async function preparePhoto(file) {
  validatePhotoFile(file);
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 24_000_000) throw Error("Choose a photo smaller than 24 megapixels.");
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.65, 0.45]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", quality));
      if (blob?.type === "image/webp" && blob.size <= MAX_THUMBNAIL_BYTES) {
        return await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve({ image: reader.result, bytes: blob.size });
          reader.onerror = () => reject(Error("Photo could not be read. Try another file."));
          reader.readAsDataURL(blob);
        });
      }
    }
    throw Error("Photo could not be compressed. Try a smaller photo.");
  } finally { bitmap.close(); }
}

export function createPhotoCache(load, limit = 32) {
  const entries = new Map();
  return { load(id) {
    if (!validPhotoId(id)) return Promise.reject(Error("Photo unavailable"));
    if (entries.has(id)) return entries.get(id);
    const request = Promise.resolve().then(() => load(id)).catch(error => { if (entries.get(id) === request) entries.delete(id); throw error; });
    entries.set(id, request);
    if (entries.size > limit) entries.delete(entries.keys().next().value);
    return request;
  } };
}
