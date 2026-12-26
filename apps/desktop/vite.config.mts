import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig } from "vite";

// Keep bundled KaTeX fonts as local files under the renderer's self-only CSP.
export default defineConfig({
  plugins: [
    {
      name: "isolated-diagram",
      generateBundle() {
        const require = createRequire(import.meta.url);
        const code = [
          join(dirname(require.resolve("mermaid")), "mermaid.min.js"),
          join(process.cwd(), "apps/desktop/diagram-frame.js"),
        ]
          .map((file) =>
            readFileSync(file, "utf8")
              .replaceAll("\r\n", "\n")
              .replace(/<\/script/gi, "<\\/script"),
          )
          .join("\n;\n");
        const hash = createHash("sha256").update(code).digest("base64");
        const policy =
          "default-src 'none'; script-src 'sha256-" +
          hash +
          "'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
        this.emitFile({
          type: "asset",
          fileName: "diagram.html",
          source:
            '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
            policy +
            '"><body><script>' +
            code +
            "</script></body>",
        });
      },
    },
  ],
  build: { assetsInlineLimit: 0 },
});
