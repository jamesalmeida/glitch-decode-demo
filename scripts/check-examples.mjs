/**
 * Build every example against the packed tarball, the way a real install sees it.
 * Catches what source tests cannot, such as a lost "use client".
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageDir = join(root, "packages/glitch-decode");
const only = process.argv.slice(2);
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: "inherit" });

run("npm", ["run", "build", "-w", "glitch-decode"], root);

const work = mkdtempSync(join(tmpdir(), "glitch-decode-examples-"));
const packed = execFileSync("npm", ["pack", "--json", "--pack-destination", work], { cwd: packageDir });
const tarball = join(work, JSON.parse(packed.toString())[0].filename);

const firstLine = readFileSync(join(packageDir, "dist/index.js"), "utf8").split("\n", 1)[0];
if (firstLine !== '"use client";') throw new Error(`dist/index.js lost "use client": ${firstLine}`);

for (const entry of ["core", "dom", "element"]) {
  const code = readFileSync(join(packageDir, `dist/${entry}.js`), "utf8");
  if (/from\s*["']react/.test(code)) throw new Error(`dist/${entry}.js imports React`);
}

const examples = readdirSync(join(root, "examples")).filter((name) => only.length === 0 || only.includes(name));
for (const name of examples) {
  console.log(`\n== ${name}`);
  const dir = join(work, name);
  cpSync(join(root, "examples", name), dir, {
    recursive: true,
    filter: (source) => !/node_modules|\.next|dist$/.test(source),
  });
  const manifestPath = join(dir, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.dependencies["glitch-decode"] = `file:${tarball}`;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], dir);
  run("npm", ["run", "build"], dir);
}

rmSync(work, { recursive: true, force: true });
console.log(`\nBuilt ${examples.length} example(s) against the tarball.`);
