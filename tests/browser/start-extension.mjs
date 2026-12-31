import assert from "node:assert/strict";
import core from "../../start/core.js";
import { delay, evaluate, startSiteBrowser, waitFor } from "./helpers/harness.mjs";

// Load the real unpacked extension into a new profile. The fixture and target are both local.
export async function checkStartExtension() {
    const browser = await startSiteBrowser("/start/", { startExtension: true });
    const { client, pageUrl, runtimeErrors } = browser;
    const js = expression => evaluate(client, expression);
    const navigate = url => client.send("Page.navigate", { url: new URL(url, pageUrl).href });
    const requests = [];
    try {
        const origin = new URL(pageUrl).origin;
        await navigate("/");
        await waitFor(client, "document.querySelector('.home-shell')", "Favicon fixture did not load");
        const profile = core.initialSettings();
        profile.layout.showNetwork = false;
        const missing = "https://missing.invalid";
        profile.sites = [{ address: origin + "/path?private=1" }, { address: missing }];
        await js(`localStorage.setItem("${core.storageKeys.settings}", JSON.stringify(${JSON.stringify(profile)}))`);

        let worker;
        for (let i = 0; i < 50 && !worker; i++) {
            const { targetInfos } = await client.send("Target.getTargets");
            worker = targetInfos.find(t => t.type === "service_worker" && t.url.endsWith("/icons.mjs"));
            if (!worker) await delay(100);
        }
        assert.ok(worker, "The new tab extension did not load");
        await navigate(new URL("options.html", worker.url));
        await waitFor(client, "document.querySelector('#target')?.value?.startsWith('https:')", "Missing options");
        await js(`document.querySelector('#target').value = ${JSON.stringify(pageUrl)};
            document.querySelector('form').requestSubmit();`);
        await waitFor(client, "document.querySelector('#status').textContent.includes('已保存')", "Target not saved");

        client.on("Fetch.requestPaused", async ({ requestId, request }) => {
            requests.push(request.url);
            await client.send("Fetch.fulfillRequest", {
                requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/plain" }],
                body: Buffer.from("no icon").toString("base64")
            });
        });
        await client.send("Fetch.enable", { patterns: [
            { urlPattern: "https://*/*" }, { urlPattern: origin + "/favicon*" },
            { urlPattern: origin + "/apple-touch*" }
        ] });
        await navigate(new URL("newtab.html", worker.url));
        await waitFor(client, `location.href === ${JSON.stringify(pageUrl)} &&
            window.StartCore && localStorage.getItem(StartCore.storageKeys.icon + "${missing}") &&
            document.querySelector(".site-link img")?.naturalWidth`, "Browser favicon lookup did not finish");
        const data = await js("document.querySelector('.site-link img').src");
        assert.match(data, /^data:image\/png;base64,/);
        assert.equal(await js("JSON.parse(localStorage.getItem(StartCore.storageKeys.icon + location.origin)).src"), data);
        assert.equal(await js("document.querySelectorAll('.site-link .icon')[1].textContent"), "M");
        assert.deepEqual(requests, core.iconUrls(missing), "Only an unknown icon should reach the network");
        assert.deepEqual(runtimeErrors, []);
    } finally {
        await browser.close();
    }
}
