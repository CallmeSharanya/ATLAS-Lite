import Image from "next/image";
import { photoSrc, type PhotoInfo } from "./photos";

/** A photograph that fills its (positioned) parent, optionally drifting slowly. */
export function Photo({
  photo,
  position = "50% 50%",
  drift = false,
  priority = false,
  quality = 85,
  sizes = "100vw",
  className = "",
}: {
  photo: PhotoInfo;
  position?: string;
  drift?: boolean;
  priority?: boolean;
  /** JPEG quality of the resized copy; must be listed in next.config images.qualities. */
  quality?: 75 | 85 | 90;
  sizes?: string;
  className?: string;
}) {
  return (
    <div className={`absolute inset-0 overflow-hidden ${className}`}>
      <Image
        src={photoSrc(photo)}
        alt={photo.subject}
        fill
        priority={priority}
        quality={quality}
        sizes={sizes}
        className={`object-cover ${drift ? "ken-burns" : ""}`}
        style={{ objectPosition: position }}
      />
    </div>
  );
}
