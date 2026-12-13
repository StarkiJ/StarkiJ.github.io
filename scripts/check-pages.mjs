import { readFile } from "node:fs/promises";
import { content, walk, relative, isOwnedPage } from "./lib/site.mjs";
import { parseHtml } from "./lib/html.mjs";

const files = await walk();
const failures = [];
let pageCount = 0;
if (content.categories || content.featured || content.navigation.some(link => link.id === "notes")) {
    failures.push("site-content.json: keep the local catalog and featured notes out of public metadata");
}
for (const file of files.filter(isOwnedPage)) {
    const fail = message => failures.push(`${relative(file)}: ${message}`);
    const { nodes, errors } = parseHtml(await readFile(file, "utf8"));
    errors.forEach(fail);
    pageCount++;
    const ids = new Set();
    for (const node of nodes) {
        const id = node.attributes.id;
        if (id && ids.has(id)) fail(`Duplicate id: ${id}`);
        if (id) ids.add(id);
    }
    if (nodes.filter(node => node.tag === "h1").length !== 1) fail("Expected exactly one h1");
    if (ids.has("notes") || ids.has("note-search-data") || ids.has("note-catalog")) {
        fail("Local notes must not be embedded in public pages");
    }
    for (const node of nodes) {
        for (const attribute of ["aria-labelledby", "aria-describedby", "aria-controls", "for"]) {
            // Only <label for> is an ID reference; other elements may use 'for' differently.
            if (attribute === "for" && node.tag !== "label") continue;
            for (const id of (node.attributes[attribute] || "").split(/\s+/).filter(Boolean)) {
                if (!ids.has(id)) fail(`${attribute} references missing id: ${id}`);
            }
        }
    }
    const scripts = nodes.filter(node => node.tag === "script" &&
        node.attributes.src?.split("?")[0].endsWith("/site-navigation.js"));
    if (scripts.length !== 1) fail("Expected one shared navigation script");
}
if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
} else {
    console.log(`Page checks passed: ${pageCount} owned pages`);
}
