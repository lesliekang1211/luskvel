export type Kind = "paragraph" | "heading" | "formula" | "python";
export type Block = { id: string; kind: Kind; text: string; rich?: string };
export type Entry = { id: string; parent: string; title: string; rev: number };
export type Note = Entry & { blocks: Block[] };
export type Edge = {
  slot: string;
  src: string;
  target: string;
  kind: "ref" | "embed";
  sourceDoc: string;
  targetDoc: string;
  state: "live" | "gone" | "trash";
};
type Move = { id: string; rev: number; target: string };
declare global {
  interface Window {
    notes: {
      dataset: import("./dataset").DatasetAPI;
      library: (
        op: string,
        item?: Partial<import("./library").Item>,
      ) => Promise<{ Active: string; Items: import("./library").Item[] }>;
      media: (key: string) => Promise<Uint8Array>;
      pasteImage: (args: {
        id: string;
        rev: number;
        block: string;
        bytes: Uint8Array;
      }) => Promise<boolean>;
    } & import("./timeline").JournalAPI & {
        initialTheme?: string;
        backup: (
          args: import("./backup").Request,
        ) => Promise<import("./backup").Report>;
        onDrain(fn: () => Promise<boolean>, resume: () => void): () => void;
        search: (
          q: import("./search").Query,
        ) => Promise<import("./search").Results>;
        cancelSearch: () => Promise<boolean>;
        tree(): Promise<{ workspace: string; active: string; docs: Entry[] }>;
        create(parent: string, title: string): Promise<string>;
        open(id: string): Promise<Note>;
        read(id: string): Promise<Note>;
        edges(id: string): Promise<Edge[]>;
        link(
          args: Move & { block: string; kind: Edge["kind"] },
        ): Promise<boolean>;
        unlink(
          args: { id: string; rev: number; block: string },
          detach: boolean,
        ): Promise<boolean>;
        copy(
          args: Move & { targetRev: number; selected: string[] },
        ): Promise<{ id: string; ids: Record<string, string> }>;
        save(n: Note): Promise<Note>;
        moveDoc(m: Move & { position: number }): Promise<boolean>;
        moveBlock(
          m: Move & { block: string; targetRev: number },
        ): Promise<boolean>;
        run(
          id: string,
          code: string,
          block: string,
          slot: string,
        ): Promise<string>;
        control(
          id: string,
          op: string,
          slot?: string,
        ): Promise<string | boolean>;
        runs: (
          id: string,
          slot: string,
          op?: string,
          key?: string,
          position?: number,
        ) => Promise<import("./python").RunList>;
        result: (
          id: string,
          slot: string,
          key: string,
        ) => Promise<import("./python").Payload>;
        exportResult: (
          id: string,
          slot: string,
          key: string,
        ) => Promise<boolean>;
        onRun: (
          fn: (event: {
            id: string;
            slot: string;
            run: string;
            text?: string;
            done?: boolean;
          }) => void,
        ) => () => void;
        environment(
          id: string,
          op?: string,
          index?: number,
          global?: boolean,
        ): Promise<{
          path: string;
          custom: boolean;
          options: string[];
          available: boolean;
          missing?: boolean;
          message?: string;
        }>;
        session(
          id: string,
        ): Promise<{ active: boolean; running: boolean; token: string }>;
        interrupt(id: string): Promise<boolean>;
        restart(id: string): Promise<boolean>;
        subscribe(
          fn: (event: { ids: string[]; seq: number }) => void,
        ): () => void;
      };
  }
}
const api = window.notes;
export class Model {
  past: string[] = [];
  future: string[] = [];
  private navigating = false;
  navigate(back: boolean) {
    const src = back ? this.past : this.future;
    const dst = back ? this.future : this.past;
    return this.structure(async () => {
      while (src.length && !this.docs.some((d) => d.id === src.at(-1)))
        src.pop();
      if (!src.length) return;
      this.navigating = true;
      const id = this.doc.id;
      try {
        await this.load(src.at(-1)!);
        src.pop();
        dst.push(id);
      } finally {
        this.navigating = false;
      }
    });
  }
  generation = 0;
  chosen = new Set<string>();
  workspace = "";
  reorder(from: string, to: string) {
    return this.structure(async () => {
      const blocks = this.doc.blocks;
      const items = blocks.filter(
        (b) =>
          b.id === from || (this.chosen.has(from) && this.chosen.has(b.id)),
      );
      if (items.some((b) => b.id === to)) return;
      const left = blocks.filter((b) => !items.includes(b));
      left.splice(
        left.findIndex((b) => b.id === to),
        0,
        ...items,
      );
      this.doc.blocks = left;
      this.dirty();
      await this.flush();
    });
  }
  doc!: Note;
  docs: Entry[] = [];
  render = () => {};
  pendingFocus?: () => void;
  status = "已打开";
  locked = false;
  private edits = 0;
  private saved = 0;
  private writing?: Promise<boolean>;
  static async start() {
    const m = new Model();
    const tree = await api.tree();
    m.workspace = tree.workspace;
    m.docs = tree.docs;
    m.doc = await api.open(tree.active);
    return m;
  }
  async refresh() {
    try {
      this.docs = (await api.tree()).docs;
      this.render();
    } catch {
      this.report("文档树读取失败");
    }
  }
  report(s: string) {
    this.status = s;
    this.render();
  }
  private idle?: number;
  private deadline?: number;
  private retry?: number;
  private attempts = 0;
  private composing = false;
  draining = false;
  private clearTimers() {
    window.clearTimeout(this.idle);
    window.clearTimeout(this.deadline);
    window.clearTimeout(this.retry);
    this.deadline = undefined;
  }
  private schedule() {
    if (this.composing || this.edits === this.saved) return;
    window.clearTimeout(this.idle);
    this.idle = window.setTimeout(() => void this.flush(), 500);
    this.deadline ??= window.setTimeout(() => void this.flush(), 2000);
  }
  composition(active: boolean) {
    this.composing = active;
    if (active) this.clearTimers();
    else this.schedule();
  }
  finishFormula?: () => boolean;
  async convertFormula(
    b: Block,
    replacement: Omit<Block, "id">,
    extra: Omit<Block, "id">[] = [],
  ) {
    await this.structure(async () => {
      const i = this.doc.blocks.indexOf(b);
      if (i < 0) return;
      this.doc.blocks.splice(
        i,
        1,
        { ...replacement, id: b.id },
        ...extra.map((t) => ({ ...t, id: "" })),
      );
      this.generation++;
      this.dirty();
      await this.flush();
    });
  }
  async drain() {
    if (this.finishFormula?.() === false) return false;
    if (this.composing || this.locked) {
      this.report(this.composing ? "请先完成输入法选词" : "请等待当前操作完成");
      return false;
    }
    this.draining = true;
    this.render();
    const ok = await this.flush();
    if (!ok) this.resume();
    return ok;
  }
  resume() {
    this.draining = false;
    this.render();
  }
  private dirty() {
    window.clearTimeout(this.retry);
    this.attempts = 0;
    this.edits++;
    this.schedule();
    this.report("未保存");
  }
  edit(b: Block, text: string) {
    const current = this.doc.blocks.find((item) => item.id === b.id);
    if (!current) return;
    current.text = text;
    this.dirty();
  }
  rename(title: string) {
    this.doc.title = title;
    this.dirty();
  }
  private failed(e: unknown) {
    const code = String(e);
    this.report(
      code.includes("-32001")
        ? "版本冲突，请保留当前内容"
        : code.includes("-32602")
          ? "请检查标题、层级和内容长度"
          : "保存失败，内容已保留，请重试",
    );
    return false;
  }
  async flush(): Promise<boolean> {
    if (this.composing) return false;
    this.clearTimers();
    while (this.edits !== this.saved) {
      if (this.composing) return false;
      if (!this.writing) {
        const version = this.edits;
        this.writing = api
          .save(this.doc)
          .then((d) => {
            this.doc.rev = d.rev;
            d.blocks.forEach((b, i) => {
              this.doc.blocks[i].id = b.id;
            });
            this.saved = version;
            this.attempts = 0;
            if (version === this.edits) this.report("已保存 · " + d.rev);
            return true;
          })
          .catch((e) => {
            if (
              String(e).includes("-32005") &&
              this.attempts < 3 &&
              !this.composing
            ) {
              this.retry = window.setTimeout(
                () => void this.flush(),
                1000 * 2 ** this.attempts++,
              );
            }
            return this.failed(e);
          })
          .finally(() => {
            this.writing = undefined;
          });
      }
      if (!(await this.writing)) return false;
    }
    return true;
  }
  async structure(action: () => Promise<void>) {
    if (
      this.locked ||
      this.draining ||
      this.composing ||
      this.finishFormula?.() === false
    )
      return;
    this.locked = true;
    this.render();
    try {
      if (await this.flush()) await action();
    } catch (e) {
      this.failed(e);
    } finally {
      this.locked = false;
      this.render();
    }
  }
  async load(id: string) {
    const next = await api.open(id);
    if (!this.navigating && id !== this.doc.id) {
      this.past.push(this.doc.id);
      this.past = this.past.slice(-100);
      this.future = [];
    }
    this.doc = next;
    this.chosen.clear();
    this.generation++;
    this.report("已打开");
  }
  open(id: string) {
    return this.structure(() => this.load(id));
  }
  create(parent: string) {
    return this.structure(async () => {
      const id = await api.create(parent, "未命名文档");
      await this.load(id);
      const created = this.doc;
      this.pendingFocus = () => {
        if (
          this.doc === created &&
          !this.composing &&
          !document.activeElement?.matches(
            "textarea,input,[contenteditable=true]",
          )
        )
          document.querySelector<HTMLInputElement>(".title")?.select();
      };
    });
  }
  moveDoc(target: string, position: number) {
    return this.structure(async () => {
      const { id, rev } = this.doc;
      await api.moveDoc({ id, rev, target, position });
      await this.load(id);
    });
  }
  moveBlock(b: Block, target: string) {
    return this.structure(async () => {
      const { id, rev } = this.doc;
      const to = this.docs.find((x) => x.id === target);
      if (!to) return;
      await api.moveBlock({ id, rev, target, targetRev: to.rev, block: b.id });
      await this.load(id);
    });
  }
  shift(i: number, delta: number) {
    return this.structure(async () => {
      const a = this.doc.blocks;
      [a[i], a[i + delta]] = [a[i + delta], a[i]];
      this.dirty();
      await this.flush();
    });
  }
  add(kind: Kind, after?: string, text = "") {
    const origin = document.activeElement;
    const fromMirror = !!origin?.closest(".mirror");
    return this.structure(async () => {
      const blocks = this.doc.blocks;
      const i = after
        ? blocks.findIndex((b) => b.id === after) + 1
        : blocks.length;
      const b = { kind, id: "", text };
      blocks.splice(i, 0, b);
      this.dirty();
      if (await this.flush())
        this.pendingFocus = () => {
          if (
            this.doc.blocks !== blocks ||
            this.composing ||
            (document.activeElement !== origin &&
              document.activeElement?.matches(
                "textarea,input,[contenteditable=true]",
              ))
          )
            return;
          if (kind === "formula") {
            const target =
              fromMirror && document.querySelector(".layout.dual")
                ? document.querySelector('[data-copy="' + b.id + '"]')
                : document.getElementById("b-" + b.id);
            target
              ?.querySelector<HTMLElement>('[aria-label="编辑公式"]')
              ?.click();
            return;
          }
          document
            .querySelector<HTMLElement>(
              (fromMirror && document.querySelector(".layout.dual")
                ? '[data-copy="'
                : '[data-block="') +
                b.id +
                '"] ' +
                (fromMirror && document.querySelector(".layout.dual")
                  ? ".ProseMirror"
                  : ":is(.ProseMirror,textarea)"),
            )
            ?.focus();
        };
    });
  }
}
