export type Kind = "paragraph" | "heading" | "formula" | "python";
export type Block = { id: string; kind: Kind; text: string };
export type Entry = { id: string; parent: string; title: string; rev: number };
type Note = Entry & { blocks: Block[] };
type Move = { id: string; rev: number; target: string };
declare global {
  interface Window {
    notes: {
      tree(): Promise<{ active: string; docs: Entry[] }>;
      create(parent: string, title: string): Promise<string>;
      open(id: string): Promise<Note>;
      save(n: Note): Promise<Note>;
      moveDoc(m: Move & { position: number }): Promise<boolean>;
      moveBlock(
        m: Move & { block: string; targetRev: number },
      ): Promise<boolean>;
      run(id: string, code: string): Promise<string>;
      subscribe(
        fn: (event: { ids: string[]; seq: number }) => void,
      ): () => void;
    };
  }
}
const api = window.notes;
export class Model {
  doc!: Note;
  docs: Entry[] = [];
  render = () => {};
  status = "已打开";
  locked = false;
  private edits = 0;
  private saved = 0;
  private writing?: Promise<boolean>;
  static async start() {
    const m = new Model();
    const tree = await api.tree();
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
  private dirty() {
    this.edits++;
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
    while (this.edits !== this.saved) {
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
            if (version === this.edits) this.report("已保存 · " + d.rev);
            return true;
          })
          .catch((e) => this.failed(e))
          .finally(() => {
            this.writing = undefined;
          });
      }
      if (!(await this.writing)) return false;
    }
    return true;
  }
  private async structure(action: () => Promise<void>) {
    if (this.locked) return;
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
  private async load(id: string) {
    this.doc = await api.open(id);
    this.report("已打开");
  }
  open(id: string) {
    return this.structure(() => this.load(id));
  }
  create(parent: string) {
    return this.structure(async () => {
      const id = await api.create(parent, "未命名文档");
      await this.load(id);
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>(".title")?.select(),
      );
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
  add(kind: Kind, after?: string) {
    return this.structure(async () => {
      const blocks = this.doc.blocks;
      const i = after
        ? blocks.findIndex((b) => b.id === after) + 1
        : blocks.length;
      const b = { kind, id: "", text: "" };
      blocks.splice(i, 0, b);
      this.dirty();
      if (await this.flush())
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLElement>(
              '[data-block="' + b.id + '"] :is(.ProseMirror,textarea)',
            )
            ?.focus(),
        );
    });
  }
}
