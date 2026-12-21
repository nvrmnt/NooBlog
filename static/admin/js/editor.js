/**
 * 文章编辑器：Markdown 编辑 + 实时预览 + 图文上传 + 文字样式 + 元信息 + 自动保存
 */

import { CONFIG } from "./config.js";
import {
    $,
    $$,
    escapeHtml,
    toast as uiToast,
    confirmDialog,
    promptDialog,
    debounce,
    relativeTime,
} from "./ui.js";
import {
    createModel,
    serializeModel,
    toDate,
    toShanghaiISO,
    toDatetimeLocal,
    fromDatetimeLocal,
    autoSlug,
    isValidSlug,
} from "./frontmatter.js";
import { createRenderer, extractLocalImages } from "./markdown.js";
import { processImage, buildImagePath } from "./image.js";

/* 写作台“文字样式”使用的字体栈（与博客前台一致） */
export const FONT_STACKS = {
    hei: "'PingFang SC','Microsoft YaHei','Noto Sans SC',sans-serif",
    song: "'Songti SC','SimSun','Noto Serif SC',serif",
    kai: "'Kaiti SC','KaiTi','STKaiti',serif",
    fang: "'FangSong','STFangsong',serif",
    round: "'Tsukushi Round','PingFang SC','Microsoft YaHei',sans-serif",
    mono: "'JetBrains Mono',Consolas,'Courier New',monospace",
};

