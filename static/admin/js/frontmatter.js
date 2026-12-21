/**
 * Front Matter 解析 / 序列化，以及文章数据模型与日期、slug 工具
 * 写作台仅支持 YAML Front Matter 写入（旧 TOML 文章可读取并自动转为 YAML）。
 */

/* global jsyaml */

const MANAGED_POST_KEYS = [
    "title",
    "description",
    "date",
    "slug",
    "draft",
    "pinned",
    "math",
    "toc",
    "image",
    "categories",
    "tags",
    "lastmod",
];
const MANAGED_PAGE_KEYS = ["title", "description", "date"];

/* ---------------- Front Matter ---------------- */

function splitFrontMatter(raw) {
    const text = String(raw || "").replace(/^\uFEFF/, "");
    if (text.startsWith("---")) {
        const m = text.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
        if (m) return { format: "yaml", fm: m[1], body: text.slice(m[0].length) };
    }
    if (text.startsWith("+++")) {
        const m = text.match(/^\+\+\+[ \t]*\r?\n([\s\S]*?)\r?\n\+\+\+[ \t]*(?:\r?\n|$)/);
        if (m) return { format: "toml", fm: m[1], body: text.slice(m[0].length) };
    }
    return { format: "none", fm: "", body: text };
}

function splitTopLevel(input, sep = ",") {
    const parts = [];
    let cur = "";
    let depth = 0;
    let quote = null;
    for (let i = 0; i < input.length; i++) {
        const ch = input[i];
        if (quote) {
            cur += ch;
            if (ch === "\\" && quote === '"' && i + 1 < input.length) {
                cur += input[++i];
            } else if (ch === quote) {
                quote = null;
            }
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            cur += ch;
        } else if (ch === "[" || ch === "{") {
            depth++;
            cur += ch;
        } else if (ch === "]" || ch === "}") {
            depth--;
            cur += ch;
        } else if (ch === sep && depth === 0) {
            parts.push(cur);
            cur = "";
        } else {
            cur += ch;
        }
    }
    if (cur.trim() !== "") parts.push(cur);
    return parts;
}

function parseTomlValue(raw) {
    let val = String(raw || "").trim();
    // 去掉行尾注释（引号外的 #）
    let out = "";
    let quote = null;
    for (let i = 0; i < val.length; i++) {
        const ch = val[i];
        if (quote) {
            out += ch;
            if (ch === "\\" && quote === '"' && i + 1 < val.length) out += val[++i];
            else if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
            out += ch;
        } else if (ch === "#") {
            break;
        } else {
            out += ch;
        }
    }
    val = out.trim();
    if (val === "") return "";
    if (val.startsWith("[")) {
        const inner = val.endsWith("]") ? val.slice(1, -1) : val.slice(1);
        return splitTopLevel(inner)
            .map((s) => s.trim())
            .filter((s) => s !== "")
            .map((s) => parseTomlValue(s));
    }
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
        try {
            return JSON.parse(val);
        } catch (e) {
            return val.slice(1, -1);
        }
    }
    if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
        return val.slice(1, -1);
    }
    if (val === "true") return true;
    if (val === "false") return false;
    if (/^-?\d+$/.test(val)) return parseInt(val, 10);
    if (/^-?\d+\.\d+$/.test(val)) return parseFloat(val);
    return val;
}

function parseToml(text) {
    const data = {};
    const lines = String(text || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i].trim();
        if (!line || line.startsWith("#")) continue;
        const m = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.*)$/);
        if (!m) continue;
        const key = m[1];
        let value = m[2];
        // 跨行数组：一直拼接到方括号成对
        if (value.trim().startsWith("[")) {
            let depth = (value.match(/\[/g) || []).length - (value.match(/\]/g) || []).length;
            while (depth > 0 && i + 1 < lines.length) {
                i++;
                value += "\n" + lines[i];
                depth = (value.match(/\[/g) || []).length - (value.match(/\]/g) || []).length;
            }
        }
        data[key] = parseTomlValue(value);
    }
    return data;
}

export function parseFrontMatter(raw) {
    const { format, fm, body } = splitFrontMatter(raw);
    let data = {};
    if (format === "yaml") {
        try {
            const loaded = jsyaml.load(fm);
            if (loaded && typeof loaded === "object") data = loaded;
        } catch (e) {
            console.warn("Front Matter YAML 解析失败", e);
        }
    } else if (format === "toml") {
        data = parseToml(fm);
    }
    return { data, body: body.replace(/^\r?\n/, "") };
}

export function serializeFrontMatter(data, body) {
    const yamlText = jsyaml.dump(data, {
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
        forceQuotes: false,
        sortKeys: false,
    });
    return `---\n${yamlText}---\n\n${String(body || "")
        .replace(/^\s*\n/, "")
        .replace(/\s+$/, "")}\n`;
}

/* ---------------- 日期工具（统一按北京时间处理） ---------------- */

const SHANGHAI_OFFSET_MIN = 8 * 60;

