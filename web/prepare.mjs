import { readFile, writeFile } from "node:fs/promises";
// Serve Vant's own font as a hashed, same-origin asset under the site's CSP.
const iconCss = await readFile(
  new URL("./node_modules/vant/es/icon/index.css", import.meta.url),
  "utf8",
);
const font = iconCss.match(/url\(data:font\/woff2;[^,]+,([\w+/=]+)\)/);
if (!font) throw new Error("Vant icon font missing");
await writeFile(
  new URL("./src/vant-icon.woff2", import.meta.url),
  Buffer.from(font[1], "base64"),
);

// Only a transient placeholder. The existing full-resolution WebP is unmodified.
const { default: sharp } = await import("sharp");
await sharp(new URL("./src/duel.webp", import.meta.url).pathname)
  .resize(48)
  .webp({ quality: 45 })
  .toFile(new URL("./src/duel-preview.webp", import.meta.url).pathname);

await sharp(new URL("./src/avalon.webp", import.meta.url).pathname)
  .resize(48)
  .webp({ quality: 45 })
  .toFile(new URL("./src/castle-preview.webp", import.meta.url).pathname);

// One small atlas for every seat. A request must never identify a player's role.
await sharp(new URL("./src/roles.webp", import.meta.url).pathname)
  .resize(320)
  .webp({ quality: 64 })
  .toFile(new URL("./src/faces-preview.webp", import.meta.url).pathname);
