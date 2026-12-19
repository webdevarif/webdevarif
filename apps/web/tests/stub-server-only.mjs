// Lets plain Node import files that start with `import "server-only"` (Next.js only resolves it in a build).
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(s, c, n) { if (s === "server-only") return { url: "data:text/javascript,", shortCircuit: true }; return n(s, c); }
`));
