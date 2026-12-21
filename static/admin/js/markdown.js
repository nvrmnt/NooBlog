/**
 * 写作台 Markdown 渲染器（实时预览）
 * markdown-it（GFM + 内联 HTML）+ highlight.js + KaTeX + DOMPurify
 */

/* global markdownit, markdownitTaskLists, DOMPurify, hljs, katex */

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

const PURIFY_CONFIG = {
    ADD_ATTR: ["target", "dir"],
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "button", "textarea", "select", "meta", "link"],
    FORBID_ATTR: [
        "onerror",
        "onclick",
        "onload",
        "onmouseover",
        "onfocus",
        "oninput",
        "onchange",
        "onsubmit",
        "srcdoc",
        "formaction",
    ],
    ALLOW_DATA_ATTR: false,
    // 允许预览中使用 blob:（本地上传后尚未提交的图片）与 data: 地址
    ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|blob|data):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
};

function highlightCode(str, lang) {
    try {
        if (typeof hljs !== "undefined") {
            const language = String(lang || "").toLowerCase();
            if (language && hljs.getLanguage(language)) {
                return `<pre class="hljs"><code class="language-${escapeHtml(language)}">${
                    hljs.highlight(str, { language, ignoreIllegals: true }).value
                }</code></pre>`;
            }
            if (!language && str.length > 0 && str.length < 3000) {
                const auto = hljs.highlightAuto(str);
                return `<pre class="hljs"><code>${auto.value}</code></pre>`;
            }
        }
    } catch (e) {
        /* 回退为纯文本 */
    }
    return `<pre class="hljs"><code>${escapeHtml(str)}</code></pre>`;
}

/** 把文本按代码块 / 行内代码拆开，避免把代码里的 $ 当成公式 */
function splitCodeSegments(text) {
    const segments = [];
    const re = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
        if (m.index > last) segments.push({ type: "text", value: text.slice(last, m.index) });
        segments.push({ type: "code", value: m[0] });
        last = m.index + m[0].length;
    }
    if (last < text.length) segments.push({ type: "text", value: text.slice(last) });
    return segments;
}

function extractMath(text, maths) {
    return splitCodeSegments(text)
        .map((seg) => {
            if (seg.type === "code") return seg.value;
            let value = seg.value;
            value = value.replace(/\$\$([\s\S]+?)\$\$/g, (m, expr) => addMath(maths, expr, true));
            value = value.replace(/\\\[([\s\S]+?)\\\]/g, (m, expr) => addMath(maths, expr, true));
            value = value.replace(/\\\(([\s\S]+?)\\\)/g, (m, expr) => addMath(maths, expr, false));
            return value;
        })
        .join("");
}

function addMath(maths, expr, display) {
    const index = maths.length;
    maths.push({ expr: expr.trim(), display });
    return `NOOBMATH${index}X`;
}

export function createRenderer() {
    const md = window.markdownit({
        html: true,
        linkify: true,
        breaks: true,
        typographer: false,
        highlight: highlightCode,
    });

    if (typeof markdownitTaskLists !== "undefined") {
        md.use(markdownitTaskLists, { enabled: true, label: false, labelAfter: false });
    }

    const defaultImage = md.renderer.rules.image;
    md.renderer.rules.image = function (tokens, idx, options, env, self) {
        const token = tokens[idx];
        const src = token.attrGet("src") || "";
        if (env && typeof env.resolveImage === "function") {
            token.attrSet("src", env.resolveImage(src));
        }
        token.attrSet("loading", "lazy");
        token.attrSet("decoding", "async");
        return defaultImage(tokens, idx, options, env, self);
    };

    const defaultLinkOpen =
        md.renderer.rules.link_open ||
        function (tokens, idx, options, env, self) {
            return self.renderToken(tokens, idx, options);
        };
    md.renderer.rules.link_open = function (tokens, idx, options, env, self) {
        const token = tokens[idx];
        const href = token.attrGet("href") || "";
        if (/^https?:\/\//i.test(href)) {
            token.attrSet("target", "_blank");
            token.attrSet("rel", "noopener noreferrer");
        } else if (href.startsWith("/") && env && env.basePath && !href.startsWith(env.basePath)) {
            token.attrSet("href", env.basePath + href.replace(/^\/+/, ""));
        }
        return defaultLinkOpen(tokens, idx, options, env, self);
    };

    function render(markdownText, env) {
        const maths = [];
        const textWithTokens = extractMath(String(markdownText || ""), maths);
        let html = md.render(textWithTokens, env || {});

        if (typeof DOMPurify !== "undefined") {
            html = DOMPurify.sanitize(html, PURIFY_CONFIG);
        }

        html = html.replace(/NOOBMATH(\d+)X/g, (m, idx) => {
            const item = maths[parseInt(idx, 10)];
            if (!item) return "";
            try {
                if (typeof katex !== "undefined") {
                    return katex.renderToString(item.expr, {
                        displayMode: item.display,
                        throwOnError: false,
                        strict: "ignore",
                        trust: false,
                    });
                }
            } catch (e) {
                /* ignore */
            }
            return `<code>${escapeHtml(item.expr)}</code>`;
        });

        return html;
    }

    return { render };
}

/** 从正文里提取引用的本地图片路径（相对当前文章目录） */
export function extractLocalImages(text) {
    const refs = new Set();
    const add = (raw) => {
        if (!raw) return;
        let src = String(raw).trim().replace(/^<|>$/g, "");
        if (!src || /^(https?:|data:|blob:|\/\/|#)/i.test(src)) return;
        src = src.split("#")[0].split("?")[0];
        try {
            src = decodeURIComponent(src);
        } catch (e) {
            /* ignore */
        }
        src = src.replace(/^\.\//, "");
        if (src.startsWith("/")) return; // 站点绝对路径，不属于当前文章目录
        if (src) refs.add(src);
    };

    const mdImg = /!\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
    let m;
    while ((m = mdImg.exec(text))) add(m[1]);

    const htmlImg = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    while ((m = htmlImg.exec(text))) add(m[1]);

    return Array.from(refs);
}
