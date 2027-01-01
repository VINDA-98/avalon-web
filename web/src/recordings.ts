import { reactive, watch } from "vue";
import {
  table,
  audioRoom,
  readRecording,
  RecordingBusy,
  RecordingDenied,
} from "./client";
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
  retrying: 0,
});
let revision = 0;
const clearedRoom = "avalon.audio.noCache";
function setCleared(clear: boolean) {
  cacheState.cleared = clear;
  try {
    if (clear && table.value)
      sessionStorage.setItem(clearedRoom, table.value.ID);
    else sessionStorage.removeItem(clearedRoom);
  } catch {}
}
watch(
  () => table.value?.ID,
  (room) => {
    let cleared = false;
    try {
      cleared = !!room && sessionStorage.getItem(clearedRoom) === room;
    } catch {}
    setCleared(cleared);
  },
  { flush: "sync", immediate: true },
);
type Metadata = { used: number; bytes: number };
const metaKey = (id: Part) => "info:" + id;
// The payload stays untouched on cache hits. Older slots migrate on first read.
async function cached(id: Part) {
  let used = 0;
  const row = await transaction<Entry | undefined>((store) => {
    const meta = store.get(metaKey(id));
    meta.onsuccess = () => {
      used = meta.result?.used || 0;
    };
    return store.get(id);
  });
  if (row && used) row.used = used;
  return row;
}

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
    const present: Metadata[] = [];
    await transaction((store) => {
      for (const id of parts) {
        const key = metaKey(id);
        const add = (info: Metadata) => {
          if (Date.now() - info.used >= lifetime) {
            store.delete(id);
            store.delete(key);
          } else present.push(info);
        };
        const meta = store.get(key);
        meta.onsuccess = () => {
          if (meta.result) {
            add(meta.result);
            return;
          }
          const row = store.get(id);
          row.onsuccess = () => {
            const e = row.result as Entry | undefined;
            if (e?.sealed instanceof ArrayBuffer) {
              const info = { used: e.used, bytes: e.sealed.byteLength };
              store.put(info, key);
              add(info);
            }
          };
        };
      }
      return store.count();
    });
    if (n !== revision) return;
    cacheState.count = present.length;
    cacheState.bytes = present.reduce((size, e) => size + e.bytes, 0);
  } catch {
    cacheState.available = false;
  }
}
export async function clearCache() {
  ++revision;
  await transaction((store) => store.clear());
  setCleared(true);
  Object.assign(cacheState, { count: 0, bytes: 0 });
}
async function retry<T>(signal: AbortSignal, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (error) {
    if (signal.aborted || document.hidden || error instanceof RecordingDenied)
      throw error;
    const delay = error instanceof RecordingBusy ? error.delay : 550;
    cacheState.retrying++;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, delay);
      signal.addEventListener("abort", done, { once: true });
    });
    cacheState.retrying--;
    signal.throwIfAborted();
    return fn();
  }
}
export class RecordingSession {
  private namespace = "";
  private failed = new Set<Part>();
  onDenied?: () => void;
  get incomplete() {
    return this.failed.size > 0;
  }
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
    this.namespace =
      cacheState.cleared && !this.force ? newID() : await namespace();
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
    await (this.license ??= this.authorize().catch((error) => {
      this.license = undefined;
      throw error;
    }));
    this.check();
    const info = this.keys.get(id)!;
    let buffer: AudioBuffer | undefined;
    let row: Entry | undefined;
    if (!this.force && !cacheState.cleared && cacheState.available) {
      try {
        row = await cached(id);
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
    if (
      row &&
      this.storedRevision === revision &&
      cacheState.available &&
      (!cacheState.cleared || this.force)
    ) {
      row.used = Date.now();
      try {
        const entry = row;
        await transaction((store) => {
          if (this.storedRevision !== revision) return store.count();
          if (!hit) store.put(entry, id);
          store.put(
            { used: entry.used, bytes: entry.sealed.byteLength },
            metaKey(id),
          );
          return store.count();
        });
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
    const task = this.load(id)
      .then((buffer) => {
        if (this.failed.delete(id)) {
          cacheState.failed = this.incomplete;
          if (!cacheState.cleared) void inspectCache();
        }
        return buffer;
      })
      .catch((e) => {
        this.jobs.delete(id);
        if (!this.signal.aborted) {
          measure("pack-error", performance.now(), { id });
          this.failed.add(id);
          cacheState.failed = true;
          if (e instanceof RecordingDenied) {
            this.close();
            this.onDenied?.();
          }
        }
        throw e;
      });
    this.jobs.set(id, task);
    return task;
  }
  allowStorage() {
    if (this.force && this.storedRevision === revision) setCleared(false);
  }
  async retryMissing() {
    for (const id of [...this.failed]) {
      if (this.signal.aborted) return;
      try {
        await this.get(id);
      } catch {
        return;
      }
    }
  }
  async background() {
    if (cacheState.cleared) return;
    for (const id of ["C", "D", "E", "A"] as const) {
      if (id !== "C") await new Promise((resolve) => setTimeout(resolve, 180));
      if (this.signal.aborted || cacheState.cleared) return;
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
