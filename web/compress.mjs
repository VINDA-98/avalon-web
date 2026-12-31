// Emit lossless alternatives only for public, fingerprinted text bundles.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { brotliCompressSync, gzipSync } from "node:zlib";
const assets = new URL("./dist/assets/", import.meta.url);
for (const file of await readdir(assets)) {
  if (!/\.(css|js)$/.test(file)) continue;
  const original = await readFile(new URL(file, assets));
  if (original.length < 1024) continue;
  for (const [ext, data] of [
    ["gz", gzipSync(original, { level: 9 })],
    ["br", brotliCompressSync(original)],
  ]) {
    if (data.length < original.length)
      await writeFile(new URL(file + "." + ext, assets), data);
  }
}
