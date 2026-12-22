export type Packet = {
  Purpose: string;
  Salt: string;
  Password: string;
  Recovery: string;
  Data: string;
};
type Row = { Doc: number; Block: number; Text: string };
const subtle = crypto.subtle;
const utf8 = (s: string) => new TextEncoder().encode(s);
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const aes = (raw: Uint8Array<ArrayBuffer>) =>
  subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
async function open(key: CryptoKey, data: string, label: string) {
  const bytes = decode(data);
  return subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.subarray(0, 12),
      additionalData: utf8("index/v1/" + label),
    },
    key,
    bytes.subarray(12),
  );
}
export async function unlock(
  packet: Packet,
  credential: { password: string } | { recovery: string },
) {
  if (packet.Purpose !== "index/v1") throw Error("format");
  if ("recovery" in credential) {
    return aes(
      new Uint8Array(
        await open(
          await aes(decode(credential.recovery)),
          packet.Recovery,
          "recovery",
        ),
      ),
    );
  }
  const base = await subtle.importKey(
    "raw",
    utf8(credential.password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: decode(packet.Salt),
      hash: "SHA-256",
      iterations: 600000,
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  return aes(new Uint8Array(await open(key, packet.Password, "password")));
}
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
