import type { SupplementalImage } from "./model";

export const emptyCrop = { top: 0, right: 0, bottom: 0, left: 0 };
export const MIN_IMAGE_WIDTH = 25;
export const MIN_CROP_PERCENT = 15;
const MAX_IMAGE_DIMENSION = 1800;
const MAX_DATA_LENGTH = 900_000;

export function isSupplementalImage(value: unknown): value is SupplementalImage {
  if (!value || typeof value !== "object") return false;
  const { id, title, src, pixelWidth, pixelHeight, width, crop } = value as Partial<SupplementalImage>;
  const inRange = (number: unknown, min: number, max: number) =>
    typeof number === "number" && Number.isInteger(number) && number >= min && number <= max;
  return typeof id === "string" && id.length > 0 &&
    typeof title === "string" && title.length <= 100 &&
    typeof src === "string" && src.length <= MAX_DATA_LENGTH &&
    /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(src) &&
    inRange(pixelWidth, 1, MAX_IMAGE_DIMENSION) && inRange(pixelHeight, 1, MAX_IMAGE_DIMENSION) &&
    inRange(width, MIN_IMAGE_WIDTH, 100) && Boolean(crop &&
      [crop.top, crop.right, crop.bottom, crop.left].every((edge) => inRange(edge, 0, 100 - MIN_CROP_PERCENT)) &&
      crop.left + crop.right <= 100 - MIN_CROP_PERCENT &&
      crop.top + crop.bottom <= 100 - MIN_CROP_PERCENT);
}

export async function readSupplementalImage(file: File) {
  if (file.size > 32 * 1024 * 1024) throw new Error("32MB以下の画像を選んでください。");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("画像を読み込めません。JPEG・PNGなどの画像を選んでください。");
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("画像のサイズを取得できませんでした。");
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("このブラウザでは画像を処理できません。");
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    for (let limit = MAX_IMAGE_DIMENSION; limit >= 350; limit = Math.floor(limit * 0.75)) {
      const ratio = Math.min(1, limit / longest);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/webp", 0.86);
      if (src.length <= MAX_DATA_LENGTH && src !== "data:,") {
        return { src, pixelWidth: canvas.width, pixelHeight: canvas.height };
      }
    }
    throw new Error("画像を保存できるサイズに縮小できませんでした。");
  } finally {
    URL.revokeObjectURL(url);
  }
}
