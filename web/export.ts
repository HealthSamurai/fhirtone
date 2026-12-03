#!/usr/bin/env bun
// Static export of the fhirtone web UI: the same pages the live server renders, written as plain files.
//   bun web/export.ts --out site            → site/index.html, site/cell/<suite>/<server>.html, fragments, assets
//   FHIRTONE_CONFIG=path/to/fhirtone.config.ts bun web/export.ts --out site
// Boots the app on a free port, follows every link and htmx fragment from "/", rewrites them to relative
// file paths and stops. Host the folder on any static server (GitHub Pages, S3, `bunx serve site`);
// suite expansion loads fragments with htmx, so it needs http(s), not file://.
import { homedir } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { mkdir } from "node:fs/promises";

const i = process.argv.indexOf("--out");
const out = resolve(i > 0 && process.argv[i + 1] ? process.argv[i + 1] : "site");
process.env.USER_PLUGINS = "";
process.env.PORT = "0";
process.env.WATCH = "0";
process.env.HYPER_HTTP_HOST ??= "127.0.0.1";
process.env.FHIRTONE_CONFIG ??= resolve(import.meta.dir, "../fhirtone.config.ts");
const procs = (process.env.HYPER_PROCS ?? "~/hyper-procs").replace(/^~/, homedir());
const log = console.log; console.log = () => {};
const { boot } = await import(resolve(procs, "src/$main.ts"));
const ctx: any = await boot({ root: import.meta.dir });   // request log stays muted until the end
const base = `http://127.0.0.1:${ctx.state.procs.http.server.port}`;

/** URL path (with query) → file inside the site. */
const fileOf = (u: string) => {
    const [path, query] = u.split("?");
    if (path === "/") return "index.html";
    if (path.startsWith("/procs/")) return "assets/" + path.split("/").pop();
    return path.slice(1) + (query ? "__" + query.replace(/[^\w=,.-]+/g, "_") : "") + ".html";
};
const LINK = /((?:href|src|hx-get)=")(\/[^"#]*)/g;

const seen = new Set<string>(), queue = ["/"];
let pages = 0;
while (queue.length) {
    const u = queue.shift()!;
    if (seen.has(u)) continue;
    seen.add(u);
    const res = await fetch(base + u);
    if (!res.ok) { console.error(`skip ${u}: HTTP ${res.status}`); continue; }
    const file = fileOf(u), target = resolve(out, file);
    await mkdir(dirname(target), { recursive: true });
    if (u.startsWith("/procs/")) { await Bun.write(target, await res.arrayBuffer()); continue; }
    // a top-bar tab is a plain link in a static site (the server would answer htmx with a fragment)
    let html = (await res.text()).replace(/ hx-get="[^"]*" hx-target="#main" hx-swap="innerHTML" hx-push-url="true"/g, "");
    // htmx resolves fragment URLs against the document, which is always index.html for fragments
    const from = file.includes("__") || file.startsWith("matrix/") ? "." : dirname(file);
    html = html.replace(LINK, (_m, attr: string, link: string) => {
        const v = link.replace(/&amp;/g, "&");
        if (!seen.has(v)) queue.push(v);
        return attr + (relative(from, fileOf(v)) || ".");
    });
    await Bun.write(target, html);
    pages++;
}
console.log = log;
console.log(`${pages} pages, ${seen.size - pages} assets → ${out}`);
process.exit(0);
