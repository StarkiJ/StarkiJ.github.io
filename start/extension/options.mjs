import { defaultTarget, readTarget, resolveTarget } from "./target.mjs";

const form = document.querySelector("form");
const input = form.elements.target;
const status = document.getElementById("status");

function notify(message, error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
}

async function apply(save) {
    const target = input.value.trim();
    try {
        const url = await resolveTarget(target);
        if (save) {
            await chrome.storage.local.set({ target });
            notify("已保存，下次新建标签页时生效。");
        } else {
            await chrome.tabs.create({ url: url.href });
        }
    } catch (error) {
        notify(error.message, true);
    }
}

form.onsubmit = event => {
    event.preventDefault();
    apply(true);
};
document.getElementById("test").onclick = () => apply(false);
document.getElementById("reset").onclick = () => {
    input.value = defaultTarget;
    notify("已填入默认地址，点击「保存」生效。");
};
input.oninput = () => notify("");

try {
    input.value = await readTarget();
    input.disabled = false;
    if (location.hash === "#failed") {
        notify("无法打开目标，请检查地址和本地文件访问权限。", true);
    }
} catch {
    form.replaceChildren(status);
    notify("请从浏览器的扩展菜单打开设置。", true);
}
