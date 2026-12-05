import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import ts from "typescript";

/**
 * Body of one test — the statements of its `test` function, dedented — found in its file with the TypeScript AST.
 * The test is looked up by its line in the run, or by its key when the file changed since; a test made by
 * `cases("prefix", rows, …)` shows the table's shared test function, and a bun `test("…", fn)` its callback.
 * Falls back to the whole definition when it has no `test` function.
 * @param opts.suite Suite id.
 * @param opts.file Test file, relative to the suite folder.
 * @param opts.line 1-based line of the test when it ran (the file may have changed since).
 * @param opts.name Test key in its case: `vread` for `crud/vread`, `read-unknown.patient` for a cases() row.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; file: string; line?: number; name?: string }): Promise<{ code: string; from: number } | null> {
    const dir = await ctx.fns.ft.suiteDir({ suite: opts.suite });
    if (!dir || normalize(opts.file).startsWith("..")) return null;
    let text: string;
    try { text = readFileSync(join(dir, opts.file), "utf8"); } catch { return null; }
    const sf = ts.createSourceFile(opts.file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const lineOf = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line;
    const nameOf = (n: ts.Node) => (ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n)) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) ? n.name.text : undefined;
    const isCases = (n: ts.Node): n is ts.CallExpression => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "cases";
    const all: ts.Node[] = [];
    const walk = (n: ts.Node) => {
        if (ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n) || ts.isExpressionStatement(n) || ts.isCallExpression(n)) all.push(n);
        ts.forEachChild(n, walk);
    };
    walk(sf);

    // Find the definition: at its line from the run, else by key (nearest to the old line).
    const target = (opts.line ?? 0) - 1;
    const near = <T extends ts.Node>(ns: T[]) => ns.sort((a, b) => Math.abs(lineOf(a.getStart(sf)) - target) - Math.abs(lineOf(b.getStart(sf)) - target))[0];
    const atLine = all.filter(n => lineOf(n.getStart(sf)) === target).sort((a, b) => b.getWidth(sf) - a.getWidth(sf))[0];
    const prefix = opts.name?.includes(".") ? opts.name.split(".")[0] : undefined;
    const named = opts.name ? all.filter(n => nameOf(n) === opts.name) : [];
    const tables = all.filter(isCases);
    const table = prefix ? tables.filter(c => c.arguments[0] && ts.isStringLiteral(c.arguments[0]) && c.arguments[0].text === prefix) : [];
    const fits = (n?: ts.Node) => !!n && (!opts.name || named.includes(n) || table.includes(n as ts.CallExpression));
    // cases(f, rows, …) with a computed prefix: the file's only table
    // bun test("…") ids are not keys: the line decides
    const def = fits(atLine) ? atLine : near(named) ?? near(table) ?? (prefix && tables.length === 1 ? tables[0] : undefined) ?? atLine;
    if (!def) return null;

    // Inside it, the test function: { test: … } / test(ctx) { … } / cases(…, { test: r => ctx => … }) / test("…", fn).
    const own = (o: ts.Node | undefined) => o && ts.isObjectLiteralExpression(o) ? o.properties.find(p => nameOf(p) === "test") : undefined;
    const call = ts.isExpressionStatement(def) ? def.expression : def;
    const fn = ts.isPropertyAssignment(def) ? own(def.initializer)
        : isCases(def) ? own(def.arguments[2])
        : ts.isCallExpression(call) ? call.arguments.filter(x => ts.isArrowFunction(x) || ts.isFunctionExpression(x)).at(-1) : undefined;
    const unwrap = (n: ts.Node): ts.Node => {
        if (ts.isPropertyAssignment(n)) return unwrap(n.initializer);
        if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return ts.isArrowFunction(n.body) || ts.isFunctionExpression(n.body) ? unwrap(n.body) : n.body;
        if (ts.isMethodDeclaration(n) && n.body) return n.body;
        return n;
    };
    const body = fn ? unwrap(fn) : def;
    let a = lineOf(body.getStart(sf)), b = lineOf(body.getEnd());
    if (body !== def && ts.isBlock(body) && b - a >= 2) { a += 1; b -= 1; }   // the lines between { and }
    const lines = text.split("\n").slice(a, b + 1);
    if (body === def) lines[lines.length - 1] = lines[lines.length - 1]!.replace(/,\s*$/, "");
    const indent = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^\s*/)![0].length));
    return { code: lines.map(l => l.slice(indent)).join("\n"), from: a + 1 };
}
