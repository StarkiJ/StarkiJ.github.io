import { evaluate, waitFor } from "./harness.mjs";

export function offerPage(client) {
    const read = expression => evaluate(client, expression);
    const click = selector => read(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const set = (selector, value, event = "input") => read(`(() => {
        const input = document.querySelector(${JSON.stringify(selector)});
        input.value = ${JSON.stringify(value)};
        input.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
    })()`);
    const change = (selector, value) => set(selector, value, "change");
    const storage = `localStorage.getItem('starki.offerCompare.v2')`;
    const stored = () => read(storage);
    const order = () => read(`[...document.querySelectorAll('#comparisonTableBody tr[data-offer-id]')].map(row => row.dataset.offerId)`);

    async function saveSetting(selector, value, field, expected) {
        await set(selector, value);
        await waitFor(client, `JSON.parse(${storage})?.settings.${field} === ${expected}`, `${field} was not saved`);
        return stored();
    }
    const saveExample = () => saveSetting("#socialSecurityRate", "11", "socialInsuranceRate", 0.11);
    const reset = () => read(`(() => {
        const original = window.confirm;
        let prompt;
        window.confirm = message => { prompt = message; return true; };
        try { document.querySelector('#resetOffersButton').click(); }
        finally { window.confirm = original; }
        return prompt;
    })()`);

    async function key(key) {
        const windowsVirtualKeyCode = { Escape: 27, Enter: 13, ArrowDown: 40 }[key];
        for (const type of ["keyDown", "keyUp"]) {
            const text = type === "keyDown" && key === "Enter" ? "\r" : "";
            await client.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode, text });
        }
    }
    async function viewport(width = 1440, height = 1000, mobile = width <= 640) {
        await client.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
        await read("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    }
    async function checkWidths(check) {
        for (const width of [1440, 760, 390, 375, 320]) {
            await viewport(width, 844, width < 800);
            await check(width);
        }
        await viewport();
    }
    return { client, read, click, set, change, stored, order, saveSetting, saveExample, reset, key, viewport, checkWidths };
}
