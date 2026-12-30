import assert from "node:assert/strict";
import { evaluate } from "./harness.mjs";

export async function downloadJson(client, prefix, selector = "#export") {
    await client.send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Shanghai" });
    try {
        const file = await evaluate(client, `(${captureDownload})(${JSON.stringify(selector)})`);
        assert.equal(file.name, prefix + "-2027-01-01.json");
        assert.match(file.type, /^application\/json/);
        assert.equal(file.attached, false);
        return file.text;
    } finally {
        await client.send("Emulation.setTimezoneOverride", { timezoneId: "" });
    }
}

// These functions run in the browser via Runtime.evaluate. Keep them self-contained.
async function captureDownload(selector) {
    let link, response;
    function capture(event) {
        if (!event.target.matches("a[download]")) return;
        event.preventDefault();
        link = event.target;
        // Start reading before the download helper revokes the temporary URL.
        response = fetch(link.href);
    }
    // Shanghai has just crossed into the new year while UTC is still on December 31.
    const RealDate = Date;
    const instant = RealDate.parse("2026-12-31T16:05:00Z");
    document.addEventListener("click", capture);
    try {
        window.Date = class extends RealDate {
            constructor(...args) { super(...(args.length ? args : [instant])); }
            static now() { return instant; }
        };
        document.querySelector(selector).click();
    } finally {
        window.Date = RealDate;
        document.removeEventListener("click", capture);
    }
    if (!link) throw new Error(`Missing download from ${selector}`);
    const file = await response;
    return { name: link.download, attached: link.isConnected, type: file.headers.get("content-type"), text: await file.text() };
}

export async function importOffers(state, name) {
    const input = document.querySelector("#importOffersInput");
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(state)], name, { type: "application/json" }));
    input.files = transfer.files;
    const originalConfirm = window.confirm;
    window.confirm = () => true;
    try {
        input.dispatchEvent(new Event("change", { bubbles: true }));
        // Both success and failure clear the input when the async import completes.
        while (input.files.length) await new Promise(resolve => requestAnimationFrame(resolve));
        return document.querySelector("#saveStatus").textContent.trim();
    } finally {
        window.confirm = originalConfirm;
    }
}
