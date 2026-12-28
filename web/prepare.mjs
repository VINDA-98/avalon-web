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
