import { verifyPrivate } from "./private";
import {
  PrivateIndex,
  sameOrigin,
  unlock,
  device,
  searchIndex,
  loadPacket,
  type Packet,
} from "../../packages/web-sdk";
declare global {
  interface Window {
    fixture: { packet: Packet; testRecovery: string; plainBytes: number };
  }
}
function check(ok: unknown) {
  if (!ok) throw Error("verification failed");
}
async function verifyHTTPS() {
  const start = performance.now();
  const login = await fetch("/api/v1/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(window.fixture),
  });
  check(login.ok && !document.cookie);
  const { csrf } = await login.json();
  const session = await fetch("/api/v1/session");
  check(session.ok && (await session.json()).csrf === csrf);
  const sdk = new PrivateIndex(sameOrigin(csrf));
  await sdk.unlock({ password: "合成主密码" }, true);
  const hits = sdk.search("光谱-999-99");
  check(
    hits.length === 1 && hits[0].Doc === "999" && hits[0].Block === "999-99",
  );
  check(sdk.search("光谱-").length === 100000);
  const first = Math.round(performance.now() - start);
  const next = new PrivateIndex(sameOrigin(csrf));
  check(await next.automatic());
  check(next.search("光谱-0-0").length === 1);
  await next.forget();
  check(
    await sdk.refresh().then(
      () => false,
      (e) => e.message === "request failed 401",
    ),
  );
  check(!(await sdk.automatic()));
  await sdk.logout();
  check((await fetch("/api/v1/session")).status === 401);
  return (
    "PASS HTTPS login, 1000 docs, 100000 blocks, trust, forget and logout, initial ms " +
    first
  );
}
async function verify() {
  if (location.protocol === "https:") return verifyHTTPS();
  await verifyPrivate(location.hash === "#reload");
  const { packet, testRecovery, plainBytes } = window.fixture;
  const term = "唯一短语损失函数";
  const json = JSON.stringify(packet);
  check(
    !json.includes(term) &&
      !json.includes(testRecovery) &&
      !json.includes("合成主密码"),
  );
  const heap = () =>
    (performance as Performance & { memory: { usedJSHeapSize: number } }).memory
      .usedJSHeapSize;
  const start = performance.now(),
    before = heap();
  if (location.hash === "#reload") {
    const key = await device("load");
    if (!key || key.extractable) throw Error("device");
    const search = await searchIndex(packet, key);
    check(search(term)[0].Block === 23457);
    await device("forget");
    check(!(await device("load")));
    return "PASS trusted reload and forget, P7 incremental refresh, scoped removal, lock, rekey, offline and revoke";
  }
  let attempts = 0;
  await loadPacket(async () => {
    if (++attempts < 3) throw new TypeError("offline");
    return packet;
  });
  check(attempts === 3);
  const key = await unlock(packet, { password: "合成主密码" });
  const search = await searchIndex(packet, key);
  const hits = search(term);
  check(hits.length === 1 && hits[0].Doc === 235 && hits[0].Block === 23457);
  const stats = {
    plainBytes,
    packetBytes: json.length,
    heapDelta: heap() - before,
    elapsedIncludingRetry: performance.now() - start,
  };
  const recovered = await unlock(packet, { recovery: testRecovery });
  check((await searchIndex(packet, recovered))(term).length === 1);
  check(
    await unlock(packet, { password: "错误" }).then(
      () => false,
      () => true,
    ),
  );
  attempts = 0;
  check(
    await loadPacket(async () => {
      attempts++;
      throw new TypeError("offline");
    }).then(
      () => false,
      () => attempts === 3,
    ),
  );
  check(
    await searchIndex({ ...packet, Data: packet.Data.slice(0, -8) }, key).then(
      () => false,
      () => true,
    ),
  );
  await device(key);
  return "PASS unlock recovery local search retry " + JSON.stringify(stats);
}
verify()
  .then((v) => (document.querySelector("pre")!.textContent = v))
  .catch(
    (e) => (document.querySelector("pre")!.textContent = "FAIL " + e.message),
  );
