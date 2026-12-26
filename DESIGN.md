---
name: Luskvel
description: 个人科研笔记的 Windows 桌面工作区
colors:
  blue-500: "#007acc"
  blue-700: "#005a9e"
  blue-300: "#75beff"
  gray-50: "#f3f3f3"
  gray-600: "#606060"
  gray-400: "#b4b4b4"
  gray-900: "#252526"
  gray-950: "#1e1e1e"
  white: "#ffffff"
typography:
  body:
    fontFamily: '"Segoe UI Variable Text", "Microsoft YaHei UI", sans-serif'
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.8
  display:
    fontFamily: '"Segoe UI Variable Text", "Microsoft YaHei UI", sans-serif'
    fontSize: 27px
    fontWeight: 700
rounded:
  sm: 4px
  md: 6px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
components:
  status:
    backgroundColor: "{colors.gray-50}"
    textColor: "{colors.gray-600}"
  status-dark:
    backgroundColor: "{colors.gray-900}"
    textColor: "{colors.gray-400}"
  action:
    height: 28px
    rounded: "{rounded.sm}"
---
## Overview

Luskvel 用于个人研究中的阅读、推导、运行和归档。沿用[原型 C](design/p1.5/c.html) 的紧凑工作区和[原型 B](design/p1.5/b.html) 的工具轨与文档树。优先保持正文连续、输出就近、保存状态和当前位置可见。

## Colors

[应用变量](apps/desktop/tokens.css) 按原始值、语义、组件三层组织。配色参考 VS Code 的明暗工作区。浅色用白色编辑面和浅灰侧栏，深色用深灰编辑面和略亮的侧栏。顶栏与底栏共用面板色，浅色工具轨用浅灰，深色工具轨用深灰。蓝色只突出选择、焦点和操作。保存失败时仅突出状态文字与图标。正常正文用 `--fg`，次要文本用 `--muted`，交互用 `--accent`。成功、辅助图形和错误分别使用 `--success`、`--detail`、`--danger`，同时提供文字。普通文字对比目标 4.5∶1，焦点与关键图形 3∶1。跟随系统为首次默认，只在本机保存外观选择。

## Typography

标题 27 px，正文 16 px，行高 1.8。导航和控件 13 px，元数据 12 px。Windows 优先 Segoe UI Variable Text 和微软雅黑 UI，代码使用 Cascadia Mono 与 Consolas。KaTeX 保留数学排版字形。长标题提供完整文本提示和可水平编辑的输入区。

## Layout

顶部为单层应用标题栏，品牌、快速打开、主题和窗口按钮在同一行。空白区可拖动，控件排除在拖动区域外。专注模式保留标题栏。中区标签与工具栏固定。左侧 48 px 工具轨、224 px 文档树与大纲。搜索、整理、层级、历史和备份在工具轨右侧原位切页，切换时保留文档编辑器。右侧 258 px 展示当前文档的层级关系与属性。窄窗优先把辅助面板改为浮层，专注模式隐藏辅助区。状态栏固定，正文独立滚动。高 DPI 以 CSS 像素和可缩放 SVG 布局，数学与长代码只允许局部溢出。

## Elevation & Depth

工作区靠背景与 1 px 分隔线区分。阴影只用于浮层、原生弹出菜单和模态框。常驻工具无需卡片边框。

## Shapes

控件圆角 4 px，代码和弹窗圆角 6 px。图标统一 24 单位坐标，1.65 线宽，圆头圆角，常用显示尺寸 16 px。无需依赖图标字体。

## Components

使用 [Icon、Action、Logo 和 useTheme](apps/desktop/ui.tsx)。图标按钮带可访问名称和悬停说明。默认操作区 28 px，密集行至少 24 px。悬停用浅底，选中同时使用字重或指示线和语义属性，键盘聚焦有 2 px 轮廓，禁用使用原生 disabled。块操作从块柄打开，焦点与悬停均能发现。正文保留同步编辑，运行仍须逐次授权，改动代码后说明旧结果来源。

## Do's and Don'ts

- 先读标题和正文，再按需查看关系和整理操作。状态变化避免推动正文。
- 图谱边必须来自真实数据。P1.5 只取父子关系，未接入的反链和历史不可模拟。
- 离线可用，禁止远程字体、外部图标请求与自动运行代码。避免仅靠颜色或鼠标悬停传达操作。
- 服从减少动态效果与强制颜色偏好。按 820×600、默认窗口和宽屏复查，两种主题都要覆盖。
