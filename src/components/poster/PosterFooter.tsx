import { ALL_PHOTOS } from "./photos";

/** Footer; lists credits for any sourced photograph (AI-generated images need none). */
export function PosterFooter() {
  const credited = ALL_PHOTOS.filter((photo) => photo.source);
  return (
    <footer className="border-t border-cream/10 px-5 py-10 text-center text-cream/60 sm:px-8">
      <p className="eyebrow">Atlas Lite · look closely, leave a trace for others</p>
      {credited.length > 0 && (
        <details className="mx-auto mt-4 max-w-2xl text-sm">
          <summary className="serif-italic cursor-pointer text-base">Photo credits</summary>
          <ul className="mt-3 space-y-1">
            {credited.map((photo) => (
              <li key={photo.slug}>
                <a href={photo.source} target="_blank" rel="noreferrer" className="draw-link">
                  {photo.subject}
                </a>{" "}
                · {photo.artist} · {photo.licence}
              </li>
            ))}
          </ul>
        </details>
      )}
    </footer>
  );
}
