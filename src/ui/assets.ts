// UI assets, embedded as text so the compiled binary carries them too.
// @ts-ignore text import (bun)
import css from "./app.css" with { type: "text" };
// @ts-ignore text import (bun)
import app from "./app.js" with { type: "text" };
// @ts-ignore text import (bun)
import shared from "./shared.js" with { type: "text" };
// @ts-ignore text import (bun)
import spec from "./spec.js" with { type: "text" };
// @ts-ignore text import (bun)
import offline from "./offline.js" with { type: "text" };

export const ASSETS = { "app.css": css, "app.js": app, "shared.js": shared, "spec.js": spec, "offline.js": offline } as Record<"app.css" | "app.js" | "shared.js" | "spec.js" | "offline.js", string>;
