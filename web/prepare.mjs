import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
// Reuse only the approved watercolor atlas, without prototype HTML or scripts.
const source = await readFile(
  new URL("../output/prototype/index.html", import.meta.url),
  "utf8",
);
const art = source.match(/data:image\/png;base64,([a-zA-Z0-9+/=]+)/);
if (!art) throw new Error("Missing artwork in prototype");
const image = await sharp(Buffer.from(art[1], "base64"))
  .webp({ quality: 83, effort: 5 })
  .toBuffer();
await writeFile(new URL("./src/table.webp", import.meta.url), image);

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
