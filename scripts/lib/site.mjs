import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const workspace = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
export const content = JSON.parse(await readFile(new URL("../../site-content.json", import.meta.url), "utf8"));
const standalonePages = ["start/", "games/missile-game/", "games/t-rex-runner/", "games/cyber-woodenfish/"];

export function relative(file) { return path.relative(workspace, file).split(path.sep).join("/"); }
export function isSitePage(file) {
    return /^(?:index|404|start\/index|(?:tools|games)\/[^/]+\/index)\.html$/.test(relative(file));
}

export function isOwnedPage(file) {
    const name = relative(file);
    return isSitePage(file) && name !== "404.html" && !standalonePages.some(prefix => name.startsWith(prefix));
}

export function publicUrl(file, nodes) {
    if (!isSitePage(file) || relative(file) === "404.html") return null;
    const hidden = nodes.some(({ tag, attributes }) => tag === "meta" &&
        attributes.name?.toLowerCase() === "robots" && /\bnoindex\b/i.test(attributes.content));
    return hidden ? null : content.origin + "/" + relative(file);
}

export function escapeHtml(value) {
    return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
export function escapeAttribute(value) { return escapeHtml(value).replaceAll('"', "&quot;"); }

// Keep local material out of both site generation and repository checks.
const dataFolders = ["start/data/", "tools/family-atlas/data/", "tools/offer-compare/data/"];

export function isLocalFile(name) {
    if (name === "tools/offer-compare/data/examples.json") return false;
    return /^(?:notes|content\/notes|StarkiJ\.notes|docs\/Interview)(?:\/|$)/.test(name) ||
        dataFolders.some(folder => name.startsWith(folder) && name !== folder + "README.md");
}

export async function walk(directory = workspace) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        if ([".git", "node_modules"].includes(entry.name)) continue;
        const file = path.join(directory, entry.name);
        if (isLocalFile(relative(file))) continue;
        if (entry.isDirectory()) files.push(...await walk(file));
        else if (entry.isFile()) files.push(file);
    }
    return files.sort();
}
