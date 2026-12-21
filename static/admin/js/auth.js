/**
 * 登录会话与 GitHub Token 的本地存储
 *
 * 安全模型说明（重要）：
 * - 写作台是纯静态页面，管理员密码只用于保护写作台界面，避免他人随手打开。
 * - 真正决定「能否发布文章」的是 GitHub Fine-grained PAT（仅授权本仓库 Contents 读写），
 *   没有 Token 的人即使绕过界面也无法写入仓库。
 * - 登录状态与 Token 都只保存在当前浏览器。
 */

import { CONFIG } from "./config.js";
import { pbkdf2, constantTimeEqual, randomHex } from "./crypto.js";

const S = CONFIG.storage;

function readSession(store) {
    try {
        const raw = store.getItem(S.session);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || typeof data.exp !== "number" || data.exp < Date.now()) {
            store.removeItem(S.session);
            return null;
        }
        return data;
    } catch (e) {
        return null;
    }
}

export function getSession() {
    return readSession(sessionStorage) || readSession(localStorage);
}

export function isLoggedIn() {
    return !!getSession();
}

/**
 * 校验账号密码，成功后写入会话
 * @returns {Promise<{ok: boolean, message?: string}>}
 */
export async function login(username, password, remember) {
    const inputUser = String(username || "").trim();
    const inputPass = String(password || "");

    if (!inputUser || !inputPass) {
        return { ok: false, message: "请输入账号和密码" };
    }
    if (inputUser !== CONFIG.auth.username) {
        return { ok: false, message: "账号或密码不正确" };
    }

    let derived;
    try {
        derived = await pbkdf2(inputPass, CONFIG.auth.salt, CONFIG.auth.iterations);
    } catch (e) {
        return { ok: false, message: "当前环境不支持加密校验，请通过 https 或 localhost 访问" };
    }

    if (!constantTimeEqual(derived, CONFIG.auth.passwordHash)) {
        return { ok: false, message: "账号或密码不正确" };
    }

    const session = {
        u: CONFIG.auth.username,
        token: randomHex(16),
        exp: Date.now() + CONFIG.sessionTTL,
        remember: !!remember,
    };
    clearSession();
    try {
        (remember ? localStorage : sessionStorage).setItem(S.session, JSON.stringify(session));
    } catch (e) {
        return { ok: false, message: "浏览器禁用了本地存储，无法保持登录状态" };
    }
    return { ok: true };
}

export function clearSession() {
    try {
        sessionStorage.removeItem(S.session);
        localStorage.removeItem(S.session);
    } catch (e) {
        /* ignore */
    }
}

/* ---------------- GitHub Token ---------------- */

export function getToken() {
    try {
        return sessionStorage.getItem(S.token) || localStorage.getItem(S.token) || "";
    } catch (e) {
        return "";
    }
}

export function getTokenMemory() {
    try {
        return localStorage.getItem(S.token) ? "local" : sessionStorage.getItem(S.token) ? "session" : "none";
    } catch (e) {
        return "none";
    }
}

export function setToken(token, remember) {
    try {
        localStorage.removeItem(S.token);
        sessionStorage.removeItem(S.token);
        (remember ? localStorage : sessionStorage).setItem(S.token, token);
        return true;
    } catch (e) {
        return false;
    }
}

export function clearToken() {
    try {
        localStorage.removeItem(S.token);
        sessionStorage.removeItem(S.token);
    } catch (e) {
        /* ignore */
    }
}
