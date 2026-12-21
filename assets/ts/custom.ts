/*!
 * NooBlog 站点交互：阅读设置（配色 / 动态效果 / 字体 / 字号）、3D 倾斜、阅读进度条、回到顶部、分享
 */

const FONT_KEY = "nooblog-font";
const SCALE_KEY = "nooblog-font-scale";
const PALETTE_KEY = "nooblog-palette";
const MOTION_KEY = "nooblog-motion";
const FONTS = ["sans", "round", "song", "hei", "kai"];
const PALETTES = ["mist", "iris", "pine", "sand"];
const PALETTE_NAMES: { [key: string]: string } = {
    mist: "青岚",
    iris: "鸢尾",
    pine: "松林",
    sand: "暖砂",
};
const SCALE_MIN = 0.85;
const SCALE_MAX = 1.3;
const SCALE_STEP = 0.05;

function $(selector: string, root?: ParentNode): HTMLElement | null {
    return (root || document).querySelector(selector) as HTMLElement | null;
}

function $$(selector: string, root?: ParentNode): HTMLElement[] {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
}

function storeGet(key: string, fallback: string): string {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch (e) {
        return fallback;
    }
}

function storeSet(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch (e) {
        /* 隐私模式下忽略 */
    }
}

let toastTimer: number | undefined;

function showToast(message: string): void {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("is-show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
        el.classList.remove("is-show");
    }, 2200);
}

function getFont(): string {
    const font = storeGet(FONT_KEY, "sans");
    return FONTS.indexOf(font) === -1 ? "sans" : font;
}

function getScale(): number {
    const value = parseFloat(storeGet(SCALE_KEY, "1"));
    if (!(value >= SCALE_MIN && value <= SCALE_MAX)) return 1;
    return Math.round(value * 100) / 100;
}

function getPalette(): string {
    const palette = storeGet(PALETTE_KEY, "mist");
    return PALETTES.indexOf(palette) === -1 ? "mist" : palette;
}

