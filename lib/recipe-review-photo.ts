export const REVIEW_PHOTO_MAX_BYTES = 384 * 1024;

export function decodeReviewPhoto(value: unknown): Buffer | null {
  if (typeof value !== "string" || value.length < 8 || value.length > 4 * Math.ceil(REVIEW_PHOTO_MAX_BYTES / 3)) return null;
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value || bytes.length > REVIEW_PHOTO_MAX_BYTES ||
      bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
      bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;
  return bytes;
}
