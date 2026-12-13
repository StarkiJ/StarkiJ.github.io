import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { content, workspace, walk, relative, isOwnedPage, escapeHtml as text, escapeAttribute as attr } from "./lib/site.mjs";

const check = process.argv.includes("--check");
const files = await walk();
const changes = [];

function linkFrom(file, target) {
    if (/^https?:/.test(target) || target.startsWith("#")) return target;
    const [pathname, hash] = target.split("#");
    if (relative(file) === pathname && hash) return `#${hash}`;
    let link = path.relative(path.dirname(file), path.join(workspace, pathname)).split(path.sep).join("/");
    if (!link.startsWith(".")) link = "./" + link;
    return link + (hash ? `#${hash}` : "");
}

function navigation(file, indent) {
    const page = relative(file);
    const section = page.split("/")[0];
    const links = content.navigation.map(item => {
        const target = page === "index.html" && item.homeHref ? item.homeHref : item.href;
        const href = linkFrom(file, target);
        const active = section === item.id;
        const current = page === item.href ? "page" : "location";
        const attributes = /^https?:/.test(href) ? ' target="_blank" rel="me noreferrer"' : "";
        return `    <a${active ? ' class="is-active"' : ""} href="${attr(href)}"${active ? ` aria-current="${current}"` : ""}${attributes}>${text(item.label)}</a>`;
    });
    return [`<nav class="site-nav" aria-label="站点导航">`, ...links, "</nav>"].join("\n" + indent);
}

function replaceOne(source, expression, replacement, label) {
    const matches = [...source.matchAll(new RegExp(expression.source, "g" + (expression.dotAll ? "s" : "")))];
    if (matches.length !== 1) throw new Error(`Expected one ${label}, found ${matches.length}`);
    return source.replace(expression, () => replacement);
}

async function save(file, source, result) {
    if (source.replaceAll("\r\n", "\n") === result.replaceAll("\r\n", "\n")) return;
    changes.push(relative(file));
    if (!check) await writeFile(file, result, "utf8");
}

for (const file of files.filter(isOwnedPage)) {
    const source = (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
    const indent = source.match(/(?:^|\n)([ \t]*)<nav class="site-nav"/)?.[1] || "";
    let result = replaceOne(source, /<nav class="site-nav"[^>]*>[\s\S]*?<\/nav>/, navigation(file, indent), `navigation in ${relative(file)}`);
    if (!result.includes("site-navigation.js")) {
        const script = attr(linkFrom(file, "site-navigation.js"));
        result = replaceOne(result, /<\/head>/, `    <script src="${script}" defer></script>\n</head>`, "document head");
    }
    await save(file, source, result);
}

const urls = [];
for (const file of files.filter(file => file.endsWith(".html") && relative(file) !== "404.html")) {
    if (/<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(await readFile(file, "utf8"))) continue;
    urls.push(content.origin + "/" + relative(file));
}
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.sort().map(url => `    <url><loc>${text(url)}</loc></url>`).join("\n")}\n</urlset>\n`;
const sitemapFile = path.join(workspace, "sitemap.xml");
await save(sitemapFile, await readFile(sitemapFile, "utf8"), sitemap);

if (check && changes.length) {
    console.error(`Generated content is stale; run npm run generate:\n${changes.join("\n")}`);
    process.exitCode = 1;
} else {
    console.log(check ? "Generated navigation and sitemap are current" : `Updated ${changes.length} generated files`);
}
