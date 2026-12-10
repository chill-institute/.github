import { appendFileSync, readFileSync } from "node:fs";
import semanticRelease from "semantic-release";
import { compose, parseFlag, pluginName } from "./policy.mjs";
import { smoke } from "./smoke.mjs";

const flags = ["--check", "--dry-run", "--no-ci"];
const args = new Set(process.argv.slice(2));
const unknown = [...args].filter((arg) => !flags.includes(arg));
if (unknown.length > 0) {
  throw new Error(`Unknown arguments: ${unknown.join(" ")}`);
}

const depsPatch = parseFlag("DEPS_PATCH", process.env.DEPS_PATCH);
const config = JSON.parse(readFileSync(".releaserc.json", "utf8"));
const options = compose(config, { depsPatch });

if (args.has("--check")) {
  for (const plugin of options.plugins) {
    await import(pluginName(plugin));
  }
  const tags = await smoke({ options, depsPatch });
  console.log(
    `release config ok (deps-patch ${depsPatch}): ${tags.join(", ")}`,
  );
} else {
  if (args.has("--dry-run")) options.dryRun = true;
  if (args.has("--no-ci")) options.ci = false;

  const result = await semanticRelease(options);
  const next = result ? result.nextRelease : undefined;
  const outputs = next
    ? {
        new_release_published: "true",
        new_release_version: next.version,
        new_release_git_tag: next.gitTag,
      }
    : { new_release_published: "false" };

  const lines = Object.entries(outputs).map(
    ([key, value]) => `${key}=${value}`,
  );
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
  }
}
