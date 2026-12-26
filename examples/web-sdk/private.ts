import { PrivateIndex, type IndexFrame } from "../../packages/web-sdk";
type Samples = { frames: IndexFrame[]; docs: string[]; recovery: string };
export async function verifyPrivate(reload: boolean) {
  const { frames, docs, recovery } = (
    window.fixture as typeof window.fixture & { p7: Samples }
  ).p7;
  let at = 0,
    offline = false,
    trust = true,
    read = 0;
  function check(ok: unknown, why: string) {
    if (!ok) throw Error("P7 " + why);
  }
  const send = async (path: string, params: unknown) => {
    if (path === "trust") return "synthetic-trust";
    const { IDs, Trust, Seq } = params as {
      IDs: string[];
      Trust?: string;
      Seq?: number;
    };
    if (Trust && !trust) throw Error("revoked");
    if (offline && Seq) throw TypeError("offline");
    check(
      !JSON.stringify(params).includes("干涉") &&
        !IDs.some((id) => docs.includes(id)),
      "private request",
    );
    const src = frames[at];
    if (Seq) read += IDs.length;
    return {
      Seq: src.Seq,
      Items: Object.fromEntries(IDs.map((id) => [id, src.Items[id]])),
    };
  };
  const sdk = new PrivateIndex(send);
  const locked = () => {
    try {
      sdk.search("干涉");
      return false;
    } catch {
      return true;
    }
  };
  if (!reload) {
    await sdk.unlock({ password: "合成主密码" }, true);
    check(sdk.search("干涉")[0].Block === "b-A", "unlock");
    return;
  }
  check(await sdk.automatic(), "trusted reload");
  check(sdk.search("紫外").length === 1, "initial hit");
  read = 0;
  at = 1;
  await sdk.refresh();
  check(
    read === 1 &&
      sdk.search("条纹").length === 0 &&
      sdk.search("修正").length === 1,
    "delta",
  );
  at = 2;
  await sdk.refresh();
  check(sdk.search("紫外").length === 0, "local-only");
  at = 3;
  await sdk.refresh();
  check(sdk.search("温度").length === 0, "delete");
  sdk.lock();
  check(locked() && !(await sdk.automatic()), "explicit lock");
  await sdk.unlock({ recovery });
  at = 4;
  await sdk.refresh().catch(() => {});
  check(locked(), "key change");
  await sdk.unlock({ password: "合成新密码" });
  check(sdk.search("修正").length === 1, "rekey");
  at = 0;
  await sdk.unlock({ recovery }, true);
  at = 1;
  offline = true;
  await sdk.refresh().catch(() => {});
  check(locked(), "partial download");
  offline = false;
  await sdk.unlock({ recovery }, true);
  trust = false;
  await sdk.refresh().catch(() => {});
  check(locked(), "remote revocation");
  await sdk.forget();
}
