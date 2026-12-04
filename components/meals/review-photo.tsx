import Image from "next/image";

const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_JPEG_BYTES = 384 * 1024;
const SUPPORTED_IMAGE = /^(image\/(jpeg|png|webp|avif|heic|heif))$/i;
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif";

/** Decode using the browser's oriented image dimensions and create a fresh JPEG without source metadata. */
export async function prepareReviewPhoto(file: File): Promise<string> {
  if (file.size === 0 || file.size > MAX_INPUT_BYTES) throw new Error("Choose a photo under 32 MB.");
  if (!SUPPORTED_IMAGE.test(file.type) && !(!file.type && /\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name))) {
    throw new Error("Choose a JPEG, PNG, WebP, AVIF or HEIC photo.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("This browser couldn’t open that photo. Try a JPEG or PNG."));
      image.src = url;
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 64_000_000) throw new Error("Choose a photo of 64 megapixels or smaller.");
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser couldn’t prepare the photo. Try another browser.");
    let scale = Math.min(1, 1600 / Math.max(width, height));
    for (let attempt = 0; attempt < 6; attempt++) {
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.84);
      const prefix = "data:image/jpeg;base64,";
      if (!jpeg.startsWith(prefix)) throw new Error("Your browser couldn’t create a JPEG. Try another photo.");
      const base64 = jpeg.slice(prefix.length);
      if (base64.length > 0 && base64.length <= MAX_JPEG_BYTES / 3 * 4) return base64;
      scale *= 0.72;
    }
    throw new Error("This photo is too detailed to upload. Try a smaller photo.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function ReviewPhoto({ reviewId, title }: { reviewId: string; title: string }) {
  const src = `/api/recipes/reviews/${encodeURIComponent(reviewId)}/photo`;
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" aria-label={`View full photo of ${title}`}
      className="block overflow-hidden rounded-xl bg-cc-cream">
      <Image src={src} alt={`Photo of ${title}`} width={600} height={400} unoptimized
        className="h-40 w-full object-contain" />
    </a>
  );
}
