# Release

The shared semantic-release step for chill-institute libraries. The action
owns the commit analyzer and release notes ([policy.mjs](./policy.mjs)). A
repository's `.releaserc.json` keeps only `branches`, `tagFormat`, and its
publish plugins: `@semantic-release/github`, `@semantic-release/npm`, or
`@jno21/semantic-release-github-commit`.

Check the config before merge, in the `verify` job after a checkout with
`persist-credentials: false`:

```yaml
- uses: chill-institute/.github/.github/actions/release@<sha> # vX.Y.Z
  with:
    mode: check
```

Release from the job that holds the release Environment, after a checkout with
`fetch-depth: 0` and `persist-credentials: false`:

```yaml
- id: release
  uses: chill-institute/.github/.github/actions/release@<sha> # vX.Y.Z
  with:
    client-id: ${{ vars.CHILL_CI_APP_CLIENT_ID }}
    private-key: ${{ secrets.CHILL_CI_APP_PRIVATE_KEY }}
```

Later steps read `steps.release.outputs.token`, a token minted for the current
repository only. npm trusted publishing keeps working because the action runs
inside the caller's workflow and job.

Inputs and outputs: [action.yml](./action.yml). `deps-patch: "true"` makes
`deps` commits cut a patch release. A dry run never publishes:
`new_release_published` is `false`, and `new_release_version` and
`new_release_git_tag` hold the planned release. Check mode rejects semantic-release config
outside `.releaserc.json`, a config that declares the analyzer, the notes
generator, another plugin, or other keys. It also rejects
`@semantic-release/github` discussions, and its comments, labels, or failure
issues unless `permission-issues` and `permission-pull-requests` are `write`;
pass the same permission inputs in both modes.

The action puts its Node.js version ([action.yml](./action.yml)) on `PATH`
for the rest of the job.

Callers pin the action by full commit SHA with its release tag as a comment.
Renovate opens action bumps in their own pull request and never automerges
them. A bad tag is fixed by a new tag; callers pin the prior SHA meanwhile.

Compatibility: removing an input, adding a required input, or changing the
release policy ships as a new major tag.
