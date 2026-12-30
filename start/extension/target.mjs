export const defaultTarget = "https://starkij.github.io/start/";

export async function readTarget() {
    const { target } = await chrome.storage.local.get({ target: defaultTarget });
    return target;
}

export function parseTarget(input) {
    const value = input.trim().replace(/^"(.+)"$/, "$1");
    if (!value) throw new Error("请填写网址或本地文件路径。");

    // Pasted paths are literal. A #, ? or % in a filename must not become URL syntax.
    if (/^[a-z]:[\\/]/i.test(value) || /^\/(?![\\/])/.test(value)) {
        const url = new URL("file:///");
        url.pathname = value.replaceAll("\\", "/").replaceAll("%", "%25");
        return url;
    }

    const url = URL.parse(value);
    if (!url) throw new Error("请填写完整网址或本地文件的绝对路径。");
    if (url.protocol === "file:") {
        if (url.host || url.pathname.startsWith("//") || !/^file:\//i.test(value)) {
            throw new Error("请选择本机文件，例如 file:///D:/start/index.html。");
        }
    } else if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
        throw new Error("请使用不含账号密码的 HTTP、HTTPS 网址或本地文件。");
    }
    return url;
}

export async function resolveTarget(input) {
    const url = parseTarget(input);
    if (url.protocol === "file:" && !await chrome.extension.isAllowedFileSchemeAccess()) {
        throw new Error("请在扩展详情中开启「允许访问文件网址」，再试一次。");
    }
    return url;
}
