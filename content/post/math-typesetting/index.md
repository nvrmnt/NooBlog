---
title: "数学公式排版示例"
description: "博客启用了 KaTeX 渲染，支持行内与独立成行的公式，写技术笔记时可以直接使用 LaTeX 语法。"
date: 2026-12-10T19:00:00+08:00
slug: "math-typesetting"
math: true
categories:
  - 教程
tags:
  - 数学
  - Markdown
---

写技术笔记时难免遇到公式。本站使用 KaTeX 渲染：`$$ ... $$` 表示独立成行的公式，`\( ... \)` 表示行内公式。在写作台里勾选「数学公式」即可为文章开启渲染（正文里出现公式时也会自动勾选）。

## 行内公式

质能方程 \(E = mc^2\) 可以直接写在句子里；欧拉恒等式 \(e^{i\pi} + 1 = 0\) 常被称为最美的公式。

## 独立公式

高斯积分：

$$
\int_{-\infty}^{+\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

麦克斯韦方程组：

$$
\begin{aligned}
\nabla \cdot \mathbf{E} &= \frac{\rho}{\varepsilon_0} \\
\nabla \cdot \mathbf{B} &= 0 \\
\nabla \times \mathbf{E} &= -\frac{\partial \mathbf{B}}{\partial t} \\
\nabla \times \mathbf{B} &= \mu_0 \mathbf{J} + \mu_0 \varepsilon_0 \frac{\partial \mathbf{E}}{\partial t}
\end{aligned}
$$

## 矩阵与求和

$$
A = \begin{pmatrix} a & b \\ c & d \end{pmatrix}, \qquad \det(A) = ad - bc
$$

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}, \qquad \int_0^1 x^n \, dx = \frac{1}{n+1}
$$

## 一点提示

- 公式源码尽量单独成段，前后各空一行；
- 行内公式不要跨行；
- 较长的公式在手机上可以左右滑动查看；
- 写作台右侧的实时预览同样会渲染公式，所见即所得。
