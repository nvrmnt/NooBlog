/**
 * NooBlog 写作台主程序：登录 → 绑定 GitHub Token → 文章管理 → 编辑器
 */

import { CONFIG } from "./config.js";
import { isLoggedIn, login, clearSession, getToken, setToken, clearToken, getTokenMemory } from "./auth.js";
import { GitHubClient, mapLimit } from "./github.js";
import {
    parseFrontMatter,
    createModel,
    serializeModel,
    autoSlug,
    isValidSlug,
    formatDate,
    formatDateTime,
    toDate,
    toShanghaiISO,
} from "./frontmatter.js";
import { $, $$, escapeHtml, toast, confirmDialog, alertDialog, debounce, relativeTime } from "./ui.js";
import { Editor } from "./editor.js";
import { pbkdf2, blobToBase64 } from "./crypto.js";

const S = CONFIG.storage;

function hydrateModel(model) {
    if (!model) return null;
    return {
        ...model,
        date: toDate(model.date) || new Date(),
        lastmod: model.lastmod ? toDate(model.lastmod) : null,
    };
}

function dehydrateModel(model) {
    return {
        ...model,
        date: toShanghaiISO(model.date),
        lastmod: model.lastmod ? toShanghaiISO(model.lastmod) : null,
    };
}

class Studio {
    constructor() {
        this.client = null;
        this.viewer = "";
        this.posts = [];
        this.pages = [];
        this.cacheHead = "";
        this.cacheTs = 0;
        this.tab = "posts";
        this.statusFilter = "all";
        this.search = "";
        this.listLoading = false;
        this.editor = new Editor({
            onSave: (payload) => this.handleSave(payload),
            onSaved: () => this.onEntrySaved(),
            onExit: () => this.handleEditorExit(),
            getClient: () => this.client,
            onAuthIssue: (e) => this.handleAuthIssue(e),
        });
    }

    /* ================= 启动与路由 ================= */

    async init() {
        this.bindStaticEvents();
        this.applyAdminTheme();
        window.NooBlogStudio = {
            hashPassword: (plain) => pbkdf2(String(plain), CONFIG.auth.salt, CONFIG.auth.iterations),
            config: CONFIG,
        };
        if (!isLoggedIn()) return this.showView("login");
        if (!getToken()) return this.showView("token");
        await this.connect();
    }

    showView(name) {
        const boot = document.getElementById("boot");
        if (boot) boot.classList.add("hidden");
        $$(".auth-view, .page-view").forEach((v) => v.classList.add("hidden"));
        const target = document.getElementById("view-" + name);
        if (target) target.classList.remove("hidden");
        document.body.dataset.view = name;
        window.scrollTo(0, 0);
    }

    async connect() {
        this.client = new GitHubClient(getToken());
        try {
            await this.client.verifyRepo();
        } catch (e) {
            if (e.status === 401 || e.status === 403) {
                return this.showTokenView(e.message);
            }
            // 网络问题等：仍然进入仪表盘并展示错误
            this.showView("dashboard");
            this.setDashSubtitle("连接失败：" + (e.message || "网络异常"));
            toast(e.message || "连接 GitHub 失败", { type: "error", duration: 4000 });
            return;
        }
        this.showView("dashboard");
        await this.loadData(false);
    }

    /* ================= 登录 ================= */