const COLOR_PRESETS = [
    { value: "#e5484d", name: "珊瑚红" },
    { value: "#e8890c", name: "琥珀橙" },
    { value: "#2f9e44", name: "森林绿" },
    { value: "#0c8599", name: "湖水青" },
    { value: "#2f6bf2", name: "主题蓝" },
    { value: "#7048e8", name: "葡萄紫" },
    { value: "#d6336c", name: "玫瑰粉" },
    { value: "#64748b", name: "岩石灰" },
    { value: "#111827", name: "墨黑" },
];
const BG_PRESETS = [
    { value: "#ffe58f", name: "荧光黄" },
    { value: "#c3fae8", name: "薄荷绿" },
    { value: "#d0ebff", name: "天空蓝" },
    { value: "#ffd6e7", name: "樱花粉" },
    { value: "#e5dbff", name: "薰衣草" },
    { value: "#ffe8cc", name: "蜜桃橙" },
];
const SIZE_PRESETS = [12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

function styleMapToCss(map) {
    return Object.keys(map)
        .map((k) => `${k}:${map[k]}`)
        .join(";");
}

function parseStyleString(str) {
    const map = {};
    String(str || "")
        .split(";")
        .forEach((part) => {
            const idx = part.indexOf(":");
            if (idx === -1) return;
            const key = part.slice(0, idx).trim().toLowerCase();
            const val = part.slice(idx + 1).trim();
            if (key && val) map[key] = val;
        });
    return map;
}

/** 把选区内的行内 Markdown 转成 HTML（样式会被包在 HTML 块里，内部不能再解析 Markdown） */
function inlineMdToHtml(input) {
    const stash = [];
    const put = (html) => {
        stash.push(html);
        return `\uE000${stash.length - 1}\uE001`;
    };
    let text = String(input);
    text = text.replace(/<\/?[a-zA-Z][^<>]*>/g, (m) => put(m));
    text = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    text = text.replace(/`([^`]+)`/g, (m, code) => put(`<code>${code}</code>`));
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => put(`<img src="${src}" alt="${alt}">`));
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => put(`<a href="${href}">${label}</a>`));
    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    return text.replace(/\uE000(\d+)\uE001/g, (m, i) => stash[parseInt(i, 10)] || "");
}

export class Editor {
    constructor(ctx) {
        this.ctx = ctx;
        this.renderer = createRenderer();
        this.state = {
            kind: "post",
            isNew: true,
            dir: "",
            slugLocked: false,
            isPublished: false,
            model: null,
            assets: new Map(),
            existingFiles: [],
            tags: [],
            categories: [],
            dirty: false,
            saving: false,
            savedSignature: "",
            pollAbort: false,
            pollTimer: null,
            bound: false,
        };
        this.el = {};
        this.cacheDom();
        this.bindEvents();
    }

    cacheDom() {
        const ids = [
            "view-editor",
            "editor-back",
            "editor-status",
            "editor-status-text",
            "editor-view-live",
            "editor-meta-toggle",
            "editor-save-draft",
            "editor-publish",
            "editor-meta",
            "meta-close-mobile",
            "meta-slug",
            "meta-slug-wrap",
            "meta-slug-prefix",
            "meta-slug-hint",
            "meta-date",
            "meta-desc",
            "meta-tags-input",
            "meta-tags",
            "meta-cats-input",
            "meta-cats",
            "meta-pinned",
            "meta-math",
            "meta-cover-preview",
            "meta-cover-upload",
            "meta-cover-remove",
            "post-title",
            "editor-toolbar",
            "post-body",
            "editor-stats",
            "preview",
            "preview-pane",
            "editor-mobile-tabs",
            "style-popover",
            "sp-colors",
            "sp-bgs",
            "sp-color-custom",
            "sp-bg-custom",
            "sp-fonts",
            "sp-sizes",
            "sp-size-custom",
            "sp-size-label",
            "sp-clear",
            "sp-close",
            "image-file-input",
            "cover-file-input",
            "editor-pane-write",
        ];
        const el = {};
        ids.forEach((id) => {
            el[id] = document.getElementById(id);
        });
        this.el = el;
    }

    /* ---------------- 打开 / 关闭 ---------------- */

    open(entry) {
        const s = this.state;
        s.kind = entry.kind || "post";
        s.isNew = !!entry.isNew;
        s.dir = entry.dir || "";
        s.slugLocked = !s.isNew;
        s.isPublished = s.kind === "post" && !s.isNew && !entry.model.draft;
        s.model = entry.model;
        s.assets = new Map();
        s.existingFiles = (entry.existingFiles || []).slice();
        s.tags = (entry.model.tags || []).slice();
        s.categories = (entry.model.categories || []).slice();
        s.dirty = false;
        s.saving = false;
        s.pollAbort = true;
        window.clearTimeout(s.pollTimer);

        const kind = s.kind;
        const model = entry.model;

        // 顶部按钮与可见性
        $$(".meta-post-only", this.el["view-editor"]).forEach((node) => {
            node.hidden = kind !== "post";
        });
        this.el["editor-save-draft"].hidden = kind !== "post";
        this.el["editor-meta"].hidden = true;
        this.el["editor-meta-toggle"].classList.remove("is-active");

        // 基础字段
        this.el["post-title"].value = model.title || "";
        this.el["post-body"].value = model.body || "";
        this.el["meta-desc"].value = model.description || "";
        this.el["meta-date"].value = toDatetimeLocal(model.date || new Date());
        this.el["meta-pinned"].checked = !!model.pinned;
        this.el["meta-math"].checked = !!model.math;
        this.el["meta-tags-input"].value = "";
        this.el["meta-cats-input"].value = "";
        this._mathTouched = !!model.math;

        // slug
        if (kind === "post") {
            const slug = model.slug || entry.dir || "";
            this.el["meta-slug"].value = slug;
            this.el["meta-slug"].readOnly = s.slugLocked;
            this.el["meta-slug-wrap"].classList.toggle("is-locked", s.slugLocked);
            this.el["meta-slug-prefix"].textContent = CONFIG.siteUrl + "p/";
            this.el["meta-slug-hint"].textContent = s.slugLocked
                ? "文章发布后链接别名不可修改，避免旧链接失效"
                : "仅支持小写字母、数字与连字符，留空将自动生成";
        }

        this.renderChips();
        this.renderCover();
        this.updateButtonLabels();
        this.renderPreview();
        this.updateStats();
        this.el["view-editor"].dataset.pane = s.isNew ? "write" : "write";
        this.setStatus(s.isNew ? "新文章，尚未保存" : "已保存", s.isNew ? "idle" : "saved");
        this.el["editor-view-live"].hidden = !(kind === "post" && !s.isNew && !model.draft);
        if (!this.el["editor-view-live"].hidden) {
            this.el["editor-view-live"].href = CONFIG.siteUrl + "p/" + (model.slug || entry.dir) + "/";
        }

        s.savedSignature = this.signature();
        s.pollAbort = false;

        // 恢复未保存的自动保存内容（延后一点，避免与视图切换动画冲突）
        window.setTimeout(() => this.checkAutosave(entry), 120);

        // 初始焦点
        window.setTimeout(() => {
            if (!model.title) this.el["post-title"].focus();
            else this.el["post-body"].focus();
            this.autoGrowTitle();
        }, 80);
    }

    checkAutosave(entry) {
        const key = this.autosaveKey();
        let saved = null;
        try {
            saved = JSON.parse(localStorage.getItem(key) || "null");
        } catch (e) {
            saved = null;
        }
        if (!saved || !saved.ts) return;
        const diskTs = entry.savedAt || 0;
        const sameAsDisk =
            saved.title === this.el["post-title"].value &&
            saved.body === this.el["post-body"].value &&
            saved.description === this.el["meta-desc"].value;
        if (sameAsDisk || saved.ts <= diskTs + 1500) {
            try {
                localStorage.removeItem(key);
            } catch (e) {
                /* ignore */
            }
            return;
        }
        const when = relativeTime(saved.ts);
        confirmDialog({
            title: "发现未保存的草稿",
            message: `检测到 ${when}自动保存的内容（「${saved.title || "无标题"}」），是否恢复？`,
            okText: "恢复草稿",
            cancelText: "丢弃",
        }).then((ok) => {
            if (ok) {
                this.applyAutosave(saved);
                toast("已恢复上次自动保存的内容");
            } else {
                try {
                    localStorage.removeItem(key);
                } catch (e) {
                    /* ignore */
                }
            }
        });
    }

    applyAutosave(saved) {
        this.el["post-title"].value = saved.title || "";
        this.el["post-body"].value = saved.body || "";
        this.el["meta-desc"].value = saved.description || "";
        if (saved.dateLocal) this.el["meta-date"].value = saved.dateLocal;
        if (this.state.kind === "post" && !this.state.slugLocked && saved.slug) {
            this.el["meta-slug"].value = saved.slug;
            this.state.dir = saved.slug;
        }
        this.el["meta-pinned"].checked = !!saved.pinned;
        this.el["meta-math"].checked = !!saved.math;
        this.state.tags = (saved.tags || []).slice();
        this.state.categories = (saved.categories || []).slice();
        if (saved.image) {
            this.state.model.image = saved.image;
        }
        this.renderChips();
        this.renderCover();
        this.onFieldChange();
    }

    close() {
        this.state.pollAbort = true;
        window.clearTimeout(this.state.pollTimer);
    }

    autosaveKey() {
        const s = this.state;
        return CONFIG.storage.autosavePrefix + s.kind + ":" + (s.isNew ? "new:" + s.dir : s.dir);
    }

    bundleDir() {
        const s = this.state;
        return (s.kind === "post" ? CONFIG.postsDir : CONFIG.pagesDir) + "/" + s.dir;
    }

    rawUrl(path) {
        const parts = String(path).split("/").map(encodeURIComponent).join("/");
        return `https://raw.githubusercontent.com/${CONFIG.owner}/${CONFIG.repo}/${CONFIG.branch}/${parts}`;
    }

    resolveAssetUrl(rel) {
        if (!rel) return "";
        const clean = String(rel).replace(/^\.\//, "");
        if (/^(https?:|data:|blob:)/i.test(clean)) return clean;
        if (clean.startsWith("/")) return CONFIG.basePath + clean.replace(/^\/+/, "");
        if (this.state.assets.has(clean)) return this.state.assets.get(clean).objectUrl;
        return this.rawUrl(this.bundleDir() + "/" + clean);
    }

    /* ---------------- 事件绑定 ---------------- */

    bindEvents() {
        if (this.state.bound) return;
        this.state.bound = true;
        const el = this.el;

        el["editor-back"].addEventListener("click", () => this.requestExit());
        el["editor-meta-toggle"].addEventListener("click", () => this.toggleMeta());
        el["meta-close-mobile"].addEventListener("click", () => this.toggleMeta(false));
        el["editor-publish"].addEventListener("click", () => this.save(this.state.kind === "page" ? true : true));
        el["editor-save-draft"].addEventListener("click", () => this.save(false));

        el["post-title"].addEventListener("input", () => {
            this.autoGrowTitle();
            this.onFieldChange();
        });
        el["post-body"].addEventListener("input", () => this.onFieldChange());

        // 元信息字段
        ["meta-desc", "meta-date", "meta-pinned"].forEach((id) => {
            el[id].addEventListener("input", () => this.onFieldChange());
            el[id].addEventListener("change", () => this.onFieldChange());
        });
        el["meta-math"].addEventListener("change", () => {
            this._mathTouched = true;
            this.onFieldChange();
        });
        el["meta-slug"].addEventListener("input", () => {
            const value = el["meta-slug"].value.trim().toLowerCase();
            if (!this.state.slugLocked) this.state.dir = value;
            el["meta-slug"].classList.toggle("is-invalid", !!value && !isValidSlug(value));
            this.onFieldChange();
        });

        // 标签 / 分类输入
        this.bindChipInput(el["meta-tags-input"], "tags");
        this.bindChipInput(el["meta-cats-input"], "categories");
        el["meta-tags"].addEventListener("click", (e) => this.handleChipRemove(e, "tags"));
        el["meta-cats"].addEventListener("click", (e) => this.handleChipRemove(e, "categories"));

        // 封面
        el["meta-cover-upload"].addEventListener("click", () => el["cover-file-input"].click());
        el["meta-cover-remove"].addEventListener("click", () => {
            this.state.model.image = "";
            this.renderCover();
            this.onFieldChange();
        });
        el["cover-file-input"].addEventListener("change", (e) => {
            const file = e.target.files && e.target.files[0];
            e.target.value = "";
            if (file) this.handleCoverFile(file);
        });

        // 图片选择 / 粘贴 / 拖拽
        el["image-file-input"].addEventListener("change", (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            if (files.length) this.handleImageFiles(files);
        });
        el["post-body"].addEventListener("paste", (e) => this.handlePaste(e));
        this.bindDrop(el["editor-pane-write"]);
        this.bindDrop(el["preview-pane"]);

        // 工具栏：mousedown 阻止默认，保持 textarea 的选区与焦点
        el["editor-toolbar"].addEventListener("mousedown", (e) => {
            if (e.target.closest("button")) e.preventDefault();
        });
        el["editor-toolbar"].addEventListener("click", (e) => {
            const btn = e.target.closest("[data-cmd]");
            if (!btn) return;
            this.runCommand(btn.getAttribute("data-cmd"));
        });

        // 样式面板
        this.buildStylePopover();
        el["style-popover"].addEventListener("mousedown", (e) => {
            if (e.target.closest("button") && !e.target.closest("input")) e.preventDefault();
        });
        el["sp-close"].addEventListener("click", () => this.toggleStylePopover(false));
        el["sp-clear"].addEventListener("click", () => this.clearStyle());
        document.addEventListener("mousedown", (e) => {
            if (!this.el["style-popover"].classList.contains("is-open")) return;
            if (e.target.closest("#style-popover") || e.target.closest('[data-cmd="style"]')) return;
            this.toggleStylePopover(false);
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && this.el["style-popover"].classList.contains("is-open")) {
                this.toggleStylePopover(false);
            }
        });

        // 文本域快捷键
        el["post-body"].addEventListener("keydown", (e) => this.handleEditorKeydown(e));

        // 移动端 编辑/预览 切换
        el["editor-mobile-tabs"].addEventListener("click", (e) => {
            const btn = e.target.closest("[data-pane]");
            if (!btn) return;
            this.el["view-editor"].dataset.pane = btn.getAttribute("data-pane");
            $$("#editor-mobile-tabs button").forEach((b) => b.classList.toggle("is-active", b === btn));
            if (btn.getAttribute("data-pane") === "preview") this.renderPreview();
        });

        // 发布状态在离开前的提醒
        window.addEventListener("beforeunload", (e) => {
            if (this.state.dirty && !this.el["view-editor"].classList.contains("hidden")) {
                e.preventDefault();
                e.returnValue = "";
            }
        });
    }

    bindChipInput(input, type) {
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === "," || e.key === "，") {
                e.preventDefault();
                this.addChips(type, input.value);
                input.value = "";
            } else if (e.key === "Backspace" && !input.value) {
                const list = this.state[type];
                if (list.length) {
                    list.pop();
                    this.renderChips();
                    this.onFieldChange();
                }
            }
        });
        input.addEventListener("blur", () => {
            if (input.value.trim()) {
                this.addChips(type, input.value);
                input.value = "";
            }
        });
    }

    addChips(type, raw) {
        const parts = String(raw || "")
            .split(/[,，、;；]/)
            .map((s) => s.trim())
            .filter(Boolean);
        const list = this.state[type];
        let changed = false;
        parts.forEach((part) => {
            if (list.indexOf(part) === -1 && list.length < 20) {
                list.push(part);
                changed = true;
            }
        });
        if (changed) {
            this.renderChips();
            this.onFieldChange();
        }
    }

    handleChipRemove(e, type) {
        const btn = e.target.closest("[data-remove]");
        if (!btn) return;
        const idx = parseInt(btn.getAttribute("data-remove"), 10);
        this.state[type].splice(idx, 1);
        this.renderChips();
        this.onFieldChange();
    }

    renderChips() {
        const render = (list) =>
            list
                .map(
                    (item, i) =>
                        `<span class="chip">${escapeHtml(item)}<button type="button" data-remove="${i}" aria-label="移除 ${escapeHtml(
                            item
                        )}">×</button></span>`
                )
                .join("");
        this.el["meta-tags"].innerHTML = render(this.state.tags);
        this.el["meta-cats"].innerHTML = render(this.state.categories);
    }

    /* ---------------- 封面 ---------------- */

    renderCover() {
        const image = this.state.model ? this.state.model.image : "";
        const preview = this.el["meta-cover-preview"];
        if (image) {
            preview.innerHTML = `<img src="${escapeHtml(this.resolveAssetUrl(image))}" alt="封面预览"><span class="cover-path">${escapeHtml(
                image
            )}</span>`;
            this.el["meta-cover-remove"].hidden = false;
        } else {
            preview.innerHTML = `<span class="cover-empty">未设置封面（文章列表和文章页顶部会显示封面图）</span>`;
            this.el["meta-cover-remove"].hidden = true;
        }
    }

    async handleCoverFile(file) {
        try {
            toastLoading("正在处理封面图片…");
            const result = await processImage(file);
            const relPath = buildImagePath(result.ext);
            const objectUrl = URL.createObjectURL(result.blob);
            this.state.assets.set(relPath, { blob: result.blob, objectUrl, isNew: true });
            this.state.model.image = relPath;
            this.renderCover();
            this.onFieldChange();
            toast("封面已设置，保存后生效");
        } catch (e) {
            toast(e.message || "封面处理失败", { type: "error" });
        }
    }

    /* ---------------- 图片上传 ---------------- */

    bindDrop(zone) {
        if (!zone) return;
        let depth = 0;
        zone.addEventListener("dragenter", (e) => {
            if (!e.dataTransfer || Array.from(e.dataTransfer.types || []).indexOf("Files") === -1) return;
            e.preventDefault();
            depth++;
            zone.classList.add("is-dragover");
        });
        zone.addEventListener("dragover", (e) => {
            if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf("Files") !== -1) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
            }
        });
        zone.addEventListener("dragleave", () => {
            depth = Math.max(0, depth - 1);
            if (depth === 0) zone.classList.remove("is-dragover");
        });
        zone.addEventListener("drop", (e) => {
            depth = 0;
            zone.classList.remove("is-dragover");
            const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
            const images = files.filter((f) => f.type && f.type.startsWith("image/"));
            if (!images.length) return;
            e.preventDefault();
            this.handleImageFiles(images);
        });
    }

    handlePaste(e) {
        const cd = e.clipboardData;
        if (!cd) return;
        const files = [];
        Array.from(cd.items || []).forEach((item) => {
            if (item.kind === "file" && item.type && item.type.startsWith("image/")) {
                const file = item.getAsFile();
                if (file) files.push(file);
            }
        });
        if (files.length) {
            e.preventDefault();
            this.handleImageFiles(files);
        }
    }

    async handleImageFiles(files) {
        const list = files.filter((f) => f.type && f.type.startsWith("image/"));
        if (!list.length) return;
        let okCount = 0;
        for (let i = 0; i < list.length; i++) {
            try {
                if (list.length > 1) toastLoading(`正在处理图片 ${i + 1}/${list.length}…`);
                const result = await processImage(list[i]);
                const relPath = buildImagePath(result.ext);
                const objectUrl = URL.createObjectURL(result.blob);
                this.state.assets.set(relPath, { blob: result.blob, objectUrl, isNew: true });
                this.insertImageAtCursor(relPath, "");
                okCount++;
            } catch (err) {
                toast(err.message || "图片处理失败", { type: "error" });
            }
        }
        if (okCount) {
            toast(okCount > 1 ? `已插入 ${okCount} 张图片` : "图片已插入，保存文章后上传到仓库");
            this.el["post-body"].focus();
        }
    }

    insertImageAtCursor(relPath, alt) {
        const ta = this.el["post-body"];
        const value = ta.value;
        // 折叠选区到末尾，避免把选中的占位文字替换掉
        let start = ta.selectionEnd;
        // 光标恰好停在样式 span 末尾时，自动移到 </span> 之后，避免图片被包进 span
        if (
            value.slice(start).startsWith("</span>") &&
            /<span style="[^"]*">[^<]*$/.test(value.slice(0, start))
        ) {
            start += "</span>".length;
        }
        const end = start;
        const before = value.slice(0, start);
        const after = value.slice(end);
        const isTouchingImage = /!\[[^\]]*\]\([^)]+\)[ \t]*$/.test(before);
        let inserted;
        if (isTouchingImage) {
            inserted = `\n![${alt}](${relPath})`;
        } else {
            const lead = before === "" || /\n\n$/.test(before) ? "" : before.endsWith("\n") ? "\n" : "\n\n";
            const tail = after.startsWith("\n\n") || after === "" ? (after === "" ? "\n" : "") : after.startsWith("\n") ? "\n" : "\n\n";
            inserted = `${lead}![${alt}](${relPath})${tail}`;
        }
        const tailMark = `](${relPath})`;
        const caret = start + inserted.indexOf(tailMark) + tailMark.length;
        this.replaceRange(start, end, inserted);
        this.setSelection(caret, caret);
        this.el["post-body"].focus();
    }

    /* ---------------- 预览 & 状态 ---------------- */

    signature() {
        const el = this.el;
        if (!el["post-title"]) return "";
        const model = this.collectModel();
        return JSON.stringify({
            t: model.title,
            s: model.slug,
            d: model.description,
            dt: el["meta-date"].value,
            p: model.pinned,
            m: model.math,
            i: model.image,
            c: model.categories,
            g: model.tags,
            b: model.body,
        });
    }

    collectModel() {
        const s = this.state;
        const base = s.model || createModel({ data: {}, body: "" }, s.kind);
        const slugInput = this.el["meta-slug"] ? this.el["meta-slug"].value.trim().toLowerCase() : "";
        const title = this.el["post-title"].value.trim();
        return {
            ...base,
            kind: s.kind,
            title: title || base.title || "",
            description: this.el["meta-desc"].value.trim(),
            date: fromDatetimeLocal(this.el["meta-date"].value),
            slug: s.kind === "post" ? slugInput || base.slug || "" : base.slug,
            draft: s.kind === "post" ? !s.isPublished : false,
            pinned: this.el["meta-pinned"].checked,
            math: this.el["meta-math"].checked,
            image: base.image || "",
            categories: s.categories.slice(),
            tags: s.tags.slice(),
            body: this.el["post-body"].value,
        };
    }

    onFieldChange() {
        // 正文出现数学公式时自动开启「数学公式」（用户手动改过开关后不再干预）
        if (!this._mathTouched) {
            const body = this.el["post-body"].value;
            const hasMath = /\$\$[\s\S]+?\$\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/.test(body);
            if (hasMath && !this.el["meta-math"].checked) this.el["meta-math"].checked = true;
        }
        this.updateStats();
        this.schedulePreview();
        this.scheduleAutosave();
        this.updateDirty();
    }

    updateDirty() {
        const sig = this.signature();
        const dirty = sig !== this.state.savedSignature;
        if (dirty !== this.state.dirty) {
            this.state.dirty = dirty;
        }
        if (!this.state.saving) {
            if (dirty) this.setStatus(this.state.isNew ? "有未保存的内容" : "有未保存的修改", "dirty");
            else if (this.state.kind === "post" && this.state.isNew) this.setStatus("新文章，尚未保存", "idle");
            else if (!this.state.isPublished) this.setStatus("草稿已保存", "saved");
            else this.setStatus("已保存", "saved");
        }
        this.scheduleAutosave();
    }

    setStatus(text, tone) {
        this.el["editor-status-text"].textContent = text;
        this.el["editor-status"].dataset.tone = tone || "saved";
    }

    schedulePreview() {
        if (!this._previewDebounced) {
            this._previewDebounced = debounce(() => this.renderPreview(), 180);
        }
        this._previewDebounced();
    }

    renderPreview() {
        if (!this.el["preview"]) return;
        const bundle = this.bundleDir();
        const env = {
            basePath: CONFIG.basePath,
            resolveImage: (src) => {
                if (!src) return "";
                if (/^(https?:|data:|blob:)/i.test(src)) return src;
                let clean = src.split("#")[0].split("?")[0];
                try {
                    clean = decodeURIComponent(clean);
                } catch (e) {
                    /* ignore */
                }
                clean = clean.replace(/^\.\//, "");
                if (clean.startsWith("/")) {
                    return clean.startsWith(CONFIG.basePath) ? clean : CONFIG.basePath + clean.replace(/^\/+/, "");
                }
                if (this.state.assets.has(clean)) return this.state.assets.get(clean).objectUrl;
                return this.rawUrl(bundle + "/" + clean);
            },
        };
        const html = this.renderer.render(this.el["post-body"].value, env);
        this.el["preview"].innerHTML = html || '<p class="preview-empty">在左侧输入内容，这里会实时显示排版效果。</p>';
        $$("input", this.el["preview"]).forEach((input) => {
            input.disabled = true;
        });
    }

    updateStats() {
        const text = this.el["post-body"].value;
        const cjk = (text.match(/[\u3400-\u9fff\u3040-\u30ff]/g) || []).length;
        const words = (text.replace(/[\u3400-\u9fff\u3040-\u30ff]/g, " ").match(/[A-Za-z0-9_]+/g) || []).length;
        const count = cjk + words;
        const lines = text ? text.split("\n").length : 0;
        const minutes = Math.max(1, Math.round(count / 300));
        this.el["editor-stats"].textContent = `${count} 字 · ${lines} 行 · 预计阅读 ${minutes} 分钟`;
    }

    scheduleAutosave() {
        if (!this._autosaveDebounced) {
            this._autosaveDebounced = debounce(() => this.writeAutosave(), 1800);
        }
        this._autosaveDebounced();
    }

    writeAutosave() {
        const s = this.state;
        if (!s.model) return;
        if (!s.dirty) return;
        const model = this.collectModel();
        const data = {
            ts: Date.now(),
            title: this.el["post-title"].value,
            description: this.el["meta-desc"].value,
            dateLocal: this.el["meta-date"].value,
            slug: model.slug,
            pinned: model.pinned,
            math: model.math,
            image: model.image,
            categories: s.categories,
            tags: s.tags,
            body: model.body,
        };
        try {
            localStorage.setItem(this.autosaveKey(), JSON.stringify(data));
        } catch (e) {
            /* 存储空间不足时忽略 */
        }
    }

    clearAutosave() {
        try {
            localStorage.removeItem(this.autosaveKey());
        } catch (e) {
            /* ignore */
        }
    }

    autoGrowTitle() {
        const ta = this.el["post-title"];
        ta.style.height = "auto";
        ta.style.height = Math.min(200, Math.max(52, ta.scrollHeight)) + "px";
    }

    toggleMeta(force) {
        const panel = this.el["editor-meta"];
        const open = force === undefined ? panel.hidden : !!force;
        panel.hidden = !open;
        this.el["editor-meta-toggle"].classList.toggle("is-active", open);
    }

    updateButtonLabels() {
        const s = this.state;
        const pub = this.el["editor-publish"];
        const draft = this.el["editor-save-draft"];
        if (s.kind === "page") {
            pub.textContent = "保存更新";
            return;
        }
        pub.textContent = s.isPublished ? "更新发布" : "发布";
        draft.textContent = s.isPublished ? "撤回为草稿" : "保存草稿";
    }

    /* ---------------- 文本操作基础 ---------------- */

    replaceRange(start, end, text) {
        const ta = this.el["post-body"];
        ta.focus();
        ta.setSelectionRange(start, end);
        let ok = false;
        try {
            ok = document.execCommand && document.execCommand("insertText", false, text);
        } catch (e) {
            ok = false;
        }
        if (!ok) {
            ta.setRangeText(text, start, end, "end");
        }
        this.onFieldChange();
    }

    setSelection(start, end) {
        const ta = this.el["post-body"];
        ta.focus();
        ta.setSelectionRange(start, end === undefined ? start : end);
    }

    wrapSelection(before, after, placeholder) {
        const ta = this.el["post-body"];
        const value = ta.value;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const sel = value.slice(start, end);
        const inner = sel || placeholder || "";
        // 如果选区已被相同标记包裹，则取消包裹
        if (sel && value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after) {
            const newStart = start - before.length;
            this.replaceRange(newStart, end + after.length, sel);
            this.setSelection(newStart, newStart + sel.length);
            return;
        }
        const inserted = before + inner + after;
        this.replaceRange(start, end, inserted);
        if (sel) this.setSelection(start + before.length, start + before.length + sel.length);
        else this.setSelection(start + before.length, start + before.length + inner.length);
    }

    toggleLinePrefix(prefix, options) {
        const opts = options || {};
        const ta = this.el["post-body"];
        const value = ta.value;
        const selStart = ta.selectionStart;
        const selEnd = ta.selectionEnd;
        const blockStart = value.lastIndexOf("\n", selStart - 1) + 1;
        let blockEnd = value.indexOf("\n", selEnd);
        if (blockEnd === -1) blockEnd = value.length;
        // 选区刚好在行首且以换行结尾时，避免把下一行算进来
        if (selEnd > selStart && value[selEnd - 1] === "\n" && blockEnd === selEnd) {
            blockEnd = selEnd - 1;
        }
        const block = value.slice(blockStart, blockEnd);
        const lines = block.split("\n");
        const nonEmpty = lines.filter((l) => l.trim() !== "");
        let allHave;
        if (opts.numbered) {
            allHave = nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*\d+\.\s+/.test(l));
        } else {
            allHave = nonEmpty.length > 0 && nonEmpty.every((l) => l.replace(/^\s+/, "").startsWith(prefix));
        }
        let counter = 0;
        const changed = lines.map((line) => {
            if (line.trim() === "") return line;
            if (allHave) {
                return opts.numbered ? line.replace(/^(\s*)\d+\.\s+/, "$1") : line.replace(new RegExp("^(\\s*)" + escapeRegExp(prefix)), "$1");
            }
            let newLine = opts.heading ? line.replace(/^(\s*)#{1,6}\s+/, "$1") : line;
            if (opts.numbered) {
                counter++;
                return newLine.replace(/^(\s*)/, "$1" + counter + ". ");
            }
            return newLine.replace(/^(\s*)/, "$1" + prefix);
        });
        const newBlock = changed.join("\n");
        this.replaceRange(blockStart, blockEnd, newBlock);
        if (selEnd > selStart) {
            this.setSelection(blockStart, blockStart + newBlock.length);
        } else {
            const delta = newBlock.length - block.length;
            const pos = ta.selectionStart;
            this.setSelection(Math.max(blockStart, pos + delta));
        }
    }

    insertBlock(text, cursorOffset) {
        const ta = this.el["post-body"];
        const value = ta.value;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const before = value.slice(0, start);
        const after = value.slice(end);
        const lead = before === "" || /\n\n$/.test(before) ? "" : before.endsWith("\n") ? "\n" : "\n\n";
        let tail = "";
        if (after === "") tail = "\n";
        else if (!after.startsWith("\n\n")) tail = after.startsWith("\n") ? "\n" : "\n\n";
        const inserted = lead + text + tail;
        this.replaceRange(start, end, inserted);
        const base = start + lead.length;
        if (cursorOffset !== undefined) this.setSelection(base + cursorOffset);
        else this.setSelection(base + text.length);
    }

    runCommand(cmd) {
        const ta = this.el["post-body"];
        switch (cmd) {
            case "undo":
                ta.focus();
                document.execCommand("undo");
                this.onFieldChange();
                break;
            case "redo":
                ta.focus();
                document.execCommand("redo");
                this.onFieldChange();
                break;
            case "h2":
                this.toggleLinePrefix("## ", { heading: true });
                break;
            case "h3":
                this.toggleLinePrefix("### ", { heading: true });
                break;
            case "bold":
                this.wrapSelection("**", "**", "加粗文字");
                break;
            case "italic":
                this.wrapSelection("*", "*", "斜体文字");
                break;
            case "strike":
                this.wrapSelection("~~", "~~", "删除线文字");
                break;
            case "underline":
                this.wrapSelection("<u>", "</u>", "下划线文字");
                break;
            case "code":
                this.wrapSelection("`", "`", "代码");
                break;
            case "quote":
                this.toggleLinePrefix("> ");
                break;
            case "ul":
                this.toggleLinePrefix("- ");
                break;
            case "ol":
                this.toggleLinePrefix("", { numbered: true });
                break;
            case "task":
                this.toggleLinePrefix("- [ ] ");
                break;
            case "hr":
                this.insertBlock("---", 3);
                break;
            case "link":
                this.wrapSelection("[", "](https://)", "链接文字");
                if (!ta.getSelectionRange) {
                    /* noop */
                }
                // 没有选中文字时，默认插入后选中 URL 部分方便直接替换
                if (ta.value.slice(ta.selectionStart, ta.selectionEnd) === "链接文字") {
                    const s = ta.selectionStart;
                    const urlStart = s + 1 + "链接文字".length + 2;
                    this.setSelection(urlStart, urlStart + "https://".length);
                }
                break;
            case "image":
                this.el["image-file-input"].click();
                break;
            case "table":
                this.insertBlock("| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |", 2);
                break;
            case "codeblock": {
                const value = ta.value;
                const sel = value.slice(ta.selectionStart, ta.selectionEnd);
                if (sel) {
                    const start = ta.selectionStart;
                    const end = ta.selectionEnd;
                    const block = "```\n" + sel + "\n```";
                    const before = value.slice(0, start);
                    const after = value.slice(end);
                    const lead = before === "" || /\n\n$/.test(before) ? "" : before.endsWith("\n") ? "\n" : "\n\n";
                    const tail = after === "" ? "\n" : !after.startsWith("\n\n") ? (after.startsWith("\n") ? "\n" : "\n\n") : "";
                    const inserted = lead + block + tail;
                    this.replaceRange(start, end, inserted);
                    const langPos = start + lead.length + 3;
                    this.setSelection(langPos, langPos);
                } else {
                    this.insertBlock("```\n输入代码\n```", 3);
                }
                break;
            }
            case "math": {
                const value = ta.value;
                const sel = value.slice(ta.selectionStart, ta.selectionEnd);
                if (sel) {
                    this.wrapSelection("$$\n", "\n$$", "");
                } else {
                    this.insertBlock("$$\n\n$$", 3);
                }
                break;
            }
            case "style":
                this.toggleStylePopover();
                break;
            case "clear-style":
                this.clearStyle();
                break;
            default:
                break;
        }
    }

    handleEditorKeydown(e) {
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === "s") {
            e.preventDefault();
            this.save(this.state.kind === "page" ? true : this.state.isPublished);
            return;
        }
        if (mod && e.key.toLowerCase() === "b") {
            e.preventDefault();
            this.runCommand("bold");
            return;
        }
        if (mod && e.key.toLowerCase() === "i") {
            e.preventDefault();
            this.runCommand("italic");
            return;
        }
        if (mod && e.key.toLowerCase() === "k") {
            e.preventDefault();
            this.runCommand("link");
            return;
        }
        if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
            e.preventDefault();
            const ta = this.el["post-body"];
            this.replaceRange(ta.selectionStart, ta.selectionEnd, "  ");
        }
    }

    /* ---------------- 文字样式面板 ---------------- */

    buildStylePopover() {
        const el = this.el;
        el["sp-colors"].innerHTML = COLOR_PRESETS.map(
            (c) =>
                `<button type="button" class="swatch" data-kind="color" data-value="${c.value}" title="${c.name}" style="--sw:${c.value}"></button>`
        ).join("");
        el["sp-bgs"].innerHTML =
            `<button type="button" class="swatch swatch--none" data-kind="bg" data-value="" title="无背景高亮">无</button>` +
            BG_PRESETS.map(
                (c) =>
                    `<button type="button" class="swatch" data-kind="bg" data-value="${c.value}" title="${c.name}" style="--sw:${c.value}"></button>`
            ).join("");
        el["sp-fonts"].innerHTML = [
            { key: "", label: "默认", css: "" },
            { key: "hei", label: "黑体", css: FONT_STACKS.hei },
            { key: "song", label: "宋体", css: FONT_STACKS.song },
            { key: "kai", label: "楷体", css: FONT_STACKS.kai },
            { key: "fang", label: "仿宋", css: FONT_STACKS.fang },
            { key: "round", label: "圆体", css: FONT_STACKS.round },
            { key: "mono", label: "等宽", css: FONT_STACKS.mono },
        ]
            .map(
                (f) =>
                    `<button type="button" data-font="${f.key}" title="${f.label}"${
                        f.css ? ` style="font-family:${f.css.replace(/"/g, "&quot;")}"` : ""
                    }>${f.label}</button>`
            )
            .join("");
        el["sp-sizes"].innerHTML = SIZE_PRESETS.map(
            (size) => `<button type="button" data-size="${size}">${size}</button>`
        ).join("");

        el["style-popover"].addEventListener("click", (e) => {
            const swatch = e.target.closest(".swatch");
            if (swatch) {
                const kind = swatch.getAttribute("data-kind");
                const value = swatch.getAttribute("data-value");
                if (kind === "color") this.applyStyle({ color: value });
                else this.applyStyle({ backgroundColor: value || "transparent" });
                return;
            }
            const fontBtn = e.target.closest("[data-font]");
            if (fontBtn) {
                const key = fontBtn.getAttribute("data-font");
                this.applyStyle({ fontFamily: key ? FONT_STACKS[key] : "inherit" });
                return;
            }
            const sizeBtn = e.target.closest("[data-size]");
            if (sizeBtn) {
                this.applyStyle({ fontSize: sizeBtn.getAttribute("data-size") + "px" });
                return;
            }
        });
        el["sp-color-custom"].addEventListener("change", (e) => {
            this.applyStyle({ color: e.target.value });
        });
        el["sp-bg-custom"].addEventListener("change", (e) => {
            this.applyStyle({ backgroundColor: e.target.value });
        });
        el["sp-size-custom"].addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                const size = clampSize(e.target.value);
                if (size) this.applyStyle({ fontSize: size + "px" });
            }
        });
        el["sp-size-custom"].addEventListener("change", (e) => {
            const size = clampSize(e.target.value);
            if (size) this.applyStyle({ fontSize: size + "px" });
        });
    }

    toggleStylePopover(force) {
        const pop = this.el["style-popover"];
        const open = force === undefined ? !pop.classList.contains("is-open") : !!force;
        if (open && window.innerWidth > 979) {
            const toolbar = this.el["editor-toolbar"];
            pop.style.top = toolbar.offsetTop + toolbar.offsetHeight + 6 + "px";
        }
        pop.classList.toggle("is-open", open);
        pop.hidden = !open;
        const btn = this.el["editor-toolbar"].querySelector('[data-cmd="style"]');
        if (btn) btn.classList.toggle("is-active", open);
    }

    applyStyle(props) {
        const ta = this.el["post-body"];
        const value = ta.value;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const sel = value.slice(start, end);

        const css = {};
        if (props.color) css.color = props.color;
        if (props.backgroundColor) css["background-color"] = props.backgroundColor;
        if (props.fontFamily) css["font-family"] = props.fontFamily;
        if (props.fontSize) css["font-size"] = props.fontSize;
        if (!Object.keys(css).length) return;

        const before = value.slice(0, start);
        const after = value.slice(end);

        // 情况 1：选区正好是某个样式 span 的全部内容 → 合并样式，避免嵌套
        const openMatch = before.match(/<span style="([^"]*)">$/);
        const closeMatch = after.match(/^<\/span>/);
        if (openMatch && closeMatch && sel.indexOf("<span") === -1 && sel.indexOf("</span>") === -1) {
            const style = parseStyleString(openMatch[1]);
            Object.keys(css).forEach((k) => {
                if (css[k] === "inherit" || css[k] === "transparent") delete style[k];
                else style[k] = css[k];
            });
            const inner = styleMapToCss(style);
            const spanStart = before.length - openMatch[0].length;
            const replacement = inner ? `<span style="${inner}">${sel}</span>` : sel;
            this.replaceRange(spanStart, end + "</span>".length, replacement);
            const newStart = spanStart + (inner ? `<span style="${inner}">`.length : 0);
            this.setSelection(newStart, newStart + sel.length);
            return;
        }

        const inner = styleMapToCss(css);
        const openTag = `<span style="${inner}">`;

        // 情况 2：没有选区 → 插入占位文字并选中它，继续点样式即可叠加
        if (!sel) {
            const html = openTag + "文字" + "</span>";
            this.replaceRange(start, end, html);
            this.setSelection(start + openTag.length, start + openTag.length + 2);
            return;
        }

        // 情况 3：包裹选区（多行时逐行包裹，空行保持不动）
        let wrapped;
        if (sel.indexOf("\n") !== -1) {
            wrapped = sel
                .split("\n")
                .map((line) => {
                    const m = line.match(/^(\s*)(.*?)(\s*)$/);
                    if (!m[2]) return line;
                    if (m[2].indexOf("<span") !== -1 || m[2].indexOf("</span>") !== -1) {
                        return m[1] + openTag + m[2] + "</span>" + m[3];
                    }
                    return m[1] + openTag + inlineMdToHtml(m[2]) + "</span>" + m[3];
                })
                .join("\n");
        } else {
            wrapped = openTag + inlineMdToHtml(sel) + "</span>";
        }
        this.replaceRange(start, end, wrapped);
        if (sel.indexOf("\n") === -1) {
            // 单行：只选中内部文字，继续点样式时会合并到同一个 span 上
            this.setSelection(start + openTag.length, start + openTag.length + sel.length);
        } else {
            this.setSelection(start, start + wrapped.length);
        }
    }

    clearStyle() {
        const ta = this.el["post-body"];
        const value = ta.value;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const sel = value.slice(start, end);
        const before = value.slice(0, start);
        const after = value.slice(end);

        const openMatch = before.match(/<span style="[^"]*">$/);
        const closeMatch = after.match(/^<\/span>/);
        if (openMatch && closeMatch) {
            const spanStart = before.length - openMatch[0].length;
            this.replaceRange(spanStart, end + "</span>".length, sel);
            this.setSelection(spanStart, spanStart + sel.length);
            return;
        }
        if (sel) {
            const cleaned = sel
                .replace(/<span style="[^"]*">/g, "")
                .replace(/<\/span>/g, "")
                .replace(/<\/?u>/g, "");
            if (cleaned !== sel) {
                this.replaceRange(start, end, cleaned);
                this.setSelection(start, start + cleaned.length);
                return;
            }
        }
        // 没有选区：若光标紧挨着一个空 span，直接删掉
        toast("请先选中带有样式的文字，再点击清除样式");
    }

    /* ---------------- 保存 ---------------- */

    collectAssetsForSave(model) {
        const refs = new Set(extractLocalImages(model.body));
        if (model.image) refs.add(String(model.image).replace(/^\.\//, ""));
        const out = [];
        this.state.assets.forEach((asset, relPath) => {
            if (asset.isNew && refs.has(relPath)) {
                out.push({ path: relPath, blob: asset.blob });
            }
        });
        return { refs: Array.from(refs), assets: out };
    }

    async save(publish) {
        const s = this.state;
        if (s.saving) return;
        const el = this.el;
        const model = this.collectModel();

        if (!model.title) {
            toast("请先填写标题", { type: "error" });
            el["post-title"].focus();
            return;
        }

        if (s.kind === "post") {
            if (!model.slug) {
                model.slug = autoSlug(model.title, model.date);
                el["meta-slug"].value = model.slug;
            }
            if (!isValidSlug(model.slug)) {
                toast("链接别名只能包含小写字母、数字和连字符，例如 my-first-post", { type: "error", duration: 3600 });
                this.toggleMeta(true);
                el["meta-slug"].focus();
                return;
            }
            model.draft = !publish;
        } else {
            model.draft = false;
        }

        // 保存时：已有文章更新 lastmod；新文章不写 lastmod
        if (!s.isNew) model.lastmod = new Date();

        const { refs, assets } = this.collectAssetsForSave(model);
        const autosaveKeyBefore = this.autosaveKey();
        s.saving = true;
        el["editor-publish"].disabled = true;
        el["editor-save-draft"].disabled = true;
        this.setStatus(publish ? "正在提交并发布…" : "正在保存草稿…", "saving");
        s.pollAbort = true;
        window.clearTimeout(s.pollTimer);

        try {
            const result = await this.ctx.onSave({
                kind: s.kind,
                isNew: s.isNew,
                dir: s.dir,
                model,
                refs,
                assets,
                existingFiles: s.existingFiles,
                publish,
            });

            // 更新本地状态
            s.isNew = false;
            s.dir = result.dir;
            s.model = result.model;
            s.existingFiles = result.existingFiles || [];
            s.isPublished = s.kind === "post" && !result.model.draft;
            s.slugLocked = true;

            // 已提交的新图片变为“已存在文件”，保留 objectUrl 供当前会话预览
            s.assets.forEach((asset, relPath) => {
                if (asset.isNew && refs.indexOf(relPath) !== -1) asset.isNew = false;
            });

            // 同步 slug 输入框状态
            if (s.kind === "post") {
                el["meta-slug"].value = result.model.slug || s.dir;
                el["meta-slug"].readOnly = true;
                el["meta-slug-wrap"].classList.add("is-locked");
                el["meta-slug-hint"].textContent = "文章已保存，链接别名不可再修改，避免旧链接失效";
            }

            this.updateButtonLabels();
            el["editor-view-live"].hidden = !(s.kind === "post" && s.isPublished);
            if (!el["editor-view-live"].hidden) {
                el["editor-view-live"].href = CONFIG.siteUrl + "p/" + (result.model.slug || s.dir) + "/";
            }

            // 重新计算基线签名（lastmod 不参与签名）
            s.savedSignature = this.signature();
            s.dirty = false;
            try {
                localStorage.removeItem(autosaveKeyBefore);
            } catch (e) {
                /* ignore */
            }
            this.clearAutosave();
            this.updateDirty();

            if (s.kind === "page") {
                this.setStatus("页面已更新", "saved");
                toast("页面已更新，约 1 分钟后生效");
                this.ctx.onSaved(result);
            } else if (publish) {
                this.setStatus("已提交，正在构建发布…", "building");
                toast("已提交，正在构建发布…");
                this.ctx.onSaved(result);
                this.pollDeploy(result.sha);
            } else {
                this.setStatus(this.state.model.draft ? "草稿已保存" : "已撤回为草稿", "saved");
                toast(this.state.model.draft ? "草稿已保存（不会出现在线上）" : "已撤回为草稿，线上文章将被移除");
                this.ctx.onSaved(result);
            }
        } catch (e) {
            console.error(e);
            this.setStatus("保存失败：" + (e.message || "未知错误"), "error");
            toast(e.message || "保存失败，请重试", { type: "error", duration: 4200 });
            if (e.status === 401 || e.status === 403) {
                if (this.ctx.onAuthIssue) this.ctx.onAuthIssue(e);
            }
        } finally {
            s.saving = false;
            el["editor-publish"].disabled = false;
            el["editor-save-draft"].disabled = false;
        }
    }

    async pollDeploy(sha) {
        const s = this.state;
        s.pollAbort = false;
        const started = Date.now();
        let noPermission = 0;
        const tick = async () => {
            if (s.pollAbort) return;
            if (!this.ctx.getClient()) return;
            const run = await this.ctx.getClient().getWorkflowRun(sha);
            if (s.pollAbort || this.state.dir !== s.dir) return;

            if (!run) {
                noPermission++;
                if (noPermission >= 2) {
                    this.setStatus("已提交，约 1 分钟后自动上线", "building");
                    return;
                }
            } else if (run.status === "completed") {
                if (run.conclusion === "success") {
                    this.setStatus("已发布上线 🎉", "live");
                    toast("🎉 发布成功，文章已上线", { duration: 3200 });
                } else if (run.conclusion === "cancelled" || run.conclusion === "skipped") {
                    this.setStatus("构建已取消，请查看 Actions", "error");
                } else {
                    this.setStatus("构建失败，请查看 Actions 日志", "error");
                }
                return;
            } else {
                this.setStatus("已提交，正在构建发布…", "building");
            }

            if (Date.now() - started > 4 * 60 * 1000) {
                this.setStatus("已提交，稍后会自动上线", "building");
                return;
            }
            s.pollTimer = window.setTimeout(tick, 4000);
        };
        s.pollTimer = window.setTimeout(tick, 3500);
    }

    async requestExit() {
        if (this.state.saving) return;
        if (this.state.dirty) {
            const ok = await confirmDialog({
                title: "离开编辑器？",
                message: "当前有未保存的修改。离开后内容会保留在本机的自动保存草稿中，下次打开可恢复。",
                okText: "离开",
                cancelText: "继续编辑",
                danger: true,
            });
            if (!ok) return;
            this.writeAutosave();
        }
        this.close();
        this.ctx.onExit();
    }
}

function clampSize(value) {
    const n = parseInt(value, 10);
    if (isNaN(n)) return 0;
    return Math.max(10, Math.min(72, n));
}

function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toastLoading(message) {
    uiToast(message, { duration: 1500 });
}

function toast(message, options) {
    uiToast(message, options);
}
