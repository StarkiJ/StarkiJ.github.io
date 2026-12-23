"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const core = require("../../tools/offer-compare/js/core.js");
const { normalizedState } = require("../helpers/offer-compare.js");
const dataLoader = require("../../tools/offer-compare/js/data.js");
const PRIVATE_URL = "./data/private.json";
const EXAMPLE_URL = "./data/examples.json";

var coreStub = {
    createDefaultState: function (state) {
        return state || { version: 2, settings: {}, offers: [] };
    },
    parseState: function (state) {
        return {
            state: state,
            validation: {
                errors: !state || state.version !== 2
                    ? [{ message: "仅支持明确标注的版本 v2" }]
                    : []
            }
        };
    }
};

function response(status, value) {
    return {
        ok: status >= 200 && status < 300,
        status: status,
        json: async function () {
            return value;
        }
    };
}

test("exposes the seed loader", () => {
    assert.deepStrictEqual(
        Object.keys(dataLoader),
        ["loadSeedState"],
        "数据模块只应公开加载入口"
    );
});

test("uses a valid private seed without fetching examples", async () => {
    var privateRequests = [];
    var privateResult = await dataLoader.loadSeedState(coreStub, {
        fetch: async function (url) {
            privateRequests.push(url);
            return response(200, { version: 2, offers: [] });
        }
    });

    assert.deepStrictEqual(
        privateRequests,
        [PRIVATE_URL],
        "私有文件成功时不应请求其他种子文件"
    );
    assert.strictEqual(privateResult.source.kind, "private");
});

test("falls back to the example if the local seed is missing", async () => {
    var fallbackRequests = [];
    var fallbackResult = await dataLoader.loadSeedState(coreStub, {
        fetch: async function (url) {
            fallbackRequests.push(url);
            if (url === PRIVATE_URL) {
                return response(404, null);
            }
            return response(200, { version: 2, offers: [] });
        }
    });

    assert.deepStrictEqual(
        fallbackRequests,
        [PRIVATE_URL, EXAMPLE_URL],
        "应只按稳定私有文件、脱敏示例的顺序请求"
    );
    assert.strictEqual(fallbackResult.source.kind, "example");
});

test("aborts a stalled private request and falls back", async () => {
    var privateSignal;
    var timedOutPrivate = await dataLoader.loadSeedState(coreStub, {
        timeoutMs: 10,
        fetch: function (url, options) {
            if (url === PRIVATE_URL) {
                privateSignal = options.signal;
                return new Promise(function () {});
            }
            return response(200, { version: 2, offers: [] });
        }
    });
    assert.strictEqual(timedOutPrivate.source.kind, "example");
    assert.strictEqual(privateSignal.aborted, true);
    assert.match(timedOutPrivate.warnings[0], /私有数据未载入：.*超时/);
});

test("bounds stalled response bodies and reports both failures", async () => {
    var bodySignals = [];
    var timedOutBodies = await dataLoader.loadSeedState(coreStub, {
        timeoutMs: 10,
        fetch: function (_, options) {
            bodySignals.push(options.signal);
            return { ok: true, json: function () { return new Promise(function () {}); } };
        }
    });
    assert.strictEqual(timedOutBodies.source.kind, "empty");
    assert.strictEqual(timedOutBodies.warnings.length, 2);
    assert.ok(timedOutBodies.warnings.every(function (warning) { return /超时/.test(warning); }));
    assert.ok(bodySignals.every(function (signal) { return signal.aborted; }));
});

test("falls back on incompatible versions and reports the cause", async () => {
    var invalidPrivateRequests = [];
    var invalidPrivateResult = await dataLoader.loadSeedState(coreStub, {
        fetch: async function (url) {
            invalidPrivateRequests.push(url);
            return url === PRIVATE_URL
                ? response(200, { version: 1, offers: [] })
                : response(200, { version: 2, offers: [] });
        }
    });

    assert.deepStrictEqual(
        invalidPrivateRequests,
        [PRIVATE_URL, EXAMPLE_URL],
        "版本不兼容的私有数据应回退到脱敏示例"
    );
    assert.strictEqual(invalidPrivateResult.source.kind, "example");
    assert.match(
        invalidPrivateResult.warnings[0],
        /私有数据未载入：.*仅支持明确标注的版本 v2/,
        "回退信息应保留版本不兼容原因"
    );
    assert.strictEqual(
        Object.prototype.hasOwnProperty.call(dataLoader, "exportUrlFor"),
        false,
        "数据加载器不应再暴露年度导出 URL"
    );
});

test("keeps the public example canonical, idempotent and compact", () => {
    var fileName = "examples.json";
    const filePath = require.resolve("../../tools/offer-compare/data/examples.json");
    var source = fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
    var parsed = JSON.parse(source);
    var normalized = normalizedState(parsed);
    assert.deepStrictEqual(parsed, normalized, "examples.json 应采用完整规范化结构");
    assert.deepStrictEqual(normalizedState(normalized), normalized, "规范化后应保持幂等");
    var expectedDayKeys = ["end", "start", "week", "weekday"];
    var expectedDayCount = 0;
    var compactDayLineCount = 0;
    var insideDays = false;

    assert.strictEqual(
        source,
        core.stringifyState(parsed),
        fileName + " 应与页面导出的规范化 JSON 排版完全一致"
    );

    parsed.offers.forEach(function (offer, offerIndex) {
        offer.schedule.days.forEach(function (day, dayIndex) {
            expectedDayCount += 1;
            assert.deepStrictEqual(
                Object.keys(day).sort(),
                expectedDayKeys,
                fileName + " 的 offers[" + offerIndex + "].schedule.days[" +
                    dayIndex + "] 只能包含 week、weekday、start、end"
            );
        });
    });

    source.split("\n").forEach(function (line, lineIndex) {
        if (!insideDays && /"days"\s*:\s*\[\s*$/.test(line)) {
            insideDays = true;
            return;
        }
        if (!insideDays) {
            return;
        }
        if (/^\s*\]\s*,?\s*$/.test(line)) {
            insideDays = false;
            return;
        }
        if (!line.trim()) {
            return;
        }
        assert.ok(
            /^\s*\{.*\}\s*,?\s*$/.test(line),
            fileName + " 第 " + (lineIndex + 1) +
                " 行附近的 schedule.days 条目应完整放在单行"
        );
        compactDayLineCount += 1;
    });

    assert.strictEqual(insideDays, false, fileName + " 的 schedule.days 数组应正确闭合");
    assert.strictEqual(
        compactDayLineCount,
        expectedDayCount,
        fileName + " 的每个 schedule.days 条目都应采用单行排版"
    );
});
