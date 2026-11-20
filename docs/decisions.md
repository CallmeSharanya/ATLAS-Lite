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
