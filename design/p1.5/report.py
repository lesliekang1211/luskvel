"""Render the local reading copy of 评估报告.md using Mistune 3."""
import re
from pathlib import Path
import mistune

here = Path(__file__).parent
render = mistune.create_markdown(plugins=["table"])
method, source = (here / "评估报告.md").read_text(encoding="utf-8").split("\n", 1)
body = render(source).replace('style="text-align:right"', 'class="score"')
body = re.sub(r'<img src="(p1/[^"]+)"[^>]*>', r'<a href="\1">\g<0></a>', body)
assert body.count("<img ") == 5 and body.count("<table>") == 5

(here / "report.html").write_text(f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self';connect-src 'none';object-src 'none'">
<title>Luskvel · P1 桌面体验评估</title>
<link rel="stylesheet" href="review.css">
</head>
<body><main class="report">
<header><a href="index.html">←　返回三套原型对照</a><a href="评估报告.md">Markdown 原文</a></header>
<article>
{body}</article>
<footer>{method}　　<a href="index.html">查看交互原型 →</a></footer>
</main></body></html>
""", encoding="utf-8")
