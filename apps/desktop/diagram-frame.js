// Built into a separate, opaque sandbox. Only raster bytes leave this frame.
mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  htmlLabels: false,
  flowchart: { htmlLabels: false, useMaxWidth: false },
  maxTextSize: 12000,
  maxEdges: 250,
  suppressErrorRendering: true,
  theme: "neutral",
  fontFamily: "Segoe UI, Microsoft YaHei UI, sans-serif",
});
window.addEventListener(
  "message",
  async (event) => {
    if (event.source !== parent || typeof event.data !== "string") return;
    try {
      const source = event.data;
      if (
        source.length > 12000 ||
        !/^(\s*)(graph|flowchart|sequenceDiagram|stateDiagram-v2|classDiagram|erDiagram|pie|gantt|mindmap|timeline)\b/.test(
          source,
        )
      )
        throw Error();
      if (
        /%%\s*\{|---\s*[\r\n].*config:|\b(click|href|callback|linkstyle|classDef|style|image|icon)\b|@import|(?:url|javascript|data|file|https?)\s*[:(]|\/\/|<\s*\/?\s*[a-z]|\\|&#/i.test(
          source,
        )
      )
        throw Error();
      const { svg } = await mermaid.render("graphOutput", source);
      const node = new DOMParser().parseFromString(
        svg,
        "image/svg+xml",
      ).documentElement;
      if (
        node.localName !== "svg" ||
        node.querySelector("script,foreignObject,image,a,iframe,animate,set")
      )
        throw Error();
      const box = node.viewBox.baseVal;
      if (!(box.width > 0 && box.height > 0)) throw Error();
      const scale = Math.min(2, 3200 / Math.max(box.width, box.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(box.width * scale);
      canvas.height = Math.ceil(box.height * scale);
      node.setAttribute("width", canvas.width);
      node.setAttribute("height", canvas.height);
      node.removeAttribute("style");
      const img = new Image();
      img.src =
        "data:image/svg+xml;charset=utf-8," +
        encodeURIComponent(new XMLSerializer().serializeToString(node));
      await img.decode();
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((blob) => parent.postMessage(blob, "*"), "image/png");
    } catch {
      parent.postMessage(null, "*");
    }
  },
  { once: true },
);
