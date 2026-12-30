// Private build step. Run from the repository root with the original recording.
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
const inputs = ["media/zhufeng.mp3", "media/zhufeng-votes.wav"];
const sum = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const checks = readFileSync("media/zhufeng.sha256", "utf8")
  .trim()
  .split(/\r?\n/);
for (const path of inputs)
  if (!checks.includes(sum(path) + "  " + path))
    throw Error("录音版本不匹配 " + path);
const layout = JSON.parse(readFileSync("web/src/pack-layout.json", "utf8"));
process.umask(0o077);
const dir = mkdtempSync(join(tmpdir(), "wind-"));
try {
  const hashes = {};
  for (const [id, ranges] of Object.entries(layout)) {
    const parts = ranges.map(
      ([a, b, source = 0], i) =>
        `[${source}:a]atrim=start=` +
        a +
        ":end=" +
        b +
        ",asetpts=PTS-STARTPTS[t" +
        i +
        "]",
    );
    const streams = ranges.map((_, i) => "[t" + i + "]").join("");
    const filter =
      parts.join(";") +
      ";" +
      streams +
      "concat=n=" +
      ranges.length +
      ":v=0:a=1[out]";
    const file = join(dir, id + ".mp3");
    const ret = spawnSync(
      process.env.FFMPEG || "ffmpeg",
      [
        "-v",
        "error",
        ...inputs.flatMap((path) => ["-i", path]),
        "-filter_complex",
        filter,
        "-map",
        "[out]",
        "-map_metadata",
        "-1",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "libmp3lame",
        "-q:a",
        "3",
        file,
      ],
      { stdio: "inherit" },
    );
    if (ret.error || ret.status) throw ret.error || Error("分包失败 " + id);
    hashes[id] = sum(file);
  }
  for (const id in layout)
    renameSync(join(dir, id + ".mp3"), "media/zhufeng." + id + ".mp3");
  writeFileSync("media/zhufeng.sums", JSON.stringify(hashes));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
