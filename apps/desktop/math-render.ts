import {
  convertLatexToMarkup,
  MathfieldElement,
  validateLatex,
} from "mathlive";
import "mathlive/static.css";
import DOMPurify from "dompurify";

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

function problemAt(raw: string) {
  // MathLive can complete missing closing braces during parsing. Diagnose
  // the user's source independently without normalizing comments or escapes.
  const braces: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "\\") {
      i++;
      continue;
    }
    if (raw[i] === "%") {
      while (i < raw.length && !/[\r\n]/.test(raw[i])) i++;
      continue;
    }
    if (raw[i] === "{") braces.push(i);
    if (raw[i] === "}" && braces.pop() === undefined) return i;
  }
  if (braces.length) return braces.at(-1)!;
  const err = validateLatex(raw)[0];
  if (!err) return -1;
  return err.arg
    ? Math.max(0, raw.indexOf(err.arg))
    : Math.max(0, raw.length - (err.before?.length ?? 0) - 1);
}
export function issue(raw: string) {
  let pos;
  try {
    pos = problemAt(raw);
  } catch {
    return "公式过长或结构过深，无法排版。可保留原始源码。";
  }
  if (pos < 0) return "";
  const before = raw.slice(0, pos).split(/\r\n|\n|\r/);
  return (
    "第 " +
    before.length +
    " 行，第 " +
    (Array.from(before.at(-1)!).length + 1) +
    " 列附近无法排版。请检查命令或括号，可保留原始源码。"
  );
}
export function renderMath(raw: string, display: boolean) {
  if (issue(raw)) throw Error("invalid formula");
  const markup = convertLatexToMarkup(raw, {
    defaultMode: display ? "math" : "inline-math",
  });
  const fragment = DOMPurify.sanitize(markup, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "span",
      "svg",
      "path",
      "line",
      "rect",
      "g",
      "polygon",
      "polyline",
    ],
    ALLOWED_ATTR: [
      "class",
      "style",
      "height",
      "width",
      "viewBox",
      "preserveAspectRatio",
      "d",
      "fill",
      "stroke",
      "stroke-width",
      "points",
      "x",
      "y",
      "x1",
      "x2",
      "y1",
      "y2",
      "transform",
    ],
    ALLOW_DATA_ATTR: false,
  });
  if (!fragment) throw Error("empty markup");
  return fragment;
}
