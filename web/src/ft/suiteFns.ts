import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";

/**
 * The shared helpers of a suite: the entries of `defineFns({ … })` in its suite.ts, each with its doc comment and
 * the source of the function it names (followed through a relative import), for the helper popups on the test page.
 * Empty when the suite has no suite.ts or no defineFns.
 * @param opts.suite Suite id.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string }): Promise<{ name: string; doc: string; code: string; file: string; from: number }[]> {
    const dir = await ctx.fns.ft.suiteDir({ suite: opts.suite });
    const main = dir ? join(dir, "suite.ts") : "";
    if (!main || !existsSync(main)) return [];
    const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const sf = parse(main);
    const docOf = (n: ts.Node, s: ts.SourceFile) => (ts.getLeadingCommentRanges(s.text, n.getFullStart()) ?? [])
        .map(c => s.text.slice(c.pos, c.end).replace(/^\/\*\*?|\*\/$/g, "").split("\n").map(l => l.replace(/^\s*\*?\s?|^\s*\/\/\s?/, "")).join(" ").trim()).join(" ").trim();
    // where each imported name comes from: name → file
    const from = new Map<string, string>();
    for (const st of sf.statements) {
        if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !st.moduleSpecifier.text.startsWith(".")) continue;
        const f = join(dirname(main), st.moduleSpecifier.text.replace(/\.ts$/, "") + ".ts");
        for (const el of (st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings) ? st.importClause.namedBindings.elements : []))
            from.set(el.name.text, f);
    }
    /** Source of a top-level function or const in a file, with the line it starts on. */
    const sourceOf = (file: string, name: string) => {
        if (!existsSync(file)) return null;
        const s = parse(file);
        for (const st of s.statements) {
            const hit = ts.isFunctionDeclaration(st) && st.name?.text === name
                || ts.isVariableStatement(st) && st.declarationList.declarations.some(d => ts.isIdentifier(d.name) && d.name.text === name);
            if (!hit) continue;
            const c = ts.getLeadingCommentRanges(s.text, st.getFullStart())?.[0];
            const start = c?.pos ?? st.getStart(s);
            return { code: s.text.slice(start, st.getEnd()).trim(), from: s.getLineAndCharacterOfPosition(start).line + 1, file };
        }
        return null;
    };
    const out: { name: string; doc: string; code: string; file: string; from: number }[] = [];
    const walk = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "defineFns" && n.arguments.length) {
            for (const p of n.arguments.flatMap(a => ts.isObjectLiteralExpression(a) ? [...a.properties] : [])) {
                const name = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : undefined;
                if (!name) continue;
                const target = ts.isShorthandPropertyAssignment(p) ? name : ts.isPropertyAssignment(p) && ts.isIdentifier(p.initializer) ? p.initializer.text : undefined;
                const there = target ? sourceOf(from.get(target) ?? main, target) : null;
                const own = { code: p.getText(sf), from: sf.getLineAndCharacterOfPosition(p.getStart(sf)).line + 1, file: main };
                const src = there ?? own;
                out.push({ name, doc: docOf(p, sf), code: src.code, from: src.from, file: src.file.slice(dir!.length + 1) });
            }
            return;
        }
        ts.forEachChild(n, walk);
    };
    walk(sf);
    return out;
}
