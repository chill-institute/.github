# .github

Organization profile, shared community files, the shared
[scan](./.github/actions/scan) and [release](./.github/actions/release)
actions, and the shared Renovate preset for `chill-institute` repositories.

Read the [product vision](./VISION.md) for priorities and the
[design guidelines](./DESIGN.md) for how chill.institute looks, feels and sounds.

## Renovate preset

Extend [`renovate-config.json`](./renovate-config.json) from a repository's
`renovate.json`:

```json
{ "$schema": "https://docs.renovatebot.com/renovate-schema.json", "extends": ["github>chill-institute/.github:renovate-config"] }
```

Routine updates and lockfile maintenance open on Sundays from 00:00 to
05:59 UTC. Security alerts, initial pins, and Node.js and Python patch and
minor updates can open at any time. Open PRs can still rebase on conflicts.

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
