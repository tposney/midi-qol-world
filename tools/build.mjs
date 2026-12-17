// Bundles src/ into dist/midi-qol-world.js, copies the module's static files (module.json, styles, lang), and bundles
// the Quench test module (dev/midi-qol-world-tests/src) into its scripts/main.js
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
const TESTS = "dev/midi-qol-world-tests";
const options = { bundle: true, format: "esm", target: "es2022", sourcemap: true, logLevel: "warning" };
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
await build({ ...options, entryPoints: ["src/midi-qol-world.ts"], outfile: "dist/midi-qol-world.js" });
for (const dir of ["styles", "lang", "templates"]) if (existsSync(`module/${dir}`)) cpSync(`module/${dir}`, `dist/${dir}`, { recursive: true });
cpSync("module/module.json", "dist/module.json");
cpSync("LICENSE", "dist/LICENSE");
rmSync(`${TESTS}/scripts`, { recursive: true, force: true });
await build({ ...options, entryPoints: [`${TESTS}/src/main.ts`], outfile: `${TESTS}/scripts/main.js` });
console.log("dist/ built");
