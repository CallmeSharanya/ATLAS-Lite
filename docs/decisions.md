# Architecture and Dependency Decisions

## Dependencies and Licences

| Package | Version | Licence | Purpose |
|---------|---------|---------|---------|
| `next` | ^16 | MIT | App framework (App Router, API routes) |
| `react` | ^19 | MIT | UI library |
| `react-dom` | ^19 | MIT | React DOM renderer |
| `typescript` | ^6 | Apache-2.0 | Type safety |
| `tailwindcss` | ^4 | MIT | Utility-first CSS |
| `@tailwindcss/postcss` | ^4 | MIT | Tailwind PostCSS integration |
| `postcss` | ^8 | MIT | CSS processing |
| `eslint` | ^9 | MIT | Linting |
| `eslint-config-next` | ^16 | MIT | Next.js ESLint rules |
| `@aws-sdk/client-s3` | ^3 | Apache-2.0 | S3 operations |
| `@aws-sdk/s3-presigned-post` | ^3 | Apache-2.0 | Presigned POST for uploads |
| `@aws-sdk/s3-request-presigner` | ^3 | Apache-2.0 | Presigned GET for downloads |
| `playcanvas` | ^2 | MIT | 3D engine and Gaussian-splat rendering |
| `leaflet` | ^1 | BSD-2-Clause | Map (used by `MapView`, currently not on any page) |
| `react-leaflet` | ^5 | Hippocratic-2.1 | React bindings for Leaflet (same) |
| `motion` | ^14 | MIT | Animations (used by `LoginDialog`, currently not on any page) |

### Worker (Python, added in Phase 7)

| Package | Licence | Purpose |
|---------|---------|---------|
| `boto3` | Apache-2.0 | S3 access from Python |
| `plyfile` | MIT/BSD | Read PLY file headers and vertex counts |
| `gTTS` | MIT | Text-to-speech for narration audio |
| `python-dotenv` | BSD-3 | Read `.env` files |
| `splat-transform` (npm CLI) | MIT | Convert PLY → SOG quality ladder |

## Key Decisions

1. **No database** — metadata lives as JSON files in S3. Suitable for tens to low hundreds of places. Avoids the complexity of provisioning and managing a DB for a project of this scale.

2. **Private S3 bucket with presigned URLs** — all downloads and uploads go through time-limited signed URLs generated server-side. AWS keys never reach the browser.

3. **In-memory cache (30s TTL, write-invalidation)** — avoids hammering `ListObjects` on every API call while keeping data reasonably fresh.

4. **`createPresignedPost` for uploads** — enables server-side enforcement of file size limits via `content-length-range` conditions, which `PutObject` presigned URLs cannot do.

5. **Constant-time comparison for auth** — prevents timing attacks against `UPLOAD_CODE` and `ADMIN_TOKEN`.

6. **Vendor-bundled camera-controls** — copied from `node_modules` to `public/vendor/` via postinstall, so the viewer works offline without CDN dependencies.

7. **Camera-controls imported as an npm subpath** — the viewer imports `CameraControls` from `playcanvas/scripts/esm/camera-controls.mjs` instead of loading `/vendor/camera-controls.mjs` as a script asset. The published module imports the bare specifier `playcanvas`, which a plain browser `import()` cannot resolve, and resolving it to a second copy of the engine would break PlayCanvas' `instanceof Script` registration check. The npm import lets the bundler reuse the same engine instance. The `public/vendor/` copy is still produced for offline/reference use.

8. **Worker builds decimated rungs in two steps** — `splat-transform` v3.12 only accepts `--decimate` as the last action with a `.ply` output, so the worker writes `rN.decimated.ply` and then converts it to `rN.sog`. It also resolves the CLI with `shutil.which`, because on Windows npm installs it as `splat-transform.cmd`.

9. **Extra admin endpoints** — `GET /api/admin/places` (all places, including `awaiting_upload` and `failed`, and the login check) and `GET /api/places/{id}/admin` (package with draft narration). SPEC section 5 has no endpoint that returns drafts, which the editor needs.

