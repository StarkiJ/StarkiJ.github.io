// These functions run in the browser via Runtime.evaluate. Keep them self-contained.
export async function captureDownload(selector) {
    let link, response;
    function capture(event) {
        if (!event.target.matches("a[download]")) return;
        event.preventDefault();
        link = event.target;
        // Start reading before the download helper revokes the temporary URL.
        response = fetch(link.href);
    }
    document.addEventListener("click", capture);
    try {
        document.querySelector(selector).click();
        if (!link) throw new Error(`Missing download from ${selector}`);
        const file = await response;
        return { name: link.download, attached: link.isConnected, type: file.headers.get("content-type"), text: await file.text() };
    } finally {
        document.removeEventListener("click", capture);
    }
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
