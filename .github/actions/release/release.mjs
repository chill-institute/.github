import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import semanticRelease from "semantic-release";
import { compose, parseFlag, pluginName, releaseOutputs } from "./policy.mjs";
import {
  cosmiconfig,
  defaultLoaders,
  envCi,
} from "./semantic-release-deps.mjs";
import { smoke } from "./smoke.mjs";

const flags = ["--check", "--dry-run", "--no-ci"];
const args = new Set(process.argv.slice(2));
const unknown = [...args].filter((arg) => !flags.includes(arg));
if (unknown.length > 0) {
  throw new Error(`Unknown arguments: ${unknown.join(" ")}`);
}

const extensions = ["", ".json", ".yaml", ".yml", ".js", ".ts", ".cjs", ".mjs"];
const otherSources = [
  ...[".releaserc", ".config/releaserc"].flatMap((base) =>
    extensions.map((extension) => `${base}${extension}`),
  ),
  ...[".js", ".ts", ".cjs", ".mjs"].map((extension) => `release.config${extension}`),
].filter((file) => file !== ".releaserc.json" && existsSync(file));
const packageJson = existsSync("package.json")
  ? JSON.parse(readFileSync("package.json", "utf8"))
  : {};
if (Object.hasOwn(packageJson, "release")) {
  otherSources.push("package.json release");
}
if (otherSources.length > 0) {
  throw new Error(
    `Move semantic-release config from ${otherSources.join(", ")} into .releaserc.json`,
  );
}
const scripts = [".js", ".ts", ".cjs", ".mjs"];
const metaSources = [
  "package.json",
  "package.yaml",
  ...extensions.slice(1).map((extension) => `.config/config${extension}`),
].filter((file) => {
  if (!existsSync(file)) return false;
  if (scripts.includes(extname(file))) return true;
  const meta = defaultLoaders[extname(file)](file, readFileSync(file, "utf8"));
  return meta !== null && typeof meta === "object" && Object.hasOwn(meta, "cosmiconfig");
});
if (metaSources.length > 0) {
  throw new Error(
    `Remove the cosmiconfig meta config in ${metaSources.join(", ")}; semantic-release config belongs in .releaserc.json only`,
  );
}

const depsPatch = parseFlag("DEPS_PATCH", process.env.DEPS_PATCH);
const config = JSON.parse(readFileSync(".releaserc.json", "utf8"));
const discovered = await cosmiconfig("release").search(process.cwd());
if (!discovered || discovered.filepath !== resolve(".releaserc.json")) {
  throw new Error(
    `semantic-release would load ${discovered ? relative(process.cwd(), discovered.filepath) : "no config"}; keep its config in .releaserc.json only`,
  );
}
if (!isDeepStrictEqual(discovered.config, config)) {
  throw new Error(
    "semantic-release would load .releaserc.json with other content than its JSON; remove $import and other cosmiconfig directives",
  );
}
const options = compose(config, {
  depsPatch,
  permissions: {
    issues: process.env.PERMISSION_ISSUES,
    pullRequests: process.env.PERMISSION_PULL_REQUESTS,
  },
});

if (args.has("--check")) {
  for (const plugin of options.plugins) {
    await import(pluginName(plugin));
  }
  const tags = await smoke({ options, depsPatch });
  console.log(
    `release config ok (deps-patch ${depsPatch}): ${tags.join(", ")}`,
  );
} else {
  const { isCi } = envCi({ env: process.env, cwd: process.cwd() });
  if (args.has("--dry-run") || (!isCi && !args.has("--no-ci"))) {
    options.dryRun = true;
  }
  if (args.has("--no-ci")) options.ci = false;

  const result = await semanticRelease(options);
  const outputs = releaseOutputs(result ? result.nextRelease : undefined, {
    dryRun: options.dryRun === true,
  });

  const lines = Object.entries(outputs).map(
    ([key, value]) => `${key}=${value}`,
  );
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
  }
}
