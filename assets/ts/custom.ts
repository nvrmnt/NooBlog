/*!
 * NooBlog 站点交互：阅读设置（字体 / 字号）、阅读进度条、回到顶部、分享
 */

const FONT_KEY = "nooblog-font";
const SCALE_KEY = "nooblog-font-scale";
const FONTS = ["sans", "round", "song", "hei", "kai"];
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

function initReadingSettings(): void {
    const doc = document.documentElement;
    const toggle = document.getElementById("reading-settings-toggle");
    const panel = document.getElementById("reading-panel");
    if (!toggle || !panel) return;

    function render(): void {
        const font = getFont();
        const scale = getScale();
        doc.dataset.font = font;
        doc.style.setProperty("--font-scale", String(scale));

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
        window.scrollTo({ top: 0, behavior: "smooth" });
    });

    update();
}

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
    initReadingProgress();
    initBackToTop();
    initShare();
}

declare global {
    interface Window {
        NooBlog?: {
            toast: (message: string) => void;
        };
    }
}

window.NooBlog = { toast: showToast };

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
} else {
    init();
}
