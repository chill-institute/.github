#!/usr/bin/env bash
set -euo pipefail

out() { printf '%s=%s\n' "$1" "$2" >>"$GITHUB_OUTPUT"; }

case "$GITLEAKS" in
  auto | true | false) ;;
  *)
    echo "scan: gitleaks must be auto, true, or false" >&2
    exit 1
    ;;
esac

case "$EVENT" in
  push | pull_request | workflow_dispatch) ;;
  *)
    echo "scan: nothing to do on $EVENT"
    out gitleaks false
    out workflows false
    exit 0
    ;;
esac

if [ "${RUNNER_OS:-Linux}" != Linux ]; then
  echo "scan: Linux runners only" >&2
  exit 1
fi

git_auth() {
  local basic
  basic="$(printf 'x-access-token:%s' "$TOKEN" | base64 | tr -d '\n')"
  git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $basic" "$@"
}

shallow() { [ "$(git rev-parse --is-shallow-repository)" = true ]; }

sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]] && [[ ! "$1" =~ ^0+$ ]]; }
present() { git cat-file -e "$1^{commit}" 2>/dev/null; }

head="$(git rev-parse HEAD)"
from=""
to=""
tips=()
case "$EVENT" in
  push)
    if sha "$BEFORE"; then
      from="$BEFORE"
      to="$head"
      tips=("$head")
    fi
    ;;
  pull_request)
    if sha "$PR_BASE" && sha "$PR_HEAD"; then
      from="$PR_BASE"
      to="$PR_HEAD"
      tips=("$PR_BASE" "$PR_HEAD")
      if ! present "$from" || ! present "$to"; then
        if shallow; then
          git_auth fetch --quiet --no-tags --depth=100 origin "${tips[@]}" || true
        else
          git_auth fetch --quiet --no-tags origin "${tips[@]}" || true
        fi
      fi
      if ! present "$to"; then
        echo "scan: cannot fetch pull request head $to" >&2
        exit 1
      fi
      head="$to"
    fi
    ;;
esac

connected() {
  if [ "$EVENT" = push ]; then
    git merge-base --is-ancestor "$from" "$to" 2>/dev/null
  else
    git merge-base "$from" "$to" >/dev/null 2>&1
  fi
}

truncated() {
  local boundary commits cut cuts
  boundary="$(git rev-parse --git-path shallow)"
  [ -s "$boundary" ] || return 1
  commits="$(git rev-list "$from..$to")" || return 0
  mapfile -t cuts <"$boundary" || return 0
  commits=$'\n'"$commits"$'\n'
  for cut in "${cuts[@]}"; do
    case "$commits" in *$'\n'"$cut"$'\n'*) return 0 ;; esac
  done
  return 1
}

complete() { connected && ! truncated; }

range=""
if [ -n "$from" ]; then
  for _ in 1 2 3 4 5; do
    if complete; then
      range="$from..$to"
      break
    fi
    shallow || break
    git_auth fetch --quiet --no-tags --deepen=100 origin "${tips[@]}"
  done
fi

if [ -z "$range" ] && shallow; then
  git_auth fetch --quiet --no-tags --unshallow origin "$head" "${tips[@]}"
  if [ -n "$from" ] && complete; then
    range="$from..$to"
  fi
fi

if [ "$GITLEAKS" = true ] || { [ "$GITLEAKS" = auto ] && [ "$PRIVATE" = true ]; }; then
  out gitleaks true
else
  out gitleaks false
fi

if [ -z "$range" ]; then
  echo "scan: full history"
  out log-opts "--diff-merges=first-parent $head"
  out workflows true
  exit 0
fi

echo "scan: $range"
out log-opts "--diff-merges=first-parent $range"
changed="$(git diff --name-only --no-renames "$from...$to")"
if grep -Eq '^\.github/|(^|/)action\.ya?ml$|(^|/)\.?zizmor\.ya?ml$|(^|/)\.shellcheckrc$' <<<"$changed"; then
  out workflows true
else
  out workflows false
fi