export function pad2(n) {
    return String(n).padStart(2, "0");
}

/** 把 front matter 里的日期（Date / 字符串 / 数字）解析为 Date 对象 */
export function toDate(value) {
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value === "number") return new Date(value);
    if (typeof value === "string") {
        const s = value.trim();
        const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
        if (m) {
            return new Date(
                Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0) - 8, +(m[5] || 0), +(m[6] || 0))
            );
        }
        const d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }
    return null;
}

/** Date → "YYYY-MM-DDTHH:mm:ss+08:00" */
export function toShanghaiISO(date) {
    const d = new Date(new Date(date).getTime() + SHANGHAI_OFFSET_MIN * 60000);
    return (
        `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` +
        `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}+08:00`
    );
}

/** Date → datetime-local 输入框值（北京时间） */
export function toDatetimeLocal(date) {
    const d = new Date(new Date(date).getTime() + SHANGHAI_OFFSET_MIN * 60000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(
        d.getUTCMinutes()
    )}`;
}

/** datetime-local 值（按北京时间理解）→ Date */
export function fromDatetimeLocal(value) {
    const m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!m) return new Date();
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5], 0));
}

export function formatDate(date) {
    if (!date) return "";
    const d = new Date(new Date(date).getTime() + SHANGHAI_OFFSET_MIN * 60000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function formatDateTime(date) {
    if (!date) return "";
    const d = new Date(new Date(date).getTime() + SHANGHAI_OFFSET_MIN * 60000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(
        d.getUTCMinutes()
    )}`;
}

/* ---------------- slug ---------------- */

export function isValidSlug(slug) {
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(slug || ""));
}

export function slugifyTitle(title) {
    return String(title || "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60)
        .replace(/-+$/g, "");
}

export function autoSlug(title, date) {
    const fromTitle = slugifyTitle(title);
    if (fromTitle.length >= 3) return fromTitle;
    const d = new Date(new Date(date || Date.now()).getTime() + SHANGHAI_OFFSET_MIN * 60000);
    return `post-${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}-${pad2(d.getUTCHours())}${pad2(
        d.getUTCMinutes()
    )}`;
}

/* ---------------- 文章模型 ---------------- */

function toStringArray(value) {
    if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
    if (typeof value === "string" && value.trim()) return [value.trim()];
    return [];
}

/**
 * 把解析后的 front matter + 正文整理为统一的编辑模型
 */
export function createModel(parsed, kind) {
    const data = parsed.data || {};
    const managed = kind === "page" ? MANAGED_PAGE_KEYS : MANAGED_POST_KEYS;
    const extras = {};
    Object.keys(data).forEach((key) => {
        if (managed.indexOf(key) === -1) extras[key] = data[key];
    });

    const date = toDate(data.date) || new Date();

    return {
        kind,
        title: data.title !== undefined && data.title !== null ? String(data.title) : "",
        description: data.description !== undefined && data.description !== null ? String(data.description) : "",
        date,
        slug: data.slug !== undefined && data.slug !== null ? String(data.slug) : "",
        draft: data.draft === true,
        pinned: data.pinned === true,
        math: data.math === true,
        toc: data.toc === false ? false : true,
        image: data.image !== undefined && data.image !== null ? String(data.image) : "",
        categories: toStringArray(data.categories),
        tags: toStringArray(data.tags),
        lastmod: toDate(data.lastmod),
        extras,
        body: parsed.body || "",
    };
}

export function serializeModel(model) {
    const out = {};
    const extras = model.extras || {};

    if (model.kind === "page") {
        out.title = model.title;
        if (model.description) out.description = model.description;
        if (model.date) out.date = toShanghaiISO(model.date);
        if (model.lastmod) out.lastmod = toShanghaiISO(model.lastmod);
        const used = new Set(Object.keys(out));
        Object.keys(extras)
            .sort()
            .forEach((key) => {
                if (used.has(key)) return;
                if (extras[key] === undefined || extras[key] === null) return;
                out[key] = extras[key];
            });
        return serializeFrontMatter(out, model.body);
    }

    out.title = model.title;
    if (model.description) out.description = model.description;
    out.date = toShanghaiISO(model.date);
    if (model.slug) out.slug = model.slug;
    if (model.draft) out.draft = true;
    if (model.pinned) out.pinned = true;
    if (model.math) out.math = true;
    if (model.toc === false) out.toc = false;
    if (model.image) out.image = model.image;
    if (model.categories.length) out.categories = model.categories;
    if (model.tags.length) out.tags = model.tags;
    if (model.extras && model.extras.aliases !== undefined) out.aliases = model.extras.aliases;
    if (model.lastmod) out.lastmod = toShanghaiISO(model.lastmod);

    Object.keys(extras)
        .sort()
        .forEach((key) => {
            if (key === "aliases") return;
            if (key in out) return;
            if (extras[key] === undefined || extras[key] === null) return;
            out[key] = extras[key];
        });

    return serializeFrontMatter(out, model.body);
}
