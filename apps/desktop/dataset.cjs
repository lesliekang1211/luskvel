const { z } = require("zod");
module.exports = function register(handle) {
  const ID = z.uuid(),
    Name = z.string().trim().min(1).max(120),
    Rev = z.int().nonnegative(),
    key = z.union([ID, z.literal("")]);
  const info = z.object({ ID, Owner: z.uuidv7(), Name, Rev });
  const data = info.extend({
    High: Rev,
    Fields: z
      .array(
        z.object({
          ID,
          Name,
          Kind: z.enum([
            "number",
            "text",
            "bool",
            "time",
            "date",
            "select",
            "multi",
            "tags",
            "status",
            "url",
            "file",
            "image",
            "link",
            "formula",
          ]),
          Config: z.string().max(512),
        }),
      )
      .max(64),
    Rows: z
      .array(
        z.object({
          ID,
          Title: Name,
          Detail: z.string().max(40000),
          Seq: Rev,
          Created: Rev,
          Updated: Rev,
          Values: z.record(ID, z.string().max(8000)),
        }),
      )
      .max(5000),
    Views: z
      .array(
        z.object({
          ID,
          Name,
          Kind: z.enum(["table", "board"]),
          Filter: key,
          Sort: key,
          Group: key,
          Query: z.string().max(300),
          Hidden: z.array(ID).max(64),
          Desc: z.boolean(),
        }),
      )
      .max(50),
  });
  handle(
    "dataset",
    z.discriminatedUnion("op", [
      z.object({ op: z.literal("list") }),
      z.object({ op: z.literal("get"), dataset: info.pick({ ID: true }) }),
      z.object({ op: z.literal("restore"), dataset: info, version: Rev }),
      z.object({ op: z.literal("save"), dataset: data }),
    ]),
    z.object({
      Data: data.nullable(),
      List: z.array(info),
      History: z.array(Rev),
    }),
  );
};
