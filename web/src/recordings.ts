import { reactive } from "vue";
import { audioRoom, readRecording, RecordingDenied } from "./client";
import { recording, parts, type Part } from "./cues";
import { measure } from "./artwork";

type Entry = { digest: string; sealed: ArrayBuffer; used: number };
type Info = { Digest: string; Size: number; Key: string };
type License = { digest: string; size: number; key: CryptoKey };
const lifetime = 90 * 86400000;
const dbName = "avalon-voice-v1";
export const cacheState = reactive({
  bytes: 0,
  count: 0,
  available: true,
  cleared: false,
  failed: false,
  refreshing: false,
});
let revision = 0;

// A storage policy, quota error or blocked upgrade must not prevent playback.
async function transaction<T>(
  run: (os: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(dbName, 1);
    let expired = false;
    let active: IDBTransaction | undefined;
    const timeout = setTimeout(() => {
      expired = true;
      try {
        active?.abort();
      } catch {}
      reject(Error("storage timeout"));
    }, 1200);
    opening.onupgradeneeded = () => opening.result.createObjectStore("media");
    opening.onerror = () => {
      clearTimeout(timeout);
      reject(opening.error);
    };
    opening.onsuccess = () => {
      const db = opening.result;
      if (expired) {
        db.close();
        return;
      }
      try {
        const tx = (active = db.transaction("media", "readwrite"));
        const req = run(tx.objectStore("media"));
        tx.oncomplete = () => {
          clearTimeout(timeout);
          resolve(req.result);
        };
        tx.onabort = () => {
          clearTimeout(timeout);
          reject(tx.error);
        };
      } catch (e) {
        clearTimeout(timeout);
        reject(e);
      } finally {
        db.close();
      }
    };
  });
}
function newID() {
  return btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}
