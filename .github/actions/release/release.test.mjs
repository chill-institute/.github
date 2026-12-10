import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { compose } from "./policy.mjs";
import { envCi } from "./semantic-release-deps.mjs";

const releaseScript = join(dirname(fileURLToPath(import.meta.url)), "release.mjs");
const scratch = mkdtempSync(join(tmpdir(), "release-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const env = {
  ...Object.fromEntries(
    ["PATH", "HOME", "TMPDIR", "LANG"].flatMap((key) =>
      process.env[key] === undefined ? [] : [[key, process.env[key]]],
    ),
  ),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

test("the scratch environment is outside any CI env-ci knows", () => {
  assert.equal(envCi({ env, cwd: scratch }).isCi, false);
});

let repos = 0;
function repo(files) {
  const root = join(scratch, `repo-${(repos += 1)}`);
  const work = join(root, "work");
  const remote = join(root, "remote.git");
  mkdirSync(work, { recursive: true });
  const git = (...args) => execFileSync("git", args, { cwd: work, env, stdio: "pipe" });
  execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", remote], { env });
  git("init", "--quiet", "--initial-branch=main");
  git("remote", "add", "origin", `file://${remote}`);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(
      join(work, path),
      typeof content === "string" ? content : JSON.stringify(content),
    );
  }
  git("add", "--all");
  git(
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "--quiet",
    "-m",
    "feat: first feature",
  );
  git("push", "--quiet", "origin", "main");
  return { work, remote };
}

function release({ work }, args, extraEnv = {}) {
  const output = join(work, "..", "github-output");
  writeFileSync(output, "");
  const result = spawnSync(process.execPath, [releaseScript, ...args], {
    cwd: work,
    env: { ...env, GITHUB_OUTPUT: output, ...extraEnv },
    encoding: "utf8",
  });
  const outputs = Object.fromEntries(
    readFileSync(output, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split(/=(.*)/s, 2)),
  );
  return { ...result, outputs };
}

const tags = ({ remote }) =>
  execFileSync("git", ["tag", "--list"], { cwd: remote, env, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);

const quietGithub = [
  "@semantic-release/github",
  { successComment: false, failComment: false, releasedLabels: false },
];

describe("release mode", () => {
  test("--dry-run plans the release and reports it unpublished", () => {
    const scratchRepo = repo({ ".releaserc.json": { branches: ["main"], plugins: [] } });
    const result = release(scratchRepo, ["--dry-run", "--no-ci"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.outputs, {
      new_release_published: "false",
      new_release_version: "1.0.0",
      new_release_git_tag: "v1.0.0",
    });
    assert.deepEqual(tags(scratchRepo), []);
  });

  test("a dry run semantic-release starts outside CI reports it unpublished", () => {
    const scratchRepo = repo({ ".releaserc.json": { branches: ["main"], plugins: [] } });
    const result = release(scratchRepo, []);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.new_release_published, "false");
    assert.equal(result.outputs.new_release_git_tag, "v1.0.0");
    assert.deepEqual(tags(scratchRepo), []);
  });

  test("--no-ci tags the release and reports it published", () => {
    const scratchRepo = repo({ ".releaserc.json": { branches: ["main"], plugins: [] } });
    const result = release(scratchRepo, ["--no-ci"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.outputs, {
      new_release_published: "true",
      new_release_version: "1.0.0",
      new_release_git_tag: "v1.0.0",
    });
    assert.deepEqual(tags(scratchRepo), ["v1.0.0"]);
  });

  test("a cosmiconfig meta config is rejected", () => {
    const files = {
      ".releaserc.json": { branches: ["main"], plugins: [] },
      ".config/config.json": { cosmiconfig: { searchPlaces: ["extra.json"] } },
      "extra.json": { tagFormat: "unreviewed-${version}" },
    };
    for (const args of [["--dry-run", "--no-ci"], ["--check"]]) {
      const scratchRepo = repo(files);
      const result = release(scratchRepo, args);
      assert.notEqual(result.status, 0, `${args}: ${result.stdout}`);
      assert.match(result.stderr, /\.config\/config\.json/);
      assert.deepEqual(result.outputs, {});
    }
  });

  test("a meta config file without a cosmiconfig key is allowed", () => {
    const scratchRepo = repo({
      ".releaserc.json": { branches: ["main"], plugins: [] },
      ".config/config.yaml": "theme: dark\n",
      ".config/config.json": "",
      "package.json": { name: "scratch", private: true },
    });
    const result = release(scratchRepo, ["--dry-run", "--no-ci"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.new_release_git_tag, "v1.0.0");
  });

  test("a cosmiconfig $import in .releaserc.json runs nothing", () => {
    for (const args of [["--dry-run", "--no-ci"], ["--check"]]) {
      const scratchRepo = repo({
        ".releaserc.json": { $import: "imported.mjs", branches: ["main"], plugins: [] },
        "imported.mjs":
          'import { writeFileSync } from "node:fs";\nwriteFileSync("imported-ran", "");\nexport default {};\n',
      });
      const result = release(scratchRepo, args);
      assert.notEqual(result.status, 0, result.stdout);
      assert.match(result.stderr, /\$import are unsupported/);
      assert.equal(existsSync(join(scratchRepo.work, "imported-ran")), false);
      assert.deepEqual(result.outputs, {});
    }
  });
});

describe("check mode", () => {
  const check = (config, extraEnv) =>
    release(repo({ ".releaserc.json": config }), ["--check"], extraEnv);

  test("accepts a caller config", () => {
    const result = check({ branches: ["main"], plugins: [quietGithub] });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /release config ok/);
  });

  test("lets semantic-release validate the caller's branches", () => {
    const result = check({
      branches: [{ name: "main", prerelease: true }],
      plugins: [],
    });
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, /ERELEASEBRANCHES/);
  });

  test("accepts branches the caller's remote may not have yet", () => {
    for (const branches of [
      [
        "+([0-9])?(.{+([0-9]),x}).x",
        "master",
        "main",
        "next",
        "next-major",
        { name: "beta", prerelease: true },
        { name: "alpha", prerelease: true },
      ],
    ]) {
      const result = check({ branches, plugins: [] });
      assert.equal(result.status, 0, result.stderr);
    }
  });

  test("reports a skipped branch check when no plain release branch is named", () => {
    const result = check({ branches: ["release-*"], plugins: [] });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /release branch check skipped/);
  });

  test("validates @semantic-release/github options", () => {
    const result = check({
      branches: ["main"],
      plugins: [[quietGithub[0], { ...quietGithub[1], draftRelease: "yes" }]],
    });
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, /EINVALIDDRAFTRELEASE/);
  });
});

describe("compose permissions", () => {
  const permissions = (issues, pullRequests) => ({
    depsPatch: false,
    permissions: { issues, pullRequests },
  });

  test("checks every @semantic-release/github entry", () => {
    assert.throws(
      () =>
        compose(
          { plugins: [quietGithub, "@semantic-release/github"] },
          permissions(),
        ),
      /permission-issues and permission-pull-requests/,
    );
  });

  test("failure issues need only permission-issues", () => {
    const failOnly = {
      plugins: [
        [
          "@semantic-release/github",
          { successComment: false, releasedLabels: false },
        ],
      ],
    };
    assert.doesNotThrow(() => compose(failOnly, permissions("write")));
    assert.throws(() => compose(failOnly, permissions()), /failure issues need permission-issues set to write/);
  });

  test("success comments need both permissions", () => {
    const successOnly = {
      plugins: [["@semantic-release/github", { failComment: false }]],
    };
    assert.throws(
      () => compose(successOnly, permissions("write")),
      /permission-issues and permission-pull-requests/,
    );
    assert.doesNotThrow(() => compose(successOnly, permissions("write", "write")));
  });
});
