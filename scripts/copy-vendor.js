/**
 * postinstall script: copies PlayCanvas camera-controls to public/vendor/
 * so the viewer works offline (no CDN dependency).
 *
 * Run automatically after `npm install` via the "postinstall" script in package.json.
 */

const fs = require("fs");
const path = require("path");

const src = path.join(
  __dirname,
  "..",
  "node_modules",
  "playcanvas",
  "scripts",
  "esm",
  "camera-controls.mjs"
);
const destDir = path.join(__dirname, "..", "public", "vendor");
const dest = path.join(destDir, "camera-controls.mjs");

// Only copy if playcanvas is installed (it won't be during Phase 3)
if (fs.existsSync(src)) {
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(src, dest);
  console.log("✓ Copied camera-controls.mjs to public/vendor/");
} else {
  console.log(
    "⏭ playcanvas not installed yet — skipping camera-controls copy"
  );
}