async function namespace() {
  const fresh = newID();
  try {
    const req = await transaction<string>((store) => {
      const get = store.get("namespace");
      get.onsuccess = () => {
        if (!get.result) store.put(fresh, "namespace");
      };
      return get;
    });
    return req || fresh;
  } catch {
    cacheState.available = false;
    return fresh;
  }
}
export async function inspectCache() {
  const n = revision;
  try {
    const rows = await transaction<Entry[]>((store) => {
      const req = store.getAll();
      // Only the five fixed slots hold ciphertext. Purge expired entries even if muted.
      for (const id of parts) {
        const row = store.get(id);
        row.onsuccess = () => {
          if (row.result && Date.now() - row.result.used >= lifetime)
            store.delete(id);
        };
      }
      return req;
    });
    if (n !== revision) return;
    const present = rows.filter(
      (e) => e?.sealed instanceof ArrayBuffer && Date.now() - e.used < lifetime,
    );
    cacheState.count = present.length;
    cacheState.bytes = present.reduce(
      (size, e) => size + e.sealed.byteLength,
      0,
    );
  } catch {
    cacheState.available = false;
  }
}
export async function clearCache() {
  ++revision;
  await transaction((store) => store.clear());
  Object.assign(cacheState, { count: 0, bytes: 0, cleared: true });
}
async function retry<T>(signal: AbortSignal, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (error) {
    if (signal.aborted || document.hidden || error instanceof RecordingDenied)
      throw error;
    await new Promise((r) => setTimeout(r, 550));
    signal.throwIfAborted();
    return fn();
  }
}
export class RecordingSession {
  private namespace = "";
  private jobs = new Map<Part, Promise<AudioBuffer>>();
  private keys = new Map<Part, License>();
  private storedRevision = revision;
  private room = audioRoom.value;
  private license?: Promise<void>;
  private cancelled = new AbortController();
  private get signal() {
    return this.cancelled.signal;
  }
  constructor(
    private ac: AudioContext,
    private progress: (id: Part, n: number) => void,
    private force = false,
  ) {
    Object.assign(cacheState, {
      cleared: false,
      failed: false,
      available: true,
    });
  }
  close() {
    this.cancelled.abort();
    this.jobs.clear();
    this.keys.clear();
  }
  private check() {
    this.signal.throwIfAborted();
    if (!this.room || this.room !== audioRoom.value || document.hidden)
      throw new RecordingDenied();
  }
  private async authorize() {
    this.namespace = await namespace();
    this.check();
    const now = performance.now();
    const grant: Record<Part, Info> = await retry(this.signal, () =>
      readRecording(recording, this.namespace, this.signal),
    );
    await Promise.all(
      parts.map(async (id) => {
        const { Key, Digest, Size } = grant[id];
        const bytes = Uint8Array.from(atob(Key), (c) => c.charCodeAt(0));
        const key = await crypto.subtle.importKey(
          "raw",
          bytes,
          "AES-GCM",
          false,
          ["decrypt"],
        );
        bytes.fill(0);
        this.check();
        this.keys.set(id, { key, digest: Digest, size: Size });
      }),
    );
    measure("authorization", now, { parts: parts.length });
  }
  private async decode(id: Part, entry: Entry, info: License) {
    this.check();
    const start = performance.now();
    if (entry.sealed.byteLength !== info.size + 28) throw Error("incomplete");
    const data = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: new Uint8Array(entry.sealed, 0, 12),
        additionalData: new TextEncoder().encode(id + ":" + info.digest),
      },
      info.key,
      new Uint8Array(entry.sealed, 12),
    );
    const sha = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
    if (sha !== info.digest) throw Error("integrity");
    this.check();
    measure("decrypt", start, { id });
    const begin = performance.now();
    const buffer = await this.ac.decodeAudioData(data);
    this.check();
    measure("decode", begin, { id });
    return buffer;
  }
  private async load(id: Part) {
    await (this.license ??= this.authorize());
    this.check();
    const info = this.keys.get(id)!;
    let buffer: AudioBuffer | undefined;
    let row: Entry | undefined;
    if (!this.force && cacheState.available) {
      try {
        row = await transaction<Entry | undefined>((store) => store.get(id));
      } catch {
        cacheState.available = false;
      }
    }
    const start = performance.now();
    if (row && row.digest === info.digest && Date.now() - row.used < lifetime) {
      try {
        buffer = await this.decode(id, row, info);
      } catch {
        this.check();
        measure("invalid", start, { id });
      }
    }
    const hit = !!buffer;
    if (!buffer) {
      buffer = await retry(this.signal, async () => {
        this.check();
        const sealed: ArrayBuffer = await readRecording(
          recording + ":" + id,
          this.namespace,
          this.signal,
          (n) => this.progress(id, n),
        );
        row = { digest: info.digest, sealed, used: Date.now() };
        return this.decode(id, row, info);
      });
    }
    this.check();
    measure("pack", start, { id, source: hit ? "cache" : "network" });
    this.progress(id, 100);
    // Replace a single slot only after successful authentication and decoding.
    if (row && this.storedRevision === revision && cacheState.available) {
      row.used = Date.now();
      try {
        await transaction((store) => store.put(row, id));
      } catch {
        cacheState.available = false;
      }
    }
    this.check();
    return buffer;
  }
  get(id: Part) {
    if (this.signal.aborted) return Promise.reject(new RecordingDenied());
    const present = this.jobs.get(id);
    if (present) return present;
    const task = this.load(id).catch((e) => {
      this.jobs.delete(id);
      if (!this.signal.aborted) {
        measure("pack-error", performance.now(), { id });
        if (e instanceof RecordingDenied) {
          this.close();
          cacheState.failed = true;
        }
      }
      throw e;
    });
    this.jobs.set(id, task);
    return task;
  }
  async background() {
    for (const id of ["C", "D", "E"] as const) {
      if (this.signal.aborted) return;
      try {
        await this.get(id);
      } catch {
        if (!this.signal.aborted) cacheState.failed = true;
      }
    }
    if (!this.signal.aborted && this.storedRevision === revision)
      await inspectCache();
  }
}
