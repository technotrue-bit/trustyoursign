import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Authored `src/` — generated route trees are excluded because they grow with routes. */
const ANY_CEILING = 0;

function walk(dir, prefix) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) found.push(...walk(join(dir, entry.name), rel));
    else found.push(rel);
  }
  return found;
}

function authoredSrcFiles() {
  return walk(join(ROOT, "src"), "src").filter(
    (rel) => /\.(ts|tsx)$/.test(rel) && !rel.endsWith(".gen.ts"),
  );
}

/** Type-position `any`, not the English word in comments or copy. */
const EXPLICIT_ANY = /(?:\bas any\b|: any\b|<any\b)/g;

function anyHits(source) {
  const hits = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trimStart();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
    if (line.match(EXPLICIT_ANY)) hits.push(`${i + 1}:${line.trim()}`);
  }
  return hits;
}

test("vite.config.ts is typechecked and does not suppress JS plugin imports", () => {
  const nodeTsconfig = readFileSync(join(ROOT, "tsconfig.node.json"), "utf8");
  assert.match(
    nodeTsconfig,
    /"vite\.config\.ts"/,
    "tsconfig.node.json must include vite.config.ts so plugin imports are checked",
  );
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.match(
    pkg.scripts.typecheck,
    /tsconfig\.node\.json/,
    "npm run typecheck must run tsc -p tsconfig.node.json",
  );
  const vite = readFileSync(join(ROOT, "vite.config.ts"), "utf8");
  assert.equal(
    vite.includes("@ts-expect-error"),
    false,
    "vite.config.ts must type the plugin modules instead of @ts-expect-error",
  );
  for (const name of [
    "app-env-plugin.d.ts",
    "security-headers-plugin.d.ts",
    "grok-pwa-plugin.d.ts",
  ]) {
    readFileSync(join(ROOT, "scripts", name), "utf8");
  }
});

test("eslint reports unused disable directives as errors", () => {
  const config = readFileSync(join(ROOT, "eslint.config.mjs"), "utf8");
  assert.match(
    config,
    /reportUnusedDisableDirectives:\s*"error"/,
    "eslint.config.mjs must set reportUnusedDisableDirectives to error",
  );
});

test("no unused eslint-disable directives", () => {
  const result = spawnSync(
    join(ROOT, "node_modules", ".bin", "eslint"),
    [".", "-f", "json", "--no-error-on-unmatched-pattern"],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
  );
  assert.notEqual(result.status, null, `eslint did not run: ${result.stderr}`);
  let reports;
  try {
    reports = JSON.parse(result.stdout);
  } catch {
    assert.fail(`eslint JSON parse failed: ${result.stderr || result.stdout.slice(0, 500)}`);
  }
  const unused = [];
  for (const file of reports) {
    for (const msg of file.messages) {
      if (String(msg.message).startsWith("Unused eslint-disable directive")) {
        unused.push(`${file.filePath}:${msg.line}: ${msg.message}`);
      }
    }
  }
  assert.deepEqual(unused, [], unused.join("\n"));
});

test("npm lint and CI run full eslint with zero warnings", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.match(
    pkg.scripts.lint,
    /^eslint \. --max-warnings 0$/,
    "npm run lint must be eslint . --max-warnings 0 so warnings cannot slip in",
  );
  const yml = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  assert.match(yml, /run: npm run lint\n/, "CI must run npm run lint");
});

test("eslint-disable directives in authored src carry a reason", () => {
  const missing = [];
  for (const rel of authoredSrcFiles()) {
    const lines = readFileSync(join(ROOT, rel), "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.includes("eslint-disable")) continue;
      if (!/--/.test(line)) missing.push(`${rel}:${i + 1}`);
    }
  }
  assert.deepEqual(missing, [], `eslint-disable without a -- reason:\n${missing.join("\n")}`);
});

test("authored src explicit any stays at or below the ceiling", () => {
  const files = authoredSrcFiles();
  assert.ok(files.length > 0, "expected src TypeScript files");
  const found = [];
  for (const rel of files) {
    for (const hit of anyHits(readFileSync(join(ROOT, rel), "utf8"))) {
      found.push(`${rel}:${hit}`);
    }
  }
  assert.ok(
    found.length <= ANY_CEILING,
    `src/ has ${found.length} explicit any uses (ceiling ${ANY_CEILING}). Replace or lower the ceiling in a reviewed PR.\n${found.join("\n")}`,
  );
});
