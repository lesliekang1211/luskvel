import { open, type Row, type Packet } from "./packet";
export { type Packet, unlock } from "./packet";
export { PrivateIndex, sameOrigin, type IndexFrame } from "./private";
export async function searchIndex(packet: Packet, key: CryptoKey) {
  if (packet.Purpose !== "index/v1") throw Error("format");
  const rows: Row[] = JSON.parse(
    new TextDecoder().decode(await open(key, packet.Data, "data")),
  );
  if (
    !Array.isArray(rows) ||
    !rows.every(
      (r) =>
        Number.isSafeInteger(r.Doc) &&
        Number.isSafeInteger(r.Block) &&
        typeof r.Text === "string",
    )
  )
    throw Error("invalid index");
  return (term: string) => rows.filter((r) => r.Text.includes(term));
}
// P0 single browser profile. Persist only after explicit trust.
export async function device(
  action: "forget" | "load" | CryptoKey,
): Promise<CryptoKey | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("luskvel-p0", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction("keys", "readwrite");
      const store = tx.objectStore("keys");
      const req =
        action === "load"
          ? store.get("index")
          : action === "forget"
            ? store.delete("index")
            : store.put(action, "index");
      tx.oncomplete = () => resolve(action === "load" ? req.result : undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function loadPacket(read: () => Promise<Packet>) {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch (e) {
      if (!(e instanceof TypeError) || i >= 2) throw e;
      await new Promise((r) => setTimeout(r, 100 * 2 ** i));
    }
  }
}
