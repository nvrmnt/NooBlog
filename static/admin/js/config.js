/**
 * 写作台配置
 * ------------------------------------------------------------
 * 修改仓库、站点地址或管理员密码后保存即可，无需构建。
 * 密码不以明文保存：这里存的是 PBKDF2-SHA256 派生值。
 * 如需更换密码：打开写作台页面，在浏览器控制台执行
 *   await NooBlogStudio.hashPassword("你的新密码")
 * 把返回的 base64 字符串填到下面的 passwordHash 即可。
 */

export const CONFIG = {
    // GitHub 仓库（写作台通过 GitHub API 把文章提交到该仓库）
    owner: "nvrmnt",
    repo: "hugo-main",
    branch: "main",

    // 内容目录（与 hugo.yaml 中的配置保持一致）
    postsDir: "content/post",
    pagesDir: "content/page",

    // 博客线上地址（用于「查看文章」与预览链接）
    siteUrl: "https://nvrmnt.github.io/hugo-main/",

    // 管理员账号（单用户）
    auth: {
        username: "admin",
        // 管理员密码的 PBKDF2-SHA256 派生值（不保存明文）
        salt: "nooblog::studio::admin::v1",
        iterations: 150000,
        passwordHash: "+iBvUlxBtD+noRUMFdhSmsw7q2vsQHF1djKaz8Ws93I=",
    },

    // 浏览器本地存储键名
    storage: {
        session: "nooblog_studio_session",
        token: "nooblog_studio_token",
        theme: "nooblog_studio_theme",
        postsCache: "nooblog_studio_posts_cache_v1",
        autosavePrefix: "nooblog_studio_autosave_",
    },

    // 登录有效期（毫秒）：60 天免登录
    sessionTTL: 60 * 24 * 60 * 60 * 1000,

    // 图片上传前压缩的最长边与大小阈值
    image: {
        maxSide: 1920,
        compressThreshold: 450 * 1024, // 超过 450KB 或尺寸超限时压缩
        jpegQuality: 0.86,
        maxSize: 20 * 1024 * 1024, // 单张图片上限 20MB
    },

    // 站内图片链接前缀（预览时把 /p/ 等站内绝对路径补齐到站点子路径）
    basePath: "/hugo-main/",
};
