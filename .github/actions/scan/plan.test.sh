#!/usr/bin/env bash
set -euo pipefail

plan="$(cd "$(dirname "$0")" && pwd)/plan.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=scan GIT_AUTHOR_EMAIL=scan@example.invalid
export GIT_COMMITTER_NAME=scan GIT_COMMITTER_EMAIL=scan@example.invalid

failures=0
pass() { echo "ok: $1"; }
fail() {
  echo "FAIL: $1" >&2
  failures=$((failures + 1))
}

origin="$work/origin"
git init -q -b main "$origin"
git -C "$origin" config uploadpack.allowAnySHA1InWant true

commit() {
  printf '%s\n' "$2" >"$origin/$1"
  git -C "$origin" add "$1"
  git -C "$origin" commit -qm "$1"
}

commit base.txt start
commit conflict.txt start
git -C "$origin" switch -qc feature
commit conflict.txt feature
commit gap.txt gap-marker
commit gap.txt clean
for i in $(seq 150); do commit filler.txt "$i"; done
git -C "$origin" switch -q main
commit conflict.txt main
base="$(git -C "$origin" rev-parse main)"
git -C "$origin" switch -q feature
git -C "$origin" merge -q main >/dev/null 2>&1 || true
printf '%s\n' resolution-marker >"$origin/conflict.txt"
git -C "$origin" commit -qam "merge main"
head="$(git -C "$origin" rev-parse feature)"
git -C "$origin" switch -q --detach main
git -C "$origin" merge -q --no-ff -m "pull request merge" feature
git -C "$origin" update-ref refs/pull/1/merge HEAD
git -C "$origin" switch -q main

plan_in() {
  local checkout="$1" pr_head="$2"
  : >"$work/output"
  (
    cd "$checkout"
    GITHUB_OUTPUT="$work/output" EVENT=pull_request BEFORE="" PR_BASE="$base" \
      PR_HEAD="$pr_head" PRIVATE=true GITLEAKS=auto TOKEN=unused RUNNER_OS=Linux \
      "$plan"
  ) >"$work/plan.log" 2>&1
}

shallow="$work/shallow"
git init -q "$shallow"
git -C "$shallow" remote add origin "file://$origin"
git -C "$shallow" fetch -q --no-tags --depth=1 origin refs/pull/1/merge
git -C "$shallow" switch -q --detach FETCH_HEAD

if plan_in "$shallow" "$head"; then
  read -ra log_opts <<<"$(sed -n 's/^log-opts=//p' "$work/output")"
  scanned="$(git -C "$shallow" log -p -U0 "${log_opts[@]}")"
  if grep -q gap-marker <<<"$scanned"; then
    pass "scans commits beyond the first fetch depth of a branch that merged main"
  else
    fail "missed a commit beyond the first fetch depth of a branch that merged main"
  fi
  if grep -q resolution-marker <<<"$scanned"; then
    pass "scans the merge conflict resolution"
  else
    fail "missed the merge conflict resolution"
  fi
else
  fail "planner failed on a reachable pull request: $(cat "$work/plan.log")"
fi

checkout="$work/base-checkout"
git clone -q --no-tags "file://$origin" "$checkout"
missing="$(printf 'missing' | git hash-object --stdin)"
if plan_in "$checkout" "$missing"; then
  fail "passed a pull request whose head cannot be fetched: $(sed -n 's/^log-opts=//p' "$work/output")"
else
  pass "fails a pull request whose head cannot be fetched"
fi

exit $((failures > 0))
