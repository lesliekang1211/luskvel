import { useEffect, useMemo, useState } from "react";
import "./diagrams.css";

function Diagram({ text }: { text: string }) {
  const [url, show] = useState(""),
    [error, warn] = useState("");
  useEffect(() => {
    let object = "";
    const frame = document.createElement("iframe");
    frame.title = "Mermaid 隔离渲染";
    frame.className = "diagram-frame";
    frame.tabIndex = -1;
    frame.setAttribute("sandbox", "allow-scripts");
    function stop() {
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      frame.remove();
    }
    function receive(e: MessageEvent) {
      if (e.source !== frame.contentWindow || e.origin !== "null") return;
      stop();
      if (
        !(e.data instanceof Blob) ||
        e.data.type !== "image/png" ||
        e.data.size > 16 * 1024 * 1024
      ) {
        warn(
          "请检查图表语法和类型。外部资源、回调与配置指令已禁用，源码已保留。",
        );
        return;
      }
      object = URL.createObjectURL(e.data);
      show(object);
    }
    const timeout = setTimeout(() => {
      stop();
      warn("图表预览超时，源码已保留。");
    }, 10000);
    const delay = setTimeout(() => {
      window.addEventListener("message", receive);
      frame.onload = () => frame.contentWindow?.postMessage(text, "*");
      frame.src = "./diagram.html";
      document.body.append(frame);
    }, 350);
    return () => {
      clearTimeout(delay);
      stop();
      if (object) URL.revokeObjectURL(object);
    };
  }, [text]);
  return (
    <div className="mermaid-output">
      <div className="ds-line">
        <strong>Mermaid</strong>
        {url && (
          <a className="end" href={url} download="Mermaid.png">
            保存静态图
          </a>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : url ? (
        <img alt="Mermaid 静态预览" src={url} />
      ) : (
        <small>正在本机生成预览…</small>
      )}
    </div>
  );
}
type Node = {
  type: string;
  attrs?: { language?: string };
  text?: string;
  content?: Node[];
};
export function Diagrams({ source }: { source: string }) {
  const diagrams = useMemo(() => {
    const result: string[] = [];
    function visit(n: Node) {
      if (n.type === "codeBlock" && n.attrs?.language === "mermaid")
        result.push(n.content?.map((x) => x.text).join("") ?? "");
      else n.content?.forEach(visit);
    }
    visit(JSON.parse(source));
    return result;
  }, [source]);
  return (
    <>
      {diagrams.map((text, i) =>
        text.trim() ? (
          <Diagram key={i + ":" + text} text={text} />
        ) : (
          <div className="mermaid-output" key={i}>
            Mermaid · 在上方输入图表源码，例如 flowchart LR; A[光源] --&gt;
            B[探测器]
          </div>
        ),
      )}
    </>
  );
}
