/**
 * 通用 UI 辅助：Toast、确认框、输入框弹窗、DOM 工具
 */

export function $(selector, root) {
    return (root || document).querySelector(selector);
}

export function $$(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
}

export function escapeHtml(str) {
    return String(str === undefined || str === null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export function debounce(fn, wait) {
    let timer = null;
    function wrapped() {
        const args = arguments;
        const self = this;
        window.clearTimeout(timer);
        timer = window.setTimeout(function () {
            fn.apply(self, args);
        }, wait);
    }
    wrapped.cancel = function () {
        window.clearTimeout(timer);
    };
    return wrapped;
}

export function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export function relativeTime(ts) {
    const diff = Date.now() - ts;
    if (diff < 60 * 1000) return "刚刚";
    if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + " 分钟前";
    if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + " 小时前";
    return Math.floor(diff / 86400000) + " 天前";
}

/* ---------------- Toast ---------------- */

let toastTimer = null;

export function toast(message, options) {
    const opts = options || {};
    const root = document.getElementById("toast-root");
    if (!root) return;
    let el = root.querySelector(".toast");
    if (!el) {
        el = document.createElement("div");
        el.className = "toast";
        el.setAttribute("role", "status");
        root.appendChild(el);
    }
    el.textContent = message;
    el.className = "toast is-show" + (opts.type ? " toast--" + opts.type : "");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
        el.classList.remove("is-show");
    }, opts.duration || 2600);
}

/* ---------------- 模态框 ---------------- */

function openModal(html, options) {
    const opts = options || {};
    return new Promise((resolve) => {
        const root = document.getElementById("modal-root");
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        overlay.innerHTML = `<div class="modal ${opts.wide ? "modal--wide" : ""} ${opts.danger ? "modal--danger" : ""}" role="dialog" aria-modal="true">
            <div class="modal-body">${html}</div>
            <div class="modal-actions">
                ${opts.cancelText === null ? "" : `<button type="button" class="btn btn-ghost" data-modal="cancel">${escapeHtml(opts.cancelText || "取消")}</button>`}
                ${opts.hideOk ? "" : `<button type="button" class="btn ${opts.danger ? "btn-danger" : "btn-primary"}" data-modal="ok">${escapeHtml(opts.okText || "确定")}</button>`}
            </div>
        </div>`;
        root.appendChild(overlay);

        function close(result) {
            document.removeEventListener("keydown", onKey);
            overlay.classList.remove("is-open");
            window.setTimeout(function () {
                if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            }, 180);
            resolve(result);
        }
        function onKey(e) {
            if (e.key === "Escape") close(null);
        }
        overlay.addEventListener("click", function (e) {
            const target = e.target;
            if (target === overlay) return close(null);
            const btn = target.closest ? target.closest("[data-modal]") : null;
            if (btn) {
                const action = btn.getAttribute("data-modal");
                if (action === "cancel") return close(null);
                if (action === "ok") {
                    const input = overlay.querySelector("[data-modal-input]");
                    if (input) {
                        if (opts.requireValue && !input.value.trim()) {
                            input.focus();
                            input.classList.add("is-invalid");
                            return;
                        }
                        return close(input.value.trim());
                    }
                    return close(true);
                }
            }
        });
        document.addEventListener("keydown", onKey);
        window.requestAnimationFrame(function () {
            overlay.classList.add("is-open");
            const focusEl = overlay.querySelector("[data-modal-input], [data-modal='ok']");
            if (focusEl) {
                focusEl.focus();
                if (focusEl.select) focusEl.select();
            }
        });
    });
}

export function confirmDialog(options) {
    const opts = options || {};
    return openModal(
        `<h3 class="modal-title">${escapeHtml(opts.title || "请确认")}</h3>
         <div class="modal-text">${opts.html || escapeHtml(opts.message || "")}</div>`,
        { okText: opts.okText || "确定", cancelText: opts.cancelText || "取消", danger: !!opts.danger }
    ).then((r) => r === true);
}

export function alertDialog(options) {
    const opts = options || {};
    return openModal(
        `<h3 class="modal-title">${escapeHtml(opts.title || "提示")}</h3>
         <div class="modal-text">${opts.html || escapeHtml(opts.message || "")}</div>`,
        { okText: opts.okText || "知道了", cancelText: null }
    );
}

export function promptDialog(options) {
    const opts = options || {};
    const value = opts.value || "";
    return openModal(
        `<h3 class="modal-title">${escapeHtml(opts.title || "请输入")}</h3>
         ${opts.message ? `<div class="modal-text">${escapeHtml(opts.message)}</div>` : ""}
         <input class="modal-input" data-modal-input type="text" value="${escapeHtml(value)}" placeholder="${escapeHtml(
             opts.placeholder || ""
         )}" maxlength="${opts.maxLength || 200}">`,
        { okText: opts.okText || "确定", cancelText: opts.cancelText || "取消", requireValue: true }
    );
}
