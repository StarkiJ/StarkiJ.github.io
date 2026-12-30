(function (root, factory) {
    "use strict";

    var api = factory();

    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.OfferCompareData = api;
    }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const EXAMPLE_URL = "./data/examples.json";

    async function fetchExample(fetcher, signal) {
        const response = await fetcher(EXAMPLE_URL, { cache: "no-store", signal });
        if (!response.ok) throw new Error("读取示例失败（HTTP " + response.status + "）");
        const data = await response.json();
        if (!Array.isArray(data?.offers)) throw new Error("示例缺少 offers 数组");
        return data;
    }

    async function loadSeedState(core, options = {}) {
        const fetcher = options.fetch || globalThis.fetch;
        const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 8000;
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        let timer;
        try {
            if (!fetcher) throw new Error("当前环境不支持读取 JSON 数据文件。");
            // Bound both the request and the response body.
            const timeout = new Promise((_, reject) => {
                timer = setTimeout(() => {
                    reject(new Error("读取示例超时，请检查网络连接。"));
                    controller?.abort();
                }, timeoutMs);
            });
            const data = await Promise.race([fetchExample(fetcher, controller?.signal), timeout]);
            const parsed = core.parseState(data);
            if (parsed.validation.errors.length) throw new Error(parsed.validation.errors[0].message);
            return {
                state: parsed.state,
                source: { kind: "example", label: "脱敏示例", file: EXAMPLE_URL },
                warnings: []
            };
        } catch (error) {
            return {
                state: core.createDefaultState(),
                source: { kind: "empty", label: "空白数据", file: "" },
                warnings: ["脱敏示例未载入：" + (error?.message || String(error))]
            };
        } finally {
            clearTimeout(timer);
        }
    }

    return { loadSeedState };
}));
