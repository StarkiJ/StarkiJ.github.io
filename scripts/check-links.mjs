import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { workspace, walk, relative, isSitePage, publicUrl } from "./lib/site.mjs";
import { parseHtml } from "./lib/html.mjs";

const failures = [];
const documents = new Map();
let fragmentCount = 0;

async function documentFor(file) {
    if (!documents.has(file)) documents.set(file, parseHtml(await readFile(file, "utf8")));
    return documents.get(file);
}

function localTarget(sourceFile, reference) {
    const withoutFragment = reference.split("#", 1)[0].split("?", 1)[0];
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(withoutFragment)) {
        return null;
    }
    if (!withoutFragment) return sourceFile;

    let decoded;
    try {
        decoded = decodeURIComponent(withoutFragment);
    } catch {
        failures.push(`${relative(sourceFile)}: invalid URL encoding: ${reference}`);
        return null;
    }

    const target = decoded.startsWith("/")
        ? path.resolve(workspace, "." + decoded)
        : path.resolve(path.dirname(sourceFile), decoded);
    const workspacePrefix = workspace.endsWith(path.sep)
        ? workspace
        : workspace + path.sep;

    if (target !== workspace && !target.startsWith(workspacePrefix)) {
        failures.push(`${relative(sourceFile)}: path escapes workspace: ${reference}`);
        return null;
    }
    return target;
}

async function resolvedTarget(target) {
    try {
        const targetStats = await stat(target);
        if (targetStats.isDirectory()) {
            target = path.join(target, "index.html");
            await stat(target);
        }
        return target;
    } catch {
        return null;
    }
}

async function checkReferences(files) {
    for (const file of files) {
        const extension = path.extname(file).toLowerCase();
        if (![".html", ".css", ".svg"].includes(extension)) {
            continue;
        }
        const references = extension === ".css"
            ? [...(await readFile(file, "utf8")).matchAll(/url\(\s*["']?([^"'()]+?)["']?\s*\)/gi)].map(match => ["url", match[1]])
            : (await documentFor(file)).nodes.flatMap(node => Object.entries(node.attributes).filter(([key]) => ["href", "src", "xlink:href"].includes(key)));
        for (const [attribute, value] of references) {
            const reference = value.trim();
            if (!reference) continue;
            const target = localTarget(file, reference);
            const isHtmlDirectoryLink = extension === ".html" &&
                attribute === "href" &&
                /\/(?:[?#].*)?$/.test(reference);

            if (target && isHtmlDirectoryLink) {
                failures.push(
                    `${relative(file)}: use an explicit index.html link instead of ${reference}`
                );
            }
            if (!target) continue;
            const resolved = await resolvedTarget(target);
            if (!resolved) {
                failures.push(
                    `${relative(file)}: missing ${reference}`
                );
                continue;
            }
            if (!reference.includes("#") || !/\.(html|svg)$/i.test(resolved)) continue;
            let fragment;
            try { fragment = decodeURIComponent(reference.slice(reference.indexOf("#") + 1).split(":~:")[0]); }
            catch { failures.push(`${relative(file)}: invalid fragment encoding: ${reference}`); continue; }
            if (!fragment) continue;
            fragmentCount++;
            const { nodes } = await documentFor(resolved);
            if (!nodes.some(node => node.attributes.id === fragment || (node.tag === "a" && node.attributes.name === fragment))) {
                failures.push(`${relative(file)}: missing anchor ${reference}`);
            }
        }
    }
}

async function checkSitemap(files) {
    const sitemap = await readFile(path.join(workspace, "sitemap.xml"), "utf8");
    const sitemapUrls = new Set(
        [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
    );
    const publicPages = new Set();

    for (const file of files.filter(isSitePage)) {
        const { nodes } = await documentFor(file);
        const url = publicUrl(file, nodes);
        if (!url) continue;
        publicPages.add(url);
        const canonical = nodes.find(node => node.tag === "link" &&
            node.attributes.rel?.toLowerCase() === "canonical")?.attributes.href;
        if (canonical !== url) {
            failures.push(`${relative(file)}: canonical URL should be ${url}, found ${canonical || "none"}`);
        }
    }

    for (const url of publicPages) {
        if (!sitemapUrls.has(url)) {
            failures.push(`sitemap.xml: missing ${url}`);
        }
    }
    for (const url of sitemapUrls) {
        if (!publicPages.has(url)) {
            failures.push(`sitemap.xml: stale or non-public URL ${url}`);
        }
    }
}

const files = await walk();
await checkReferences(files);
await checkSitemap(files);

if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
} else {
    console.log(`Link and sitemap checks passed (${files.length} files, ${fragmentCount} local fragments checked)`);
}
