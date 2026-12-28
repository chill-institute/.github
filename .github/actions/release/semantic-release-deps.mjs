import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const release = createRequire(import.meta.resolve("semantic-release"));
const require = createRequire(release.resolve("@semantic-release/core"));

export const { cosmiconfig, defaultLoaders } = require("cosmiconfig");
export const { default: envCi } = await import(
  pathToFileURL(require.resolve("env-ci")).href
);
