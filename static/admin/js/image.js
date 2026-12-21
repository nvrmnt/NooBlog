/**
 * 图片处理：读取、等比缩放压缩、生成文件名
 */

import { CONFIG } from "./config.js";
import { pad2 } from "./frontmatter.js";

const EXT_BY_TYPE = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
    "image/avif": "avif",
};

function loadImage(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("图片解码失败"));
        img.src = url;
    });
}

export function randomId(len) {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    const bytes = new Uint8Array(len || 6);
    crypto.getRandomValues(bytes);
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length];
    return out;
}

/** 生成形如 images/20261221-1830-a1b2.jpg 的路径 */
export function buildImagePath(ext) {
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    const stamp =
        `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}-` +
        `${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}`;
    return `images/${stamp}-${randomId(4)}.${ext}`;
}

/**
 * 处理用户选择的图片文件：
 * - GIF / SVG 保持原样
 * - 尺寸超过 maxSide 或体积超过阈值时，用 canvas 等比缩放并压缩
 * @param {File} file
 * @returns {Promise<{blob: Blob, ext: string, width: number, height: number, compressed: boolean}>}
 */
export async function processImage(file) {
    const cfg = CONFIG.image;
    if (!file.type || !file.type.startsWith("image/")) {
        throw new Error("只能上传图片文件");
    }
    if (file.size > cfg.maxSize) {
        throw new Error(`图片「${file.name}」超过 ${Math.round(cfg.maxSize / 1048576)}MB，请压缩后再上传`);
    }

    const ext = EXT_BY_TYPE[file.type] || "jpg";
    if (file.type === "image/gif" || file.type === "image/svg+xml") {
        return { blob: file, ext, width: 0, height: 0, compressed: false };
    }

    const objectUrl = URL.createObjectURL(file);
    let img;
    try {
        img = await loadImage(objectUrl);
    } catch (e) {
        URL.revokeObjectURL(objectUrl);
        throw new Error(`无法读取图片「${file.name}」`);
    }

    const width = img.naturalWidth || 0;
    const height = img.naturalHeight || 0;
    const needResize = Math.max(width, height) > cfg.maxSide;
    const needCompress = file.size > cfg.compressThreshold;

    if (!needResize && !needCompress) {
        URL.revokeObjectURL(objectUrl);
        return { blob: file, ext, width, height, compressed: false };
    }

    const scale = Math.min(1, cfg.maxSide / Math.max(width, height));
    const outW = Math.max(1, Math.round(width * scale));
    const outH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const keepPng = file.type === "image/png";
    if (!keepPng) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, outW, outH);
    }
    ctx.drawImage(img, 0, 0, outW, outH);
    URL.revokeObjectURL(objectUrl);

    const outType = keepPng ? "image/png" : "image/jpeg";
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, outType, cfg.jpegQuality));
    if (!blob) {
        return { blob: file, ext, width, height, compressed: false };
    }
    // 压缩后反而更大时保留原图（仅缩放尺寸时可能发生）
    if (blob.size >= file.size && !needResize) {
        return { blob: file, ext, width, height, compressed: false };
    }
    return { blob, ext: keepPng ? "png" : "jpg", width: outW, height: outH, compressed: true };
}
