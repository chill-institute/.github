import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.resolve("semantic-release"));

export const { cosmiconfig } = require("cosmiconfig");
export const { default: envCi } = await import(
  pathToFileURL(require.resolve("env-ci")).href
);
