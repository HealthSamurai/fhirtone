// `fhirtone docs [topic]`: the reference docs of this version, embedded so the binary carries them too.
// The agent skill (skills/fhirtone/SKILL.md) points here instead of to files of a checkout.
// @ts-ignore text import (bun)
import suitePackage from "../docs/suite-package.md" with { type: "text" };
// @ts-ignore text import (bun)
import testsuite from "../docs/testsuite.md" with { type: "text" };
// @ts-ignore text import (bun)
import match from "../docs/match.md" with { type: "text" };
// @ts-ignore text import (bun)
import server from "../docs/server.md" with { type: "text" };

export const DOCS: Record<string, { title: string; text: string }> = {
  "suite-package": { title: "suite package: package.json, the fhirtone key, case files, npm", text: suitePackage },
  testsuite: { title: "tests: fields, features, fixtures, cleanup, ctx, generators", text: testsuite },
  match: { title: "ctx.match patterns and ctx.is predicates", text: match },
  server: { title: "server adapters: FHIRServer, attach vs managed, auth, import, truncate", text: server },
};

export const docsIndex = () =>
  "fhirtone docs <topic>\n" + Object.entries(DOCS).map(([k, d]) => `  ${k.padEnd(14)} ${d.title}`).join("\n");
