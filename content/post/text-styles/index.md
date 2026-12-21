---
title: "在文章里调文字：颜色、字体、字号与高亮"
description: "写作台的「文字样式」面板可以给选中的文字单独设置颜色、背景高亮、字体和字号，这篇就是效果示例。"
date: 2026-12-15T21:30:00+08:00
slug: "text-styles"
categories:
  - 教程
tags:
  - 排版
  - 写作台
  - 样式
image: "images/cover.jpg"
---

Markdown 本身只能表达结构，不能表达「这句话要标红」。写作台的做法是：在 Markdown 里插入一小段内联样式，既保留纯文本的可维护性，又能精确控制文字的样子。

## 文字颜色

选中文字后点工具栏的「样式」按钮，挑一个颜色即可。下面这些是常用色：

<span style="color:#e5484d">珊瑚红：用于强调警示、重点结论。</span>

<span style="color:#e8890c">琥珀橙：用于提醒、需要注意的地方。</span>

<span style="color:#2f9e44">森林绿：用于正面案例、通过、推荐。</span>

<span style="color:#2f6bf2">主题蓝：与站点主色一致，适合链接式强调。</span>

<span style="color:#7048e8">葡萄紫：适合引用、灵感类内容。</span>

<span style="color:#64748b">岩石灰：弱化次要信息，比如备注和补充说明。</span>

也可以直接输入十六进制色值，调出任意你想要的颜色。

## 背景高亮

和文字颜色一样，高亮也支持预设色板和自定义颜色：

<span style="background-color:#ffe58f">荧光黄：最经典的记号笔效果。</span>

<span style="background-color:#c3fae8">薄荷绿：清爽，适合标注关键词。</span>

<span style="background-color:#d0ebff">天空蓝：和链接的颜色呼应。</span>

<span style="background-color:#ffd6e7">樱花粉：温柔一点的强调。</span>

## 字体切换

同一段话，可以用不同的字体来呈现不同的气质：

<span style="font-family:'PingFang SC','Microsoft YaHei','Noto Sans SC',sans-serif">黑体：干净利落，适合正文和小标题。</span>

<span style="font-family:'Songti SC','SimSun','Noto Serif SC',serif">宋体：有书卷气，适合引用和长段落。</span>

<span style="font-family:'Kaiti SC','KaiTi','STKaiti',serif">楷体：手写的温度，适合诗句和题记。</span>

<span style="font-family:'FangSong','STFangsong',serif">仿宋：公文与旧书的味道，适合郑重其事的句子。</span>

<span style="font-family:'Tsukushi Round','PingFang SC','Microsoft YaHei',sans-serif">圆体：圆润可爱，适合轻松的碎碎念（首次使用会按需加载字体文件）。</span>

<span style="font-family:'JetBrains Mono',Consolas,'Courier New',monospace">等宽字体：代码、命令与数字对齐。</span>

## 字号大小

字号支持 12px 到 48px，常用的几档：

<span style="font-size:14px">14px：注释、图注这类小字。</span>

<span style="font-size:18px">18px：和正文差不多，用来做轻微强调。</span>

<span style="font-size:24px">24px：小标题级别的重点句。</span>

<span style="font-size:32px;font-weight:700;color:#2f6bf2">32px：一句话总结。</span>

## 下划线与组合样式

<u>下划线</u>可以用来表示专有名词或需要特别留意的词。

样式可以自由组合，例如 <span style="color:#2f6bf2;font-weight:700">加粗的蓝色重点</span>，或者 <span style="background-color:#ffe58f;color:#b45309;font-weight:700">高亮加粗的琥珀色提醒</span>。

---

## 这些效果是怎么来的？

上面每一段特殊样式的文字，本质上都是这样的 HTML：

```html
<span style="color:#2f6bf2;font-size:20px">文字内容</span>
```

在写作台里不需要手写它们：**选中文字 → 点击「样式」→ 选择颜色 / 字体 / 字号**，编辑器会自动帮你包好；再点一次「清除样式」就能还原。右侧的实时预览和线上文章的效果是一致的。

![线条与光影](images/architecture.jpg)
