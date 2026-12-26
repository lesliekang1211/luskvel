export type Packet = {
  Purpose: string;
  Salt: string;
  Password: string;
  Recovery: string;
  Data: string;
};
export type Row = { Doc: number; Block: number; Text: string };
const subtle = crypto.subtle;
const utf8 = (s: string) => new TextEncoder().encode(s);
export const decode = (s: string) =>
  Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
export const aes = (raw: Uint8Array<ArrayBuffer>) =>
  subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
export async function open(
  key: CryptoKey,
  data: string,
  label: string,
  purpose = "index/v1",
) {
  const bytes = decode(data);
  return subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.subarray(0, 12),
      additionalData: utf8(purpose + "/" + label),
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
  return unpack(packet, credential);
}
export async function unpack(
  packet: Packet,
  credential: { password: string } | { recovery: string },
) {
  if ("recovery" in credential) {
    return aes(
      new Uint8Array(
        await open(
          await aes(decode(credential.recovery)),
          packet.Recovery,
          "recovery",
          packet.Purpose,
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
  return aes(
    new Uint8Array(
      await open(key, packet.Password, "password", packet.Purpose),
    ),
  );
}
