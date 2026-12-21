/**
 * GitHub REST API 客户端（仅使用浏览器可直接调用的接口，api.github.com 支持跨域）
 * - 读取：Git Trees / Contents / Commits
 * - 写入：Git Data API（blob → tree → commit → 更新 ref），一次提交可原子地完成多文件新增/修改/删除
 */

import { CONFIG } from "./config.js";
import { utf8ToBase64 } from "./crypto.js";

export class GitHubError extends Error {
    constructor(message, status, detail) {
        super(message);
        this.name = "GitHubError";
        this.status = status || 0;
        this.detail = detail || null;
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function encodePath(path) {
    return String(path)
        .split("/")
        .map((seg) => encodeURIComponent(seg))
        .join("/");
}

export class GitHubClient {
    constructor(token) {
        this.owner = CONFIG.owner;
        this.repo = CONFIG.repo;
        this.branch = CONFIG.branch;
        this.token = token;
    }

    get repoUrl() {
        return `/repos/${this.owner}/${this.repo}`;
    }

    async request(path, { method = "GET", body, accept = "application/vnd.github+json", raw = false } = {}) {
        const headers = {
            Authorization: `Bearer ${this.token}`,
            Accept: accept,
            "X-GitHub-Api-Version": "2022-11-28",
        };
        if (body !== undefined) headers["Content-Type"] = "application/json";

        let res;
        try {
            res = await fetch(`https://api.github.com${path}`, {
                method,
                headers,
                body: body !== undefined ? JSON.stringify(body) : undefined,
                cache: "no-store",
            });
        } catch (e) {
            throw new GitHubError("网络请求失败，请检查网络连接后重试", 0, e);
        }

        if (!res.ok) {
            let detail = null;
            let message = `请求失败（${res.status}）`;
            try {
                detail = await res.json();
                if (detail && detail.message) message = detail.message;
            } catch (e) {
                /* ignore */
            }
            if (res.status === 401) {
                message = "GitHub Token 无效或已过期，请重新配置";
            } else if (res.status === 403) {
                const remaining = res.headers.get("x-ratelimit-remaining");
                if (remaining === "0") {
                    message = "GitHub API 请求次数已达上限，请稍后再试";
                } else {
                    message = "没有权限执行该操作，请检查 Token 是否拥有本仓库的 Contents 读写权限";
                }
            } else if (res.status === 404) {
                message = "找不到仓库或文件，请检查仓库名称与 Token 的访问范围";
            } else if (res.status === 409 || res.status === 422) {
                message = "远程仓库刚刚有新的提交，请重试";
            }
            throw new GitHubError(message, res.status, detail);
        }

        if (raw) return res.text();
        if (res.status === 204) return null;
        return res.json();
    }

    /** 校验 Token 是否可用，并返回仓库信息 */
    async verifyRepo() {
        const info = await this.request(this.repoUrl);
        if (!info || !info.permissions || !info.permissions.push) {
            throw new GitHubError("该 Token 没有本仓库的写入权限，请把 Contents 设为 Read and write", 403);
        }
        return info;
    }

    async getViewer() {
        try {
            const user = await this.request("/user");
            return user && user.login ? user.login : "";
        } catch (e) {
            return "";
        }
    }

    async getHead() {
        const ref = await this.request(`${this.repoUrl}/git/ref/heads/${encodeURIComponent(this.branch)}`);
        const headSha = ref.object.sha;
        const commit = await this.request(`${this.repoUrl}/git/commits/${headSha}`);
        return { headSha, treeSha: commit.tree.sha };
    }

    async getTree(treeSha) {
        const res = await this.request(`${this.repoUrl}/git/trees/${treeSha}?recursive=1`);
        return res.tree || [];
    }

    /** 读取指定提交下的文本文件内容 */
    async getTextFile(path, ref) {
        const url = `${this.repoUrl}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`;
        return this.request(url, { accept: "application/vnd.github.raw+json", raw: true });
    }

    /** 获取某个提交触发的构建工作流状态（没有 Actions 读取权限时返回 null） */
    async getWorkflowRun(sha) {
        try {
            const res = await this.request(
                `${this.repoUrl}/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=5`
            );
            const runs = (res && res.workflow_runs) || [];
            if (!runs.length) return null;
            runs.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
            return runs[0];
        } catch (e) {
            return null;
        }
    }

    /**
     * 原子提交一组文件变更
     * @param {string} message 提交说明
     * @param {Array<{path: string, content?: string, base64?: string, delete?: boolean}>} changes
     * @returns {Promise<{sha: string, url: string}>}
     */
    async commit(message, changes) {
        if (!changes.length) throw new Error("没有需要提交的改动");

        let lastError = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            const { headSha, treeSha } = await this.getHead();

            const tree = [];
            for (const ch of changes) {
                if (ch.delete) {
                    tree.push({ path: ch.path, mode: "100644", type: "blob", sha: null });
                    continue;
                }
                const base64 = ch.base64 !== undefined ? ch.base64 : utf8ToBase64(ch.content || "");
                const blob = await this.request(`${this.repoUrl}/git/blobs`, {
                    method: "POST",
                    body: { content: base64, encoding: "base64" },
                });
                tree.push({ path: ch.path, mode: "100644", type: "blob", sha: blob.sha });
            }

            const newTree = await this.request(`${this.repoUrl}/git/trees`, {
                method: "POST",
                body: { base_tree: treeSha, tree },
            });

            const newCommit = await this.request(`${this.repoUrl}/git/commits`, {
                method: "POST",
                body: { message, tree: newTree.sha, parents: [headSha] },
            });

            try {
                await this.request(`${this.repoUrl}/git/refs/heads/${encodeURIComponent(this.branch)}`, {
                    method: "PATCH",
                    body: { sha: newCommit.sha, force: false },
                });
                return {
                    sha: newCommit.sha,
                    url: `https://github.com/${this.owner}/${this.repo}/commit/${newCommit.sha}`,
                };
            } catch (e) {
                lastError = e;
                if (e instanceof GitHubError && (e.status === 409 || e.status === 422)) {
                    await sleep(900 + Math.random() * 800);
                    continue;
                }
                throw e;
            }
        }
        throw lastError || new Error("提交失败，请稍后重试");
    }
}

/** 用有限并发执行异步任务，保持顺序返回结果 */
export async function mapLimit(items, limit, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    async function run() {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await worker(items[index], index);
        }
    }
    const runners = [];
    for (let i = 0; i < Math.min(limit, items.length); i++) runners.push(run());
    await Promise.all(runners);
    return results;
}
