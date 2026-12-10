import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as github from "@semantic-release/github";
import semanticRelease from "semantic-release";
import {
  analyzer,
  compose,
  notesGenerator,
  branchNames,
  pluginName,
  publishPlugins,
  releaseBranch,
  releaseOutputs,
} from "./policy.mjs";

export async function smoke({ options, depsPatch }) {
  const branch = releaseBranch(options.branches);
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("GIT_")) delete process.env[key];
  }
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !["GITHUB_ACTIONS", "GITHUB_TOKEN", "GH_TOKEN"].includes(key),
    ),
  );
  const work = mkdtempSync(join(tmpdir(), "release-smoke-"));
  try {
    const git = (...args) =>
      execFileSync("git", args, { cwd: work, env, stdio: "pipe" });
    const remote = join(work, "remote.git");
    execFileSync("git", [
      "init",
      "--quiet",
      "--bare",
      `--initial-branch=${branch}`,
      remote,
    ], { env });
    git("init", "--quiet", `--initial-branch=${branch}`);
    git("remote", "add", "origin", `file://${remote}`);
    const commit = (...messages) => {
      for (const message of messages) {
        git(
          "-c",
          "user.name=smoke",
          "-c",
          "user.email=smoke@example.invalid",
          "-c",
          "commit.gpgSign=false",
          "commit",
          "--quiet",
          "--allow-empty",
          "-m",
          message,
        );
      }
      git("push", "--quiet", "origin", branch);
    };
    const tag = (release) => {
      git("-c", "tag.gpgSign=false", "tag", release.gitTag);
      git("push", "--quiet", "origin", release.gitTag);
    };

    const plan = async () => {
      const result = await semanticRelease(
        {
          ...options,
          branches: [branch],
          plugins: options.plugins.filter((plugin) =>
            [analyzer, notesGenerator].includes(pluginName(plugin)),
          ),
          dryRun: true,
          ci: false,
        },
        { cwd: work, env, stdout: devNull, stderr: devNull },
      );
      return result ? result.nextRelease : undefined;
    };
    const expectRelease = (release, version, note) => {
      if (
        !release ||
        release.version !== version ||
        (note && !release.notes.includes(note))
      ) {
        throw new Error(
          `Expected ${version}${note ? ` with "${note}"` : ""}, got ${JSON.stringify(release)}`,
        );
      }
    };

    commit("chore: smoke base", "feat: smoke feature", "fix: smoke fix");
    await validate({ options, env, cwd: work, git, branch });
    await validateGithub({ options, env });
    const first = await plan();
    expectRelease(first, "1.0.0", "smoke feature");
    tag(first);

    commit(
      "build: smoke build",
      "chore: smoke chore",
      "ci: smoke ci",
      "docs: smoke docs",
      "test: smoke test",
    );
    const quiet = await plan();
    if (quiet) {
      throw new Error(`Non-releasing types cut ${quiet.version}`);
    }

    commit("fix: smoke patch");
    const patch = await plan();
    expectRelease(patch, "1.0.1");
    tag(patch);

    commit("refactor: smoke refactor");
    const refactor = await plan();
    expectRelease(refactor, "1.0.2", "smoke refactor");
    tag(refactor);

    commit("deps: smoke dependency");
    const dependency = await plan();
    if (depsPatch) {
      expectRelease(dependency, "1.0.3", "smoke dependency");
    } else if (dependency) {
      throw new Error(`deps cut ${dependency.version} without deps-patch`);
    }

    return [first, patch, refactor, ...(dependency ? [dependency] : [])].map(
      (release) => release.gitTag,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const devNull = { write: () => true };
const silent = { log() {}, warn() {}, error() {}, success() {} };
const checkBranch = "release-config-check";

function rejection(error) {
  const errors = [...(error.errors ?? [error])];
  return new Error(
    `semantic-release rejects the config: ${errors
      .map((cause) => [cause.code, cause.message].filter(Boolean).join(" "))
      .join("; ")}`,
    { cause: error },
  );
}

async function validate({ options, env, cwd, git, branch }) {
  if (!branchNames(options.branches).includes(branch)) {
    console.log(
      "release branch check skipped: branches name no plain release branch",
    );
    return;
  }
  git("checkout", "--quiet", "-b", checkBranch);
  try {
    const result = await semanticRelease(
      { ...options, dryRun: true, ci: false },
      { cwd, env, stdout: devNull, stderr: devNull },
    ).catch((error) => {
      throw rejection(error);
    });
    if (result !== false) {
      throw new Error(`branches must not publish from ${checkBranch}`);
    }
  } finally {
    git("checkout", "--quiet", branch);
  }
}

async function validateGithub({ options, env }) {
  for (const plugin of options.plugins) {
    if (pluginName(plugin) !== "@semantic-release/github") continue;
    const config = { ...((Array.isArray(plugin) && plugin[1]) || {}) };
    const failures = await github
      .verifyConditions(config, {
        env,
        options: {
          ...options,
          repositoryUrl: "https://github.com/example/release-config-check.git",
        },
        logger: silent,
      })
      .then(
        () => [],
        (error) => [...(error.errors ?? [error])],
      );
    const invalid = failures.filter(({ code }) => code !== "ENOGHTOKEN");
    if (invalid.length > 0) {
      throw rejection({ errors: invalid });
    }
  }
}

function guardRejects(config, pattern) {
  assert.throws(() => compose(config, { depsPatch: false }), pattern);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  guardRejects({ plugins: [analyzer] }, /policy owns/);
  guardRejects({ plugins: [[notesGenerator, {}]] }, /policy owns/);
  guardRejects({ plugins: ["@semantic-release/exec"] }, /not installed/);
  guardRejects({ extends: "shared" }, /unsupported/);
  guardRejects([], /JSON object/);
  guardRejects(
    { plugins: ["@semantic-release/github"] },
    /need permission-issues and permission-pull-requests/,
  );
  guardRejects(
    { plugins: [["@semantic-release/github", { discussionCategoryName: "Releases" }]] },
    /discussions permission/,
  );
  assert.doesNotThrow(() =>
    compose(
      {
        plugins: [
          [
            "@semantic-release/github",
            { successCommentCondition: false, failTitle: false },
          ],
        ],
      },
      { depsPatch: false },
    ),
  );
  assert.doesNotThrow(() =>
    compose(
      { plugins: ["@semantic-release/github"] },
      { depsPatch: false, permissions: { issues: "write", pullRequests: "write" } },
    ),
  );
  const planned = { version: "1.0.0", gitTag: "v1.0.0" };
  assert.deepEqual(releaseOutputs(planned, { dryRun: false }), {
    new_release_published: "true",
    new_release_version: "1.0.0",
    new_release_git_tag: "v1.0.0",
  });
  assert.deepEqual(releaseOutputs(planned, { dryRun: true }), {
    new_release_published: "false",
    new_release_version: "1.0.0",
    new_release_git_tag: "v1.0.0",
  });
  assert.deepEqual(releaseOutputs(undefined, { dryRun: true }), {
    new_release_published: "false",
  });
  for (const plugin of publishPlugins) {
    await import(plugin);
  }
  for (const [config, depsPatch] of [
    [{ branches: ["main"], tagFormat: "v${version}" }, false],
    [{ branches: ["1.x", { name: "beta", prerelease: true }, { name: "release" }] }, true],
  ]) {
    const tags = await smoke({ options: compose(config, { depsPatch }), depsPatch });
    console.log(`release smoke ok (deps-patch ${depsPatch}): ${tags.join(", ")}`);
  }
}
