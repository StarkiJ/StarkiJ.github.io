"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const core = require("../../tools/offer-compare/js/core.js");
const dataLoader = require("../../tools/offer-compare/js/data.js");

test("requests only the public example", async () => {
    const requests = [];
    const example = require("../../tools/offer-compare/data/examples.json");
    const result = await dataLoader.loadSeedState(core, {
        fetch: async url => {
            requests.push(url);
            return Response.json(example);
        }
    });
    assert.deepEqual(requests, ["./data/examples.json"]);
    assert.equal(result.source.kind, "example");
    assert.deepEqual(result.state, example);
    assert.deepEqual(result.warnings, []);
});

for (const stage of ["request", "response body"]) {
    test("aborts a stalled example " + stage + " and starts empty", async () => {
        let signal;
        const pending = new Promise(() => {});
        const result = await dataLoader.loadSeedState(core, {
            timeoutMs: 10,
            fetch: (_, options) => {
                signal = options.signal;
                return stage === "request" ? pending : { ok: true, json: () => pending };
            }
        });
        assert.ok(signal.aborted);
        assert.equal(result.source.kind, "empty");
        assert.deepEqual(result.state.offers, []);
        assert.match(result.warnings[0], /超时/);
    });
}

test("reports an incompatible example version and starts empty", async () => {
    const result = await dataLoader.loadSeedState(core, {
        fetch: async () => Response.json({ version: 1, offers: [] })
    });
    assert.equal(result.source.kind, "empty");
    assert.deepEqual(result.state.offers, []);
    assert.match(result.warnings[0], /状态版本 v1/);
});

test("the public example matches the canonical export format", () => {
    const file = require.resolve("../../tools/offer-compare/data/examples.json");
    const text = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
    assert.equal(core.stringifyState(JSON.parse(text)), text);
});