function prefersReducedMotion(): boolean {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function getMotion(): string {
    const stored = storeGet(MOTION_KEY, "");
    if (stored === "on" || stored === "off") return stored;
    return prefersReducedMotion() ? "off" : "on";
}

/* ---------------- 3D 倾斜（封面图 / 卡片） ---------------- */

const tiltResetters: Array<() => void> = [];

function initTilt(): void {
    if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    const els = $$(".article-list article.has-image, .hero-post, .main-article .article-header .article-image");

    els.forEach(function (el) {
        if (el.getAttribute("data-tilt-bound") === "1") return;
        el.setAttribute("data-tilt-bound", "1");

        const isHero = el.classList.contains("hero-post");
        const isCover = el.classList.contains("article-image");
        const max = parseFloat(el.getAttribute("data-tilt-max") || "") || (isHero ? 4.5 : isCover ? 4 : 6.5);
        let raf = 0;
        let lastEvent: PointerEvent | null = null;

        function apply(event: PointerEvent): void {
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
            const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
            const rx = (0.5 - py) * 2 * max;
            const ry = (px - 0.5) * 2 * max;
            el.style.setProperty("--tilt-x", rx.toFixed(2) + "deg");
            el.style.setProperty("--tilt-y", ry.toFixed(2) + "deg");
            el.style.setProperty("--glare-x", (px * 100).toFixed(1) + "%");
            el.style.setProperty("--glare-y", (py * 100).toFixed(1) + "%");
        }

        function onMove(event: PointerEvent): void {
            if (event.pointerType && event.pointerType !== "mouse") return;
            if (getMotion() === "off") return;
            lastEvent = event;
            if (raf) return;
            raf = window.requestAnimationFrame(function () {
                raf = 0;
                if (lastEvent) apply(lastEvent);
            });
        }

        function onEnter(event: PointerEvent): void {
            if (event.pointerType && event.pointerType !== "mouse") return;
            if (getMotion() === "off") return;
            el.classList.add("is-tilting");
            onMove(event);
        }

        function reset(): void {
            if (raf) {
                window.cancelAnimationFrame(raf);
                raf = 0;
            }
            lastEvent = null;
            el.classList.remove("is-tilting");
            el.style.removeProperty("--tilt-x");
            el.style.removeProperty("--tilt-y");
            el.style.removeProperty("--glare-x");
            el.style.removeProperty("--glare-y");
        }

        el.addEventListener("pointerenter", onEnter);
        el.addEventListener("pointermove", onMove);
        el.addEventListener("pointerleave", reset);
        el.addEventListener("pointercancel", reset);
        tiltResetters.push(reset);
    });
}

function resetAllTilts(): void {
    tiltResetters.forEach(function (fn) {
        try {
            fn();
        } catch (e) {
            /* ignore */
        }
    });
}

/* ---------------- 阅读设置面板 ---------------- */

function initReadingSettings(): void {
    const doc = document.documentElement;
    const toggle = document.getElementById("reading-settings-toggle");
    const panel = document.getElementById("reading-panel");
    if (!toggle || !panel) return;

    function render(): void {
        const font = getFont();
        const scale = getScale();
        const palette = getPalette();
        const motion = getMotion();

        doc.dataset.font = font;
        doc.dataset.palette = palette;
        doc.dataset.motion = motion;
        doc.style.setProperty("--font-scale", String(scale));

        $$("#rp-palettes button").forEach(function (btn) {
            const active = btn.getAttribute("data-palette") === palette;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-pressed", active ? "true" : "false");
        });

        const motionSwitch = document.getElementById("rp-motion-switch");
        if (motionSwitch) motionSwitch.setAttribute("aria-checked", motion === "on" ? "true" : "false");

        $$("#rp-fonts button").forEach(function (btn) {
            const active = btn.getAttribute("data-font") === font;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-pressed", active ? "true" : "false");
        });

        const valueEl = document.getElementById("rp-size-value");
        if (valueEl) valueEl.textContent = Math.round(scale * 100) + "%";

        const dec = document.getElementById("rp-size-dec") as HTMLButtonElement | null;
        const inc = document.getElementById("rp-size-inc") as HTMLButtonElement | null;
        if (dec) dec.disabled = scale <= SCALE_MIN + 0.001;
        if (inc) inc.disabled = scale >= SCALE_MAX - 0.001;
    }

    function setOpen(open: boolean): void {
        panel.classList.toggle("is-open", open);
        toggle.classList.toggle("is-active", open);
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
        panel.setAttribute("aria-hidden", open ? "false" : "true");
    }

    function isOpen(): boolean {
        return panel.classList.contains("is-open");
    }

    toggle.addEventListener("click", function (e) {
        e.stopPropagation();
        setOpen(!isOpen());
    });

    const closeBtn = document.getElementById("reading-panel-close");
    if (closeBtn) {
        closeBtn.addEventListener("click", function () {
            setOpen(false);
        });
    }

    // 配色方案
    $$("#rp-palettes button").forEach(function (btn) {
        btn.addEventListener("click", function () {
            const key = btn.getAttribute("data-palette") || "mist";
            if (key === getPalette()) return;
            storeSet(PALETTE_KEY, key);
            render();
            showToast("已切换配色：" + (PALETTE_NAMES[key] || key));
        });
    });

    // 动态效果开关
    const motionSwitch = document.getElementById("rp-motion-switch");
    if (motionSwitch) {
        motionSwitch.addEventListener("click", function () {
            const next = getMotion() === "on" ? "off" : "on";
            storeSet(MOTION_KEY, next);
            if (next === "off") resetAllTilts();
            render();
            showToast(next === "on" ? "已开启动态效果" : "已关闭动态效果");
        });
    }

    // 正文字体
    $$("#rp-fonts button").forEach(function (btn) {
        btn.addEventListener("click", function () {
            storeSet(FONT_KEY, btn.getAttribute("data-font") || "sans");
            render();
        });
    });

    const dec = document.getElementById("rp-size-dec");
    const inc = document.getElementById("rp-size-inc");
    const reset = document.getElementById("rp-size-reset");

    if (dec) {
        dec.addEventListener("click", function () {
            storeSet(SCALE_KEY, String(Math.max(SCALE_MIN, Math.round((getScale() - SCALE_STEP) * 100) / 100)));
            render();
        });
    }
    if (inc) {
        inc.addEventListener("click", function () {
            storeSet(SCALE_KEY, String(Math.min(SCALE_MAX, Math.round((getScale() + SCALE_STEP) * 100) / 100)));
            render();
        });
    }
    if (reset) {
        reset.addEventListener("click", function () {
            storeSet(SCALE_KEY, "1");
            render();
            showToast("字号已重置");
        });
    }

    document.addEventListener("click", function (e) {
        if (!isOpen()) return;
        const target = e.target as Node;
        if (panel.contains(target) || toggle.contains(target)) return;
        setOpen(false);
    });

    document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && isOpen()) {
            setOpen(false);
            toggle.focus();
        }
    });

    render();
}

