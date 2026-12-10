export const analyzer = "@semantic-release/commit-analyzer";
export const notesGenerator = "@semantic-release/release-notes-generator";
export const publishPlugins = [
  "@semantic-release/github",
  "@semantic-release/npm",
  "@jno21/semantic-release-github-commit",
];

const configKeys = ["branches", "tagFormat", "plugins"];
const githubPlugin = "@semantic-release/github";
const preset = "conventionalcommits";

export const pluginName = (plugin) =>
  Array.isArray(plugin) ? plugin[0] : plugin;

const plainBranch = /^[\w./-]+$/;
const maintenanceBranch = /^\d+\.(\d+\.)?x$/;

export function branchNames(branches) {
  return [branches ?? "main"]
    .flat()
    .map((branch) => (typeof branch === "string" ? branch : branch?.name))
    .filter((name) => typeof name === "string" && plainBranch.test(name));
}

export function releaseBranch(branches) {
  const names = [branches ?? "main"].flat().flatMap((branch) => {
    const entry = typeof branch === "string" ? { name: branch } : branch;
    return entry && !entry.prerelease && !entry.range ? [entry.name] : [];
  });
  return (
    names.find(
      (name) =>
        typeof name === "string" &&
        plainBranch.test(name) &&
        !maintenanceBranch.test(name),
    ) ?? "main"
  );
}

export function parseFlag(name, value) {
  if (value === undefined || value === "" || value === "false") return false;
  if (value === "true") return true;
  throw new Error(`${name} must be true or false, got ${JSON.stringify(value)}`);
}

export function policy({ depsPatch }) {
  const types = [
    { type: "feat", release: "minor", section: "Features" },
    { type: "fix", release: "patch", section: "Bug Fixes" },
    ...(depsPatch
      ? [{ type: "deps", release: "patch", section: "Dependencies" }]
      : []),
    { type: "perf", release: "patch", section: "Performance Improvements" },
    { type: "refactor", release: "patch", section: "Code Refactoring" },
    { type: "revert", release: "patch", section: "Reverts" },
  ];
  return [
    [
      analyzer,
      {
        preset,
        releaseRules: [
          { breaking: true, release: "major" },
          { revert: true, release: "patch" },
          ...types.map(({ type, release }) => ({ type, release })),
        ],
      },
    ],
    [
      notesGenerator,
      {
        preset,
        presetConfig: {
          types: types.map(({ type, section }) => ({ type, section })),
        },
      },
    ],
  ];
}

export function releaseOutputs(next, { dryRun }) {
  if (!next) return { new_release_published: "false" };
  return {
    new_release_published: dryRun ? "false" : "true",
    new_release_version: next.version,
    new_release_git_tag: next.gitTag,
  };
}

export function compose(config, { depsPatch, permissions = {} }) {
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(".releaserc.json must hold a JSON object");
  }
  const unknown = Object.keys(config).filter((key) => !configKeys.includes(key));
  if (unknown.length > 0) {
    throw new Error(
      `.releaserc.json keys ${unknown.join(", ")} are unsupported; use ${configKeys.join(", ")}`,
    );
  }
  const plugins = config.plugins ?? [];
  if (!Array.isArray(plugins)) {
    throw new Error(".releaserc.json plugins must be an array");
  }
  for (const plugin of plugins) {
    const name = pluginName(plugin);
    if (
      typeof name !== "string" ||
      (Array.isArray(plugin) && plugin.length > 2)
    ) {
      throw new Error(
        `.releaserc.json plugin ${JSON.stringify(plugin)} must be a name or [name, options]`,
      );
    }
    if (name === analyzer || name === notesGenerator) {
      throw new Error(
        `.releaserc.json declares ${name}; the shared release policy owns it`,
      );
    }
    if (!publishPlugins.includes(name)) {
      throw new Error(
        `.releaserc.json plugin ${name} is not installed; use ${publishPlugins.join(", ")}`,
      );
    }
  }
  const githubEntries = plugins.filter(
    (plugin) => pluginName(plugin) === githubPlugin,
  );
  for (const github of githubEntries) {
    const options = (Array.isArray(github) && github[1]) || {};
    if (options.discussionCategoryName) {
      throw new Error(
        `${githubPlugin} discussionCategoryName needs a discussions permission the release token lacks`,
      );
    }
    const off = (...keys) => keys.some((key) => options[key] === false);
    if (
      !off("successComment", "successCommentCondition") &&
      (permissions.issues !== "write" || permissions.pullRequests !== "write")
    ) {
      throw new Error(
        `${githubPlugin} success comments and released labels need permission-issues and permission-pull-requests set to write; turn them off or set both inputs`,
      );
    }
    if (
      !off("failComment", "failCommentCondition", "failTitle") &&
      permissions.issues !== "write"
    ) {
      throw new Error(
        `${githubPlugin} failure issues need permission-issues set to write; turn them off or set the input`,
      );
    }
  }
  return { ...config, plugins: [...policy({ depsPatch }), ...plugins] };
}
