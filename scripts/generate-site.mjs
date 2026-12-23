import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
    content, workspace, walk, relative, isOwnedPage, isSitePage, publicUrl,
    escapeHtml as text, escapeAttribute as attr
} from "./lib/site.mjs";
import { parseHtml } from "./lib/html.mjs";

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

function header(file) {
    const home = relative(file) === "index.html";
    const icon = home ? "images/head.jpg" : linkFrom(file, "images/head.jpg");
    return `<header class="site-header${home ? "" : " site-header--sticky"}">
        <div class="site-header-inner">
            <a class="brand" href="${attr(linkFrom(file, "index.html"))}" aria-label="Starki 主页">
                <img src="${attr(icon)}" alt="Starki 的头像" width="42" height="42">
                <span>Starki</span>
            </a>
            ${navigation(file, "            ")}
        </div>
    </header>`;
}

async function save(file, source, result) {
    if (source.replaceAll("\r\n", "\n") === result.replaceAll("\r\n", "\n")) return;
    changes.push(relative(file));
    if (!check) await writeFile(file, result, "utf8");
}

const urls = [];
for (const file of files.filter(isSitePage)) {
    const source = (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
    const { nodes } = parseHtml(source);
    const url = publicUrl(file, nodes);
    if (url) urls.push(url);
    if (!isOwnedPage(file)) continue;

    const headers = nodes.filter(node => node.tag === "header" &&
        node.attributes.class?.split(/\s+/).includes("site-header"));
    if (headers.length !== 1 || !headers[0].end) {
        throw new Error(`Expected one site header in ${relative(file)}`);
    }
    const { start, end } = headers[0];
    let result = source.slice(0, start) + header(file) + source.slice(end);
    if (!result.includes("site-navigation.js")) {
        const script = attr(linkFrom(file, "site-navigation.js"));
        result = result.replace("</head>", `    <script src="${script}" defer></script>\n</head>`);
    }
    await save(file, source, result);
}

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.sort().map(url => `    <url><loc>${text(url)}</loc></url>`).join("\n")}\n</urlset>\n`;
const sitemapFile = path.join(workspace, "sitemap.xml");
await save(sitemapFile, await readFile(sitemapFile, "utf8"), sitemap);

if (check && changes.length) {
    console.error(`Generated content is stale; run npm run generate:\n${changes.join("\n")}`);
    process.exitCode = 1;
} else {
    console.log(check ? "Generated headers and sitemap are current" : `Updated ${changes.length} generated files`);
}