10. **Viewer downloads rungs with `fetch`** — this measures bandwidth exactly and gives a blob URL the engine loads. It needs the S3 CORS rule in `README.md`. Audio is also played from a blob URL so it works from the offline cache without Range requests.

11. **Pure logic in import-free modules** — `src/lib/geo.ts` and `src/lib/narration.ts` have no imports, so `npm test` runs them with Node's built-in TypeScript support (`--experimental-strip-types`) and no extra test dependency. This needs `allowImportingTsExtensions` in `tsconfig.json`.

12. **LLM source tools suggest, a person approves** — Gemini helps find and attach sources, but never approves narration or creates a source on its own. "Suggest" may only use source ids from the saved `sources.json` (others are dropped server-side), so it cannot invent citations. SPEC section 12 rules out claim-verification models; these tools only assist the human reviewer.

13. **Grounded search results are not stored** — the Gemini API terms ("Grounding with Google Search") allow grounded results, including their links and titles, to be shown only to the user who asked, together with Google's search suggestions, and not cached or stored. "Find sources" therefore returns results to the admin's screen only and shows the suggestions; the admin opens a page and adds it as their own source with "Add from link".

14. **Gemini over plain fetch** — the Interactions API (`/v1beta/interactions`, `google_search` tool) is called with `fetch`, so no SDK dependency was added. The key is optional: without it the editor hides the two Gemini tools.

15. **Link preview blocks internal addresses** — "Add from link" fetches admin-supplied URLs on the server, so it allows only http(s), checks that every resolved address and every redirect hop is public (no localhost, private ranges or the cloud metadata address), times out after 8 s and reads at most 512 KB.

16. **Gemini drafts hotspots and narration; the admin approves** — the team chose LLM-drafted content with human approval (not fully automatic publishing), so the "Reviewed by" line stays true. Hotspot ideas are names only, because a text model cannot see the 3D scan; the admin places each one. Draft sources come from the model's own knowledge (no web search), so every proposed link is opened on the server and kept only if the page exists and mentions the place and hotspot. This catches dead and invented links, not pages that fail to support the claim — that check stays with the reviewer. Drafts never use the oral-tradition label, which needs an interview recorded by a person.

17. **Viewer writes SOG version 2** — splat-transform 3.x writes SOG version 3 by default, which the PlayCanvas 2.23 engine renders as a grey blob (missing `scales_mins` / `sh0_mins` uniforms). The worker passes `--sog-version 2`, the format the engine supports; it only drops features this project does not use.

18. **Start view from the worker** — real scans include far background (Scaniverse adds a shell about 240 m out), so framing on the bounding box shows the outside of a ball. The worker stores `view` in the manifest: the median splat position and the 60th-percentile distance from it, which frames the scanned subject.

19. **Tiering per quality level, from measured demand** — storage classes are chosen per rung, not per place, using download counts the viewer reports (no visitor data is stored). The first rung stays hot; unused rungs move to Standard-IA after a full window; the original scan goes to Glacier Instant Retrieval (millisecond reads, so reprocessing still works). Objects under 128 KiB stay in Standard because Standard-IA and Glacier IR bill them as 128 KiB. Decisions and counts are written to `tiering/<id>.json` and the audit log.

20. **Audit log as a hash chain in S3** — records live at `audit/<12-digit seq>.json`. Each holds the SHA-256 of the record before it, computed over canonical JSON (sorted keys, no spaces, whole numbers only) so the TypeScript app and the Python worker produce identical hashes. Records are written with `If-None-Match: *`, so two writers can never claim the same sequence number, and with Object Lock retention (governance mode) when the bucket and IAM allow it; otherwise they are written unlocked and the dashboard says so. A failed append is logged but never blocks the action it describes.

21. **Delete is recoverable, Delete permanently is not** — with versioning on, Delete adds delete markers (the place disappears but can be restored); Delete permanently removes every version and marker, for privacy requests. Without versioning, Delete is already permanent and the admin is told so.
