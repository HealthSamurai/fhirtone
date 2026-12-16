import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import ts from "typescript";

/**
 * Source of one fixture of a case — its entry in the case's `fixtures: { … }` with the comment above it, dedented —
 * found with the TypeScript AST, for the fixture popup of an opened test. Null when the file does not define it.
 * @param opts.suite Suite id.
 * @param opts.file Case file, relative to the suite folder.
 * @param opts.name Fixture key, as a test lists it in `fixtures`.
 */
export default async function (ctx: Context, _session: Session | null, opts: { suite: string; file: string; name: string }): Promise<{ code: string; from: number } | null> {
    const dir = await ctx.fns.ft.suiteDir({ suite: opts.suite });
    if (!dir || normalize(opts.file).startsWith("..")) return null;
    let text: string;
    try { text = readFileSync(join(dir, opts.file), "utf8"); } catch { return null; }
    const sf = ts.createSourceFile(opts.file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const nameOf = (n: ts.Node) => (ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n)) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)) ? n.name.text : undefined;
    let hit: ts.Node | undefined;
    const walk = (n: ts.Node): void => {
        if (!hit && ts.isPropertyAssignment(n) && nameOf(n) === "fixtures" && ts.isObjectLiteralExpression(n.initializer))
            hit = n.initializer.properties.find(p => nameOf(p) === opts.name);
        if (!hit) ts.forEachChild(n, walk);
    };
    walk(sf);
    if (!hit) return null;
    const lineOf = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line;
    const comment = ts.getLeadingCommentRanges(text, hit.getFullStart())?.[0];
    const a = lineOf(comment?.pos ?? hit.getStart(sf)), b = lineOf(hit.getEnd());
    const lines = text.split("\n").slice(a, b + 1);
    lines[lines.length - 1] = lines[lines.length - 1]!.replace(/,\s*$/, "");
    const indent = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^\s*/)![0].length));
    return { code: lines.map(l => l.slice(indent)).join("\n"), from: a + 1 };
}
