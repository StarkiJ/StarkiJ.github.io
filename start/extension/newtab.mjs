import { readTarget, resolveTarget } from "./target.mjs";

try {
    const url = await resolveTarget(await readTarget());
    if (url.protocol === "file:") {
        // Target this tab even if another one became active during the storage lookup.
        const { id } = await chrome.tabs.getCurrent();
        await chrome.tabs.update(id, { url: url.href });
    } else {
        location.replace(url.href);
    }
} catch {
    location.replace("options.html#failed");
}