    bindStaticEvents() {
        // 登录
        const loginForm = document.getElementById("login-form");
        loginForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const btn = document.getElementById("login-submit");
            const errEl = document.getElementById("login-error");
            const username = document.getElementById("login-username").value;
            const password = document.getElementById("login-password").value;
            const remember = document.getElementById("login-remember").checked;
            errEl.textContent = "";
            btn.disabled = true;
            btn.textContent = "正在验证…";
            try {
                const res = await login(username, password, remember);
                if (!res.ok) {
                    errEl.textContent = res.message || "登录失败";
                    const card = loginForm.closest(".auth-card");
                    card.classList.remove("shake");
                    void card.offsetWidth;
                    card.classList.add("shake");
                    document.getElementById("login-password").focus();
                    document.getElementById("login-password").select();
                    return;
                }
                document.getElementById("login-password").value = "";
                if (getToken()) await this.connect();
                else this.showView("token");
            } finally {
                btn.disabled = false;
                btn.textContent = "进入写作台";
            }
        });

        document.getElementById("toggle-password").addEventListener("click", () => {
            const input = document.getElementById("login-password");
            const show = input.type === "password";
            input.type = show ? "text" : "password";
            document.getElementById("toggle-password").textContent = show ? "隐藏" : "显示";
        });

        // Token 设置页
        const createLink = document.getElementById("token-create-link");
        createLink.href =
            "https://github.com/settings/personal-access-tokens/new?name=NooBlog%20Studio&description=Write%20posts%20for%20NooBlog&target_name=" +
            encodeURIComponent(CONFIG.owner) +
            "&contents=write&actions=read";

        document.getElementById("token-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const input = document.getElementById("token-input");
            const remember = document.getElementById("token-remember").checked;
            const errEl = document.getElementById("token-error");
            const btn = document.getElementById("token-submit");
            const token = input.value.trim().replace(/\s+/g, "");
            errEl.textContent = "";
            if (!token) {
                errEl.textContent = "请先粘贴 GitHub Token";
                input.focus();
                return;
            }
            btn.disabled = true;
            btn.textContent = "正在验证…";
            try {
                const testClient = new GitHubClient(token);
                await testClient.verifyRepo();
                if (!setToken(token, remember)) {
                    errEl.textContent = "无法保存 Token，请检查浏览器是否禁用了本地存储";
                    return;
                }
                toast("Token 验证成功，已连接仓库");
                await this.connect();
            } catch (err) {
                let msg = err.message || "验证失败";
                if (err.status === 401) msg = "Token 无效或已过期，请重新生成后再试";
                else if (err.status === 404) msg = "该 Token 无权访问 " + CONFIG.owner + "/" + CONFIG.repo + "，请检查仓库访问范围";
                errEl.textContent = msg;
            } finally {
                btn.disabled = false;
                btn.textContent = "验证并连接";
            }
        });

        document.getElementById("token-logout").addEventListener("click", () => {
            clearSession();
            this.showView("login");
        });

        document.getElementById("token-memory-tip").addEventListener("click", () => {
            confirmDialog({
                title: "解绑当前设备上的 Token",
                message: "解绑后会清除本机保存的 GitHub Token，下次需要重新填写。登录状态不受影响。",
                okText: "解绑",
                danger: true,
            }).then((ok) => {
                if (!ok) return;
                clearToken();
                document.getElementById("token-input").value = "";
                document.getElementById("token-error").textContent = "";
                toast("已解绑当前设备上的 Token");
                this.updateTokenView();
            });
        });

        // 仪表盘
        document.getElementById("dash-logout").addEventListener("click", () => {
            clearSession();
            this.showView("login");
            toast("已退出登录");
        });
        document.getElementById("dash-theme-toggle").addEventListener("click", () => {
            const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
            const next = current === "dark" ? "light" : "dark";
            try {
                localStorage.setItem(S.theme, next);
            } catch (e) {
                /* ignore */
            }
            document.documentElement.dataset.theme = next;
        });
        document.getElementById("dash-refresh").addEventListener("click", () => this.loadData(true));
        document.getElementById("new-post-btn").addEventListener("click", () => this.openNewPost());
        document.getElementById("dash-tabs").addEventListener("click", (e) => {
            const btn = e.target.closest("[data-tab]");
            if (!btn) return;
            this.tab = btn.getAttribute("data-tab");
            $$("#dash-tabs button").forEach((b) => b.classList.toggle("is-active", b === btn));
            this.renderDashboard();
        });
        document.getElementById("dash-filter").addEventListener("click", (e) => {
            const btn = e.target.closest("[data-status]");
            if (!btn) return;
            this.statusFilter = btn.getAttribute("data-status");
            $$("#dash-filter button").forEach((b) => b.classList.toggle("is-active", b === btn));
            this.renderDashboard();
        });
        document.getElementById("dash-search").addEventListener(
            "input",
            debounce((e) => {
                this.search = e.target.value.trim().toLowerCase();
                this.renderDashboard();
            }, 140)
        );
        document.getElementById("post-list").addEventListener("click", (e) => {
            const actionEl = e.target.closest("[data-action]");
            const card = e.target.closest(".post-card");
            if (!card) return;
            const dir = card.getAttribute("data-dir");
            const kind = card.getAttribute("data-kind");
            const entry = this.findEntry(kind, dir);
            if (!entry) return;
            if (!actionEl) return this.openEntry(entry);
            const action = actionEl.getAttribute("data-action");
            if (action === "edit") this.openEntry(entry);
            else if (action === "delete") this.deleteEntry(entry);
            else if (action === "view") return; // 链接自带跳转
        });
    }

    showTokenView(errorMessage) {
        clearToken();
        this.client = null;
        this.showView("token");
        this.updateTokenView();
        const errEl = document.getElementById("token-error");
        errEl.textContent = errorMessage || "";
        if (!errorMessage) document.getElementById("token-input").focus();
    }

    updateTokenView() {
        const memory = getTokenMemory();
        const tip = document.getElementById("token-memory-tip");
        tip.hidden = memory === "none";
        if (memory !== "none") {
            const target = memory === "local" ? "已保存在本机（长期有效）" : "仅本次会话有效";
            tip.textContent = "当前 Token：" + target + " · 点此解绑";
        }
        const logged = isLoggedIn();
        document.getElementById("token-logout").hidden = !logged;
    }

    /* ================= 数据加载与缓存 ================= */

    readCache() {
        try {
            const raw = localStorage.getItem(S.postsCache);
            if (!raw) return null;
            const data = JSON.parse(raw);
            if (!data || typeof data !== "object") return null;
            return data;
        } catch (e) {
            return null;
        }
    }

    writeCache() {
        try {
            const data = {
                headSha: this.cacheHead,
                ts: Date.now(),
                posts: this.posts.map((e) => ({
                    dir: e.dir,
                    slug: e.slug,
                    model: dehydrateModel(e.model),
                    existingFiles: e.existingFiles,
                    savedAt: e.savedAt,
                })),
                pages: this.pages.map((e) => ({
                    dir: e.dir,
                    slug: e.slug,
                    model: dehydrateModel(e.model),
                    existingFiles: e.existingFiles,
                    savedAt: e.savedAt,
                })),
            };
            localStorage.setItem(S.postsCache, JSON.stringify(data));
        } catch (e) {
            /* 缓存失败不影响使用 */
        }
    }

    setDashSubtitle(text) {
        const el = document.getElementById("dash-subtitle");
        if (el) el.textContent = text;
    }

    async loadData(force) {
        if (this.listLoading) return;
        this.listLoading = true;
        const refreshBtn = document.getElementById("dash-refresh");
        refreshBtn.disabled = true;
        refreshBtn.textContent = "同步中…";
        this.setDashSubtitle("正在读取仓库内容…");
        try {
            const head = await this.client.getHead();
            const cached = this.readCache();
            if (!force && cached && cached.headSha && cached.headSha === head.headSha && Array.isArray(cached.posts)) {
                this.cacheHead = cached.headSha;
                this.cacheTs = cached.ts || Date.now();
                this.posts = cached.posts.map((e) => ({ ...e, kind: "post", model: hydrateModel(e.model) }));
                this.pages = (cached.pages || []).map((e) => ({ ...e, kind: "page", model: hydrateModel(e.model) }));
                this.renderDashboard();
                this.setDashSubtitle(`已连接 ${CONFIG.owner}/${CONFIG.repo} · 列表来自本地缓存（${relativeTime(this.cacheTs)}同步）`);
                return;
            }

            const tree = await this.client.getTree(head.treeSha);
            const postsPrefix = CONFIG.postsDir + "/";
            const pagesPrefix = CONFIG.pagesDir + "/";
            const postDirs = new Map();
            const pageDirs = new Map();

            tree.forEach((node) => {
                if (node.type !== "blob") return;
                let m = node.path.match(/^content\/post\/([^/]+)\/(.+)$/);
                if (m) {
                    if (!postDirs.has(m[1])) postDirs.set(m[1], []);
                    postDirs.get(m[1]).push(m[2]);
                    return;
                }
                m = node.path.match(/^content\/page\/([^/]+)\/(.+)$/);
                if (m) {
                    if (!pageDirs.has(m[1])) pageDirs.set(m[1], []);
                    pageDirs.get(m[1]).push(m[2]);
                }
            });

            const postTasks = [];
            postDirs.forEach((files, dir) => {
                if (files.indexOf("index.md") === -1) return;
                postTasks.push({ dir, files });
            });
            const pageTasks = [];
            pageDirs.forEach((files, dir) => {
                if (files.indexOf("index.md") === -1) return;
                pageTasks.push({ dir, files });
            });

            const loadOne = async (task, kind) => {
                const path = (kind === "post" ? postsPrefix : pagesPrefix) + task.dir + "/index.md";
                const raw = await this.client.getTextFile(path, head.headSha);
                const parsed = parseFrontMatter(raw);
                const model = createModel(parsed, kind);
                if (kind === "post" && !model.slug) model.slug = task.dir;
                return {
                    kind,
                    dir: task.dir,
                    slug: model.slug || task.dir,
                    model,
                    existingFiles: task.files.filter((f) => f !== "index.md").sort(),
                    savedAt: Date.now(),
                };
            };

            const [posts, pages] = await Promise.all([
                mapLimit(postTasks, 4, (t) => loadOne(t, "post")),
                mapLimit(pageTasks, 4, (t) => loadOne(t, "page")),
            ]);

            posts.sort((a, b) => b.model.date.getTime() - a.model.date.getTime());
            pages.sort((a, b) => a.dir.localeCompare(b.dir));

            this.posts = posts;
            this.pages = pages;
            this.cacheHead = head.headSha;
            this.cacheTs = Date.now();
            this.writeCache();
            this.renderDashboard();
            this.setDashSubtitle(`已连接 ${CONFIG.owner}/${CONFIG.repo} · 刚刚同步`);
        } catch (e) {
            console.error(e);
            this.setDashSubtitle("读取失败：" + (e.message || "未知错误"));
            toast(e.message || "读取文章列表失败", { type: "error", duration: 4200 });
            if (e.status === 401) this.handleAuthIssue(e);
            else this.renderDashboard();
        } finally {
            this.listLoading = false;
            refreshBtn.disabled = false;
            refreshBtn.textContent = "刷新";
        }
    }

    findEntry(kind, dir) {
        const list = kind === "page" ? this.pages : this.posts;
        return list.find((e) => e.dir === dir) || null;
    }

    /* ================= 仪表盘渲染 ================= */

    renderDashboard() {
        const posts = this.posts;
        const pages = this.pages;
        const published = posts.filter((p) => !p.model.draft).length;
        const drafts = posts.filter((p) => p.model.draft).length;

        document.getElementById("dash-stats").innerHTML = `
            <div class="stat"><span class="stat-num">${posts.length}</span><span class="stat-label">全部文章</span></div>
            <div class="stat"><span class="stat-num">${published}</span><span class="stat-label">已发布</span></div>
            <div class="stat"><span class="stat-num">${drafts}</span><span class="stat-label">草稿</span></div>
            <div class="stat"><span class="stat-num">${pages.length}</span><span class="stat-label">独立页面</span></div>`;

        const isPages = this.tab === "pages";
        const isPostTab = this.tab === "posts";
        document.getElementById("dash-filter").style.visibility = isPostTab ? "visible" : "hidden";
        document.getElementById("new-post-btn").hidden = isPages;

        let list;
        if (isPages) {
            list = pages.slice();
            if (this.search) {
                list = list.filter((e) => {
                    const text = [e.model.title, e.model.description, e.dir].join(" ").toLowerCase();
                    return text.indexOf(this.search) !== -1;
                });
            }
        } else {
            list = posts.filter((e) => {
                if (this.statusFilter === "published" && e.model.draft) return false;
                if (this.statusFilter === "draft" && !e.model.draft) return false;
                if (!this.search) return true;
                const text = [
                    e.model.title,
                    e.model.description,
                    e.dir,
                    (e.model.tags || []).join(" "),
                    (e.model.categories || []).join(" "),
                ]
                    .join(" ")
                    .toLowerCase();
                return text.indexOf(this.search) !== -1;
            });
        }

        const listEl = document.getElementById("post-list");
        if (!list.length) {
            listEl.innerHTML = `<div class="empty-state">
                <div class="empty-icon">✍️</div>
                <h3>${this.search ? "没有找到匹配的内容" : isPages ? "暂无独立页面" : "还没有文章"}</h3>
                <p>${this.search ? "换个关键词试试" : isPages ? "在 content/page 目录下新建页面对话框" : "点击右上角「写文章」，开始你的第一篇博客"}</p>
                ${!this.search && !isPages ? '<button class="btn btn-primary" data-empty-new>＋ 写第一篇文章</button>' : ""}
            </div>`;
            const btn = listEl.querySelector("[data-empty-new]");
            if (btn) btn.addEventListener("click", () => this.openNewPost());
            return;
        }

        listEl.innerHTML = list.map((e) => this.renderCard(e)).join("");
    }

    renderCard(entry) {
        const m = entry.model;
        const isPost = entry.kind === "post";
        const draft = isPost && m.draft;
        const viewUrl = isPost ? CONFIG.siteUrl + "p/" + (m.slug || entry.dir) + "/" : CONFIG.siteUrl + entry.dir + "/";
        const badges = [];
        if (isPost) {
            badges.push(
                draft ? '<span class="badge badge--draft">草稿</span>' : '<span class="badge badge--live">已发布</span>'
            );
            if (m.pinned) badges.push('<span class="badge badge--pin">置顶</span>');
            if (m.math) badges.push('<span class="badge badge--plain">公式</span>');
        } else {
            badges.push('<span class="badge badge--plain">页面</span>');
        }
        const metaParts = [];
        metaParts.push(formatDate(m.date));
        metaParts.push(isPost ? "/p/" + escapeHtml(m.slug || entry.dir) + "/" : "/" + escapeHtml(entry.dir) + "/");
        if (m.categories && m.categories.length) metaParts.push(escapeHtml(m.categories.join(" · ")));
        if (m.tags && m.tags.length) metaParts.push(escapeHtml(m.tags.map((t) => "#" + t).join(" ")));

        return `<article class="post-card ${draft ? "is-draft" : ""}" data-dir="${escapeHtml(entry.dir)}" data-kind="${entry.kind}">
            <div class="post-card-main" role="button" tabindex="0">
                <div class="post-card-badges">${badges.join("")}</div>
                <h3 class="post-card-title">${escapeHtml(m.title || "（无标题）")}</h3>
                <p class="post-card-desc">${escapeHtml(m.description || "暂无摘要")}</p>
                <div class="post-card-meta">${metaParts.join('<span class="dot">·</span>')}</div>
            </div>
            <div class="post-card-side">
                <button type="button" class="btn btn-primary btn-sm" data-action="edit">编辑</button>
                <a class="btn btn-ghost btn-sm" href="${escapeHtml(viewUrl)}" target="_blank" rel="noopener" data-action="view" ${
            draft ? "hidden" : ""
        }>查看</a>
                ${isPost ? '<button type="button" class="btn btn-ghost btn-sm btn-danger-ghost" data-action="delete">删除</button>' : ""}
            </div>
        </article>`;
    }

    /* ================= 编辑器入口 ================= */

    openNewPost() {
        const now = new Date();
        const base = createModel({ data: { date: toShanghaiISO(now) }, body: "" }, "post");
        base.date = now;
        base.slug = "";
        base.draft = true;
        base.description = "";
        base.categories = [];
        base.tags = [];
        this.editor.open({
            kind: "post",
            isNew: true,
            dir: autoSlug("", now),
            model: base,
            existingFiles: [],
            savedAt: 0,
        });
        this.showView("editor");
    }

    openEntry(entry) {
        this.editor.open({
            kind: entry.kind,
            isNew: false,
            dir: entry.dir,
            model: entry.model,
            existingFiles: entry.existingFiles,
            savedAt: entry.savedAt,
        });
        this.showView("editor");
    }

    handleEditorExit() {
        this.showView("dashboard");
        this.renderDashboard();
        this.loadData(false);
    }

    onEntrySaved() {
        this.writeCache();
    }

    handleAuthIssue(e) {
        clearToken();
        toast(e.message || "登录已失效，请重新配置 GitHub Token", { type: "error", duration: 4000 });
    }

    /* ================= 保存（提交到 GitHub） ================= */

    async handleSave(p) {
        const { kind, isNew, dir, model, refs, assets, existingFiles, publish } = p;
        const baseDir = kind === "post" ? CONFIG.postsDir : CONFIG.pagesDir;
        const newDir = kind === "post" ? model.slug || dir : dir;
        const bundle = `${baseDir}/${newDir}`;
        const changes = [];

        // 1) 新上传的图片
        for (const a of assets) {
            const b64 = await blobToBase64(a.blob);
            changes.push({ path: `${bundle}/${a.path}`, base64: b64 });
        }

        // 2) 清理不再被引用的旧图片
        const refSet = new Set(refs);
        const removed = new Set();
        for (const f of existingFiles) {
            if (f === "index.md") continue;
            if (refSet.has(f)) continue;
            if (f.indexOf("images/") === 0 || f.indexOf("cover") === 0) {
                changes.push({ path: `${bundle}/${f}`, delete: true });
                removed.add(f);
            }
        }

        // 3) 写入 Markdown
        const savedModel = { ...model };
        if (kind === "post") {
            savedModel.slug = newDir;
            savedModel.draft = !publish;
        }
        const md = serializeModel(savedModel);
        changes.push({ path: `${bundle}/index.md`, content: md });

        let message;
        if (kind === "page") message = `page: 更新页面《${model.title}》`;
        else if (!publish) message = isNew ? `draft: 新建草稿《${model.title}》` : `draft: 更新草稿《${model.title}》`;
        else message = isNew ? `post: 发布《${model.title}》` : `post: 更新《${model.title}》`;

        const res = await this.client.commit(message, changes);

        // 4) 更新内存与缓存
        const newFiles = existingFiles.filter((f) => !removed.has(f));
        assets.forEach((a) => {
            if (newFiles.indexOf(a.path) === -1) newFiles.push(a.path);
        });
        newFiles.sort();

        const entry = {
            kind,
            dir: newDir,
            slug: kind === "post" ? newDir : savedModel.slug || newDir,
            model: savedModel,
            existingFiles: newFiles,
            savedAt: Date.now(),
        };
        this.upsertEntry(entry);

        return {
            sha: res.sha,
            url: res.url,
            dir: newDir,
            model: savedModel,
            existingFiles: newFiles,
        };
    }

    upsertEntry(entry) {
        const list = entry.kind === "page" ? this.pages : this.posts;
        const idx = list.findIndex((e) => e.dir === entry.dir);
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        if (entry.kind === "post") list.sort((a, b) => b.model.date.getTime() - a.model.date.getTime());
        else list.sort((a, b) => a.dir.localeCompare(b.dir));
        // 仓库已产生新提交，下次进入列表时重新同步
        this.cacheHead = "";
        this.writeCache();
    }

    async deleteEntry(entry) {
        const title = entry.model.title || entry.dir;
        const ok = await confirmDialog({
            title: "删除文章",
            html: `确定要删除《${escapeHtml(title)}》吗？<br>文章与其中的图片会从仓库中移除并触发站点重新构建，<b>此操作不可恢复</b>。`,
            okText: "删除",
            danger: true,
        });
        if (!ok) return;
        const bundle = `${CONFIG.postsDir}/${entry.dir}`;
        const paths = new Set();
        entry.existingFiles.forEach((f) => paths.add(`${bundle}/${f}`));
        paths.add(`${bundle}/index.md`);
        const changes = Array.from(paths).map((path) => ({ path, delete: true }));
        try {
            toast("正在删除…", { duration: 1200 });
            await this.client.commit(`post: 删除《${title}》`, changes);
            this.posts = this.posts.filter((e) => e.dir !== entry.dir);
            this.cacheHead = "";
            this.writeCache();
            this.renderDashboard();
            toast("已删除，站点正在重新构建，约 1 分钟后生效");
        } catch (e) {
            console.error(e);
            toast(e.message || "删除失败，请重试", { type: "error", duration: 4000 });
            if (e.status === 401) this.handleAuthIssue(e);
        }
    }

    /* ================= 外观 ================= */

    applyAdminTheme() {
        // 配色跟随博客前台（同一域名下共享 localStorage 的 nooblog-palette），默认青岚
        let palette = "mist";
        try {
            const savedPalette = localStorage.getItem("nooblog-palette") || "mist";
            if (["mist", "iris", "pine", "sand"].includes(savedPalette)) palette = savedPalette;
        } catch (e) {
            palette = "mist";
        }
        document.documentElement.dataset.palette = palette;

        let saved = "auto";
        try {
            saved = localStorage.getItem(S.theme) || "auto";
        } catch (e) {
            saved = "auto";
        }
        const resolved =
            saved === "auto"
                ? window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
                    ? "dark"
                    : "light"
                : saved;
        document.documentElement.dataset.theme = resolved;
    }
}

function boot() {
    try {
        const studio = new Studio();
        window.__studio = studio;
        studio.init();
    } catch (e) {
        console.error(e);
        const bootEl = document.getElementById("boot");
        if (bootEl) bootEl.innerHTML = `<p style="color:#e5484d">写作台初始化失败：${escapeHtml(e.message || e)}<br>请刷新页面重试。</p>`;
    }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
