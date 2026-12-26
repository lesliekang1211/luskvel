import { type Packet, decode, open, aes, unpack } from "./packet";
export type Sealed = { Rev: number; Cipher: string };
export type IndexFrame = { Seq: number; Items: Record<string, Sealed> };
type Hit = { Doc: string; Block: string; Text: string };
type Remembered = { key: CryptoKey; trust: string; vault: string; seq: number };
type Credential = { password: string } | { recovery: string };
type Transport = (path: string, data: unknown) => Promise<unknown>;
const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: ArrayBuffer) =>
  new TextDecoder("utf-8", { fatal: true }).decode(b);
async function hash(b: BufferSource) {
  const digest = await crypto.subtle.digest("SHA-256", b);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
async function trusted(value?: Remembered | null) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("luskvel-vault-v1", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("devices");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise<Remembered | undefined>((resolve, reject) => {
      const tx = db.transaction("devices", "readwrite");
      const store = tx.objectStore("devices");
      const req =
        value === undefined
          ? store.get("current")
          : value === null
            ? store.delete("current")
            : store.put(value, "current");
      tx.oncomplete = () =>
        resolve(value === undefined ? req.result : undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export function sameOrigin(csrf: string): Transport {
  return async (path, data) => {
    const response = await fetch("/api/v1/" + path, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw Error("request failed " + response.status);
    return response.json();
  };
}
export class PrivateIndex {
  #session?: Remembered;
  #cache = new Map<string, { digest: string; hits: Hit[] }>();
  #generation = 0;
  #blocked = false;
  constructor(private readonly send: Transport) {}
  search(term: string) {
    if (!this.#session) throw Error("locked");
    const q = term.trim().toLowerCase();
    return q
      ? [...this.#cache.values()]
          .flatMap((x) =>
            x.hits.filter((h) => h.Text.toLowerCase().includes(q)),
          )
          .map((h) => ({ ...h }))
      : [];
  }
  lock() {
    this.#generation++;
    this.#session = undefined;
    this.#cache.clear();
    this.#blocked = true;
    try {
      sessionStorage.setItem("luskvel-locked", "1");
    } catch {}
  }
  async forget() {
    this.lock();
    const saved = await trusted();
    await trusted(null);
    if (saved?.trust)
      await this.send("trust", { Op: "forget", Trust: saved.trust });
  }
  async logout() {
    this.lock();
    await this.send("logout", {});
  }
  async automatic() {
    if (this.#blocked || sessionStorage.getItem("luskvel-locked")) return false;
    const gen = this.#generation;
    const saved = await trusted();
    if (
      gen !== this.#generation ||
      !saved ||
      saved.key.extractable ||
      !saved.trust
    )
      return false;
    await this.#update(saved, gen);
    return true;
  }
  async unlock(credential: Credential, remember = false) {
    this.lock();
    const gen = this.#generation;
    const id = await hash(bytes("vault/v1"));
    const response = (await this.send("read", { IDs: [id] })) as IndexFrame;
    const item = response.Items[id];
    if (!item) throw Error("no vault");
    const packet = JSON.parse(text(decode(item.Cipher).buffer)) as Packet;
    if (packet.Purpose !== "vault/v1" || decode(packet.Salt).length !== 16)
      throw Error("format");
    const wrapping = await unpack(packet, credential);
    const raw = new Uint8Array(
      await open(wrapping, packet.Data, "data", "vault/v1"),
    );
    let key: CryptoKey;
    try {
      if (raw.length !== 32) throw Error("format");
      key = await aes(raw);
    } finally {
      raw.fill(0);
    }
    if (gen !== this.#generation) throw Error("locked");
    const previous = remember ? await trusted() : undefined;
    if (gen !== this.#generation) throw Error("locked");
    const trust = remember
      ? ((await this.send("trust", {
          Op: "trust",
          Trust: previous?.trust,
        })) as string)
      : "";
    const saved = { key, trust, vault: item.Cipher, seq: response.Seq };
    await this.#update(saved, gen);
    if (gen !== this.#generation) throw Error("locked");
    try {
      if (remember) await trusted(saved);
      if (gen !== this.#generation) {
        if (remember) await trusted(null);
        throw Error("locked");
      }
      this.#blocked = false;
      try {
        sessionStorage.removeItem("luskvel-locked");
      } catch {
        this.#blocked = true;
      }
    } catch {
      this.lock();
      throw Error("protected storage unavailable");
    }
  }
  async refresh() {
    if (!this.#session) throw Error("locked");
    return this.#update(this.#session, ++this.#generation);
  }
  async #update(session: Remembered, gen: number) {
    const check = () => {
      if (gen !== this.#generation) throw Error("locked");
    };
    try {
      check();
      const [vault, manifest] = await Promise.all(
        ["vault/v1", "manifest/v1"].map((x) => hash(bytes(x))),
      );
      const read = async (IDs: string[], Seq = 0) => {
        check();
        const r = (await this.send("read", {
          IDs,
          Seq,
          Trust: session.trust,
        })) as IndexFrame;
        check();
        if (
          !Number.isSafeInteger(r.Seq) ||
          r.Seq < session.seq ||
          (Seq && r.Seq !== Seq)
        )
          throw Error("stale generation");
        return r;
      };
      const head = await read([vault, manifest]);
      if (head.Items[vault]?.Cipher !== session.vault)
        throw Error("key changed");
      async function decrypt(id: string, part: Sealed) {
        if (!part || !Number.isSafeInteger(part.Rev) || part.Rev <= 0)
          throw Error("missing fragment");
        return open(
          session.key,
          part.Cipher,
          "object/" + id + "/" + part.Rev,
          "vault/v1",
        );
      }
      const expected = JSON.parse(
        text(await decrypt(manifest, head.Items[manifest])),
      ) as Record<string, string>;
      const next = new Map<string, { digest: string; hits: Hit[] }>();
      const changed: string[] = [];
      for (const [id, digest] of Object.entries(expected)) {
        if (!/^[A-Za-z0-9_-]{43}$/.test(id) || typeof digest !== "string")
          throw Error("format");
        const old = this.#cache.get(id);
        if (old?.digest === digest) next.set(id, old);
        else changed.push(id);
      }
      for (let i = 0; i < changed.length; i += 8) {
        const ids = changed.slice(i, i + 8);
        const batch = await read(ids, head.Seq);
        for (const id of ids) {
          const b = await decrypt(id, batch.Items[id]);
          if ((await hash(b)) !== expected[id]) throw Error("incomplete index");
          const hits = JSON.parse(text(b)) as Hit[];
          if (
            !Array.isArray(hits) ||
            !hits.every(
              (h) =>
                typeof h.Doc === "string" &&
                typeof h.Block === "string" &&
                typeof h.Text === "string",
            )
          )
            throw Error("invalid index");
          next.set(id, { digest: expected[id], hits });
        }
      }
      check();
      this.#cache = next;
      this.#session = { ...session, seq: head.Seq };
    } catch (e) {
      if (gen === this.#generation) this.lock();
      throw e;
    }
  }
}
