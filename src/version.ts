// fhirtone's own version: package.json is the single source (also inside the compiled binary).
import pkg from "../package.json" with { type: "json" };

export const VERSION: string = pkg.version;
