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
  if grep -qx gitleaks=true "$work/output"; then
    pass "enables Gitleaks on a private repository"
  else
    fail "did not enable Gitleaks on a private repository"
  fi
  read -ra log_opts <<<"$(sed -n 's/^log-opts=//p' "$work/output")"
  selected="$(git -C "$shallow" log --format=%H "${log_opts[@]}" --no-patch | sort)"
  expected="$(git -C "$origin" rev-list "$base..$head" | sort)"
  if [ "$selected" = "$expected" ]; then
    pass "selects exactly the pull request commits"
  else
    fail "selected commits other than the pull request commits"
  fi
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

wide="$work/wide"
git init -q -b main "$wide"
{
  printf '%s\n' "commit refs/heads/main" "mark :1" \
    "committer scan <scan@example.invalid> 900000000 +0000" "data 4" "base"
  printf '%s\n' "commit refs/heads/side" "mark :2" \
    "committer scan <scan@example.invalid> 2000000001 +0000" "data 4" "side" \
    "M 644 inline side.txt" "data 18" "early-side-marker"
  printf '%s\n' "commit refs/heads/side" "mark :3" \
    "committer scan <scan@example.invalid> 2000000003 +0000" "data 4" "side" "D side.txt"
  for i in 4 5; do
    printf '%s\n' "commit refs/heads/side" "mark :$i" \
      "committer scan <scan@example.invalid> $((2000000000 + i)) +0000" "data 4" "side"
  done
  printf '%s\n' "commit refs/heads/feature" \
    "committer scan <scan@example.invalid> 1000000000 +0000" "data 4" "wide" "from :1"
  for i in $(seq 20000); do
    printf '%s\n' "commit refs/heads/feature" \
      "committer scan <scan@example.invalid> $((1000000000 + i)) +0000" "data 4" "wide"
  done
  printf '%s\n' "commit refs/heads/feature" \
    "committer scan <scan@example.invalid> 2000000100 +0000" "data 5" "merge" "merge :5"
} | git -C "$wide" fast-import --quiet
git -C "$wide" config uploadpack.allowAnySHA1InWant true
git -C "$wide" tag cut side~2

boundary="$work/boundary-checkout"
git init -q "$boundary"
git -C "$boundary" config maintenance.auto false
git -C "$boundary" remote add origin "file://$wide"
git -C "$boundary" fetch -q --no-tags --shallow-exclude=cut origin feature
git -C "$boundary" switch -q --detach FETCH_HEAD
: >"$work/output"
if (
  cd "$boundary"
  GITHUB_OUTPUT="$work/output" EVENT=pull_request BEFORE="" \
    PR_BASE="$(git -C "$wide" rev-parse main)" PR_HEAD="$(git -C "$wide" rev-parse feature)" \
    PRIVATE=true GITLEAKS=auto TOKEN=unused RUNNER_OS=Linux "$plan"
) >"$work/plan.log" 2>&1; then
  read -ra log_opts <<<"$(sed -n 's/^log-opts=//p' "$work/output")"
  scanned="$(git -C "$boundary" log -p -U0 "${log_opts[@]}")"
  if grep -q early-side-marker <<<"$scanned"; then
    pass "deepens past a shallow boundary listed early in a long range"
  else
    fail "missed commits behind a shallow boundary listed early in a long range"
  fi
else
  fail "planner failed on a range with a shallow boundary: $(cat "$work/plan.log")"
fi

exit $((failures > 0))