/* ---------------- 阅读进度条 ---------------- */

function initReadingProgress(): void {
    const bar = document.getElementById("reading-progress");
    const fill = bar ? (bar.querySelector("span") as HTMLElement | null) : null;
    const article = document.querySelector(".article-content");
    if (!bar || !fill || !article) return;

    let ticking = false;

    function update(): void {
        ticking = false;
        const rect = article.getBoundingClientRect();
        const contentTop = rect.top + window.pageYOffset;
        const total = article.offsetHeight - window.innerHeight + 180;
        const scrolled = window.pageYOffset;

        if (total <= 0) {
            fill.style.width = scrolled > contentTop ? "100%" : "0%";
        } else {
            const progress = Math.min(1, Math.max(0, (scrolled - contentTop + 160) / total));
            fill.style.width = (progress * 100).toFixed(2) + "%";
        }
        bar.classList.toggle("is-visible", scrolled > 140);
    }

    function onScroll(): void {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(update);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();
}

/* ---------------- 回到顶部 ---------------- */

function initBackToTop(): void {
    const btn = document.getElementById("back-to-top");
    if (!btn) return;

    let ticking = false;

    function update(): void {
        ticking = false;
        btn.classList.toggle("is-visible", window.pageYOffset > 420);
    }

    window.addEventListener(
        "scroll",
        function () {
            if (ticking) return;
            ticking = true;
            window.requestAnimationFrame(update);
        },
        { passive: true }
    );

    btn.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: getMotion() === "off" ? "auto" : "smooth" });
    });

    update();
}

/* ---------------- 分享 ---------------- */

function copyText(text: string): Promise<boolean> {
    return new Promise(function (resolve) {
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard
                .writeText(text)
                .then(function () {
                    resolve(true);
                })
                .catch(function () {
                    resolve(fallbackCopy(text));
                });
            return;
        }
        resolve(fallbackCopy(text));
    });
}

function fallbackCopy(text: string): boolean {
    try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
    } catch (e) {
        return false;
    }
}

function initShare(): void {
    if (navigator.share) {
        $$('[data-share="native"]').forEach(function (btn) {
            btn.removeAttribute("hidden");
        });
    }

    $$("[data-share]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            const type = btn.getAttribute("data-share");
            if (type === "copy") {
                copyText(window.location.href.split("#")[0]).then(function (ok) {
                    showToast(ok ? "链接已复制到剪贴板" : "复制失败，请手动复制地址栏链接");
                });
            } else if (type === "native") {
                const shareData = {
                    title: document.title,
                    text: document.title,
                    url: window.location.href.split("#")[0],
                };
                if (navigator.share) {
                    navigator.share(shareData).catch(function () {
                        /* 用户取消分享 */
                    });
                }
            }
        });
    });
}

function init(): void {
    initReadingSettings();
    initTilt();
    initReadingProgress();
    initBackToTop();
    initShare();
}

declare global {
    interface Window {
        NooBlog?: {
            toast: (message: string) => void;
            resetTilts: () => void;
        };
    }
}

window.NooBlog = { toast: showToast, resetTilts: resetAllTilts };

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
} else {
    init();
}
