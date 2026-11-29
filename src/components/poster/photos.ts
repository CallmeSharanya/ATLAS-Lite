/**
 * Decorative images (AI-generated, upscaled 4x with Real-ESRGAN). They never
 * stand in for a community scan. A photo with a `source` gets a footer credit.
 * Files: public/photos/ (photos.json lists them).
 */
import manifest from "../../../public/photos/photos.json";

export type PhotoInfo = {
  slug: string;
  subject: string;
  artist: string;
  width: number;
  height: number;
  source: string;
  licence: string;
};

export const ALL_PHOTOS = manifest as PhotoInfo[];
export const PHOTOS: Record<string, PhotoInfo> = Object.fromEntries(ALL_PHOTOS.map((photo) => [photo.slug, photo]));

export function photoSrc(photo: PhotoInfo): string {
  return `/photos/${photo.slug}.jpg`;
}
