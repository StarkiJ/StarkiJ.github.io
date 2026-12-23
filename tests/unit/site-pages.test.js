const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

test("site discovery separates public entries, independent games and local files", async () => {
    const { workspace, isSitePage, isOwnedPage, isLocalFile, publicUrl } = await import("../../scripts/lib/site.mjs");
    for (const name of ["docs/Interview/demo.html", "tools/family-atlas/data/local/index.html",
        "tools/offer-compare/data/private.json", "notes/index.html", "content/notes/a.js", "StarkiJ.notes/index.html"]) {
        assert.ok(isLocalFile(name), name);
        assert.equal(isSitePage(path.join(workspace, name)), false);
    }
    assert.equal(isLocalFile("tools/family-atlas/data/README.md"), false);
    for (const name of ["scripts/example.html", "tests/example.html", "games/demo/test.html"]) {
        assert.equal(isSitePage(path.join(workspace, name)), false);
    }
    assert.ok(isOwnedPage(path.join(workspace, "index.html")));
    assert.ok(isOwnedPage(path.join(workspace, "tools/demo/index.html")));
    const game = path.join(workspace, "games/missile-game/index.html");
    assert.ok(isSitePage(game));
    assert.equal(isOwnedPage(game), false);
    assert.ok(publicUrl(game, []).endsWith("/games/missile-game/index.html"));
    assert.equal(publicUrl(path.join(workspace, "404.html"), []), null);
});

test("robots metadata is independent of attribute order, casing and comments", async () => {
    const { workspace, publicUrl, content } = await import("../../scripts/lib/site.mjs");
    const { parseHtml } = await import("../../scripts/lib/html.mjs");
    const url = html => publicUrl(path.join(workspace, "index.html"), parseHtml(html).nodes);
    assert.equal(url('<meta content="follow, NOINDEX" name="Robots">'), null);
    assert.equal(url('<!-- <meta name="robots" content="noindex"> -->'), content.origin + "/index.html");
});
