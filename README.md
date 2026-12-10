# .github

Organization profile, shared community files, the shared
[scan](./.github/actions/scan) and [release](./.github/actions/release)
actions, and the shared Renovate preset for `chill-institute` repositories.

## Renovate preset

Extend [`renovate-config.json`](./renovate-config.json) from a repository's
`renovate.json`:

```json
{ "$schema": "https://docs.renovatebot.com/renovate-schema.json", "extends": ["github>chill-institute/.github:renovate-config"] }
```

The schedule, grouping, release-age, automerge, and pinning rules live in
[renovate-config.json](./renovate-config.json). Annotated version variables
opt in through the `customManagers` patterns in that file.

## Verify

```sh
mise install
mise run verify
```

The [verify task](./mise.toml) installs locked dependencies, validates the
preset and workflows, runs the scan planner against scripted pull request
histories, and runs the release policy against scratch git histories. The
validator does not resolve preset names or every allowed value, so a
misspelled preset can still pass.
