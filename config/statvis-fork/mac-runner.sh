#!/bin/bash
# Lends this Mac to one "Statvis fork build" run that was dispatched with self_hosted_mac=true.
# Setup, use and what protects the Mac: config/statvis-fork/mac-runner.md
set -euo pipefail

REPO=Statvis/orca
WORKFLOW=.github/workflows/statvis-fork-build.yml
BRANCH=statvis/main
LABEL=statvis-mac
RUNNER_USER=statvis-runner
RUNNER_HOME=/Users/$RUNNER_USER
# GitHub stops sending jobs to a runner 30 days after a newer release; bump both lines together.
RUNNER_VERSION=2.338.2
RUNNER_SHA256=25a065af409ffa317ab4d5a3b614dd15fc9c40f2172bc1b35a1b1258e919a388
RUNNER_URL=https://github.com/actions/runner/releases/download/v$RUNNER_VERSION/actions-runner-osx-arm64-$RUNNER_VERSION.tar.gz
XCODE=/Applications/Xcode.app/Contents/Developer
# GitHub's image has this Developer ID intermediate in its System keychain; codesign needs it for the chain.
APPLE_CA_URL=https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer
APPLE_CA_SHA256=f16cd3c54c7f83cea4bf1a3e6a0819c8aaa8e4a1528fd144715f350643d2df3a
GH_BINARY=/opt/homebrew/bin/gh
MIN_FREE_GB=30
GRANT_SECONDS=3000 # registration and removal tokens last an hour
POLL_SECONDS=75    # the unauthenticated API allows 60 requests an hour
JOB_START_SECONDS=600

die() { echo "mac-runner: $*" >&2; exit 1; }
note() { echo "[mac-runner $(date +%H:%M:%S)] $*"; }

usage() {
  cat <<EOF
usage: mac-runner.sh grant [--dry-run] <run-id>   as yourself: check the repo and the run, put one-hour tokens on the clipboard
       mac-runner.sh check                        as $RUNNER_USER: check this Mac and account, contact nothing
       mac-runner.sh run                          as $RUNNER_USER: paste the grant, run the Mac jobs, clean up
EOF
}

# The repo is public, so both accounts check the run without credentials.
public_api() { curl -fsS --proto '=https' --retry 2 -H 'Accept: application/vnd.github+json' "https://api.github.com/$1"; }

verify_run() {
  local run=$1 got want
  got=$(public_api "repos/$REPO/actions/runs/$run" |
    jq -r '[.event, .head_branch, .head_repository.full_name, .path, (.status == "completed")] | map(tostring) | join(" ")') ||
    die "could not read run $run"
  want="workflow_dispatch $BRANCH $REPO $WORKFLOW false"
  [[ "$got" == "$want" ]] || die "run $run is '$got', expected '$want'"
}

# --- as yourself ---------------------------------------------------------------------------------

grant() {
  local dry_run=0 run policy leftover latest registration removal
  if [[ "${1:-}" == --dry-run ]]; then dry_run=1; shift; fi
  run=${1:-}
  [[ $# == 1 && "$run" =~ ^[0-9]+$ ]] || { usage >&2; exit 2; }
  [[ "$(id -un)" != "$RUNNER_USER" ]] || die "run grant as yourself: $RUNNER_USER must have no gh login"

  policy=$(gh api "repos/$REPO/actions/permissions/fork-pr-contributor-approval" --jq .approval_policy) ||
    die "could not read the fork pull request approval policy"
  [[ "$policy" == all_external_contributors ]] || die "refusing: $REPO approval policy is '$policy', not 'all_external_contributors'.
Set it under Settings > Actions > General > Require approval for all external contributors."
  leftover=$(gh api --paginate "repos/$REPO/actions/runners" --jq '.runners[] | "\(.id) \(.name) (\(.status))"') ||
    die "could not list the repo's runners"
  [[ -z "$leftover" ]] || die "refusing: the repo already has self-hosted runners:
$leftover
Delete a leftover with: gh api -X DELETE repos/$REPO/actions/runners/<id>"
  verify_run "$run"
  latest=$(gh api repos/actions/runner/releases/latest --jq .tag_name || true)
  [[ "$latest" == "v$RUNNER_VERSION" ]] || note "warning: pinned runner is v$RUNNER_VERSION, latest is ${latest:-unknown}"
  if ((dry_run)); then
    note "run $run and the repo pass; dry run, no tokens created"
    return
  fi

  registration=$(gh api -X POST "repos/$REPO/actions/runners/registration-token" --jq .token)
  removal=$(gh api -X POST "repos/$REPO/actions/runners/remove-token" --jq .token)
  printf 'statvis-grant-1 %s %s %s %s %s' "$run" "$policy" "$(date +%s)" "$registration" "$removal" | pbcopy
  note "grant for run $run is on the clipboard; paste it at the $RUNNER_USER prompt within $((GRANT_SECONDS / 60)) minutes"
}

# --- as the runner user --------------------------------------------------------------------------

require_runner_user() {
  [[ "$(id -un)" == "$RUNNER_USER" && "$HOME" == "$RUNNER_HOME" ]] || die "only $RUNNER_USER may do this"
}

# Jobs inherit this environment: nothing from a login profile, Homebrew or mise.
enter_clean_environment() {
  [[ "${STATVIS_CLEAN_ENV:-}" == 1 ]] && return
  local sdk
  sdk=$(DEVELOPER_DIR=$XCODE xcrun --sdk macosx --show-sdk-path 2>/dev/null) || sdk=
  # Why SDKROOT: with DEVELOPER_DIR alone, xcrun still prefers the command line tools' newer SDK, which Xcode's ld can't link.
  exec /usr/bin/env -i STATVIS_CLEAN_ENV=1 HOME="$HOME" USER="$(id -un)" LOGNAME="$(id -un)" SHELL=/bin/bash \
    TERM="${TERM:-dumb}" LANG=en_US.UTF-8 TMPDIR="$(getconf DARWIN_USER_TEMP_DIR)" \
    PATH="$HOME/ci/bin:/usr/bin:/bin:/usr/sbin:/sbin" DEVELOPER_DIR=$XCODE SDKROOT="$sdk" /bin/bash "$SELF" "$@"
}

preflight() {
  local problems=0 home file free
  problem() { echo "  - $*" >&2; problems=1; }
  [[ "$(uname -s)/$(uname -m)" == Darwin/arm64 ]] || problem "this is not an Apple silicon Mac"
  [[ "$(id -un)" == "$RUNNER_USER" && "$HOME" == "$RUNNER_HOME" ]] || problem "user is $(id -un) with home $HOME, not $RUNNER_USER with $RUNNER_HOME"
  if id -Gn | tr ' ' '\n' | grep -qx admin; then problem "this account is an administrator"; fi
  if sudo -n true 2>/dev/null; then problem "this account has passwordless sudo"; fi
  [[ ! -w "$SELF" && ! -w "$(dirname "$SELF")" ]] || problem "this account can modify $SELF; install it root-owned"
  for home in /Users/*; do
    [[ "$home" == "$HOME" || "$home" == /Users/Shared ]] && continue
    if [[ -r "$home" || -x "$home" ]]; then problem "this account can enter $home; its owner should run: chmod 700 $home"; fi
  done
  for file in .ssh .config/gh .netrc .git-credentials .npmrc .docker/config.json .aws .gnupg; do
    [[ ! -e "$HOME/$file" ]] || problem "this account has credentials or login config: ~/$file"
  done
  [[ -d "$XCODE" && "${SDKROOT:-}" == "$XCODE"/* && -d "${SDKROOT:-}" ]] || problem "no macOS SDK under $XCODE"
  xcrun --sdk macosx clang --version >/dev/null 2>&1 || problem "Xcode's clang does not run (licence or first launch not finished?)"
  [[ -x "$GH_BINARY" ]] || problem "$GH_BINARY is missing; build-mac publishes with gh"
  free=$(df -g "$HOME" | awk 'NR == 2 { print $4 }')
  ((free >= MIN_FREE_GB)) || problem "only ${free}GB free, need ${MIN_FREE_GB}GB"
  ((problems == 0)) || return 1
}

read_grant() {
  local line magic policy
  # Not a command line argument or a file: those are readable by other processes.
  read -rsp "Paste the grant from 'mac-runner.sh grant' (hidden): " line || true
  echo
  read -r magic RUN_ID policy GRANTED_AT REGISTRATION_TOKEN REMOVAL_TOKEN <<<"$line" || true
  [[ "$magic" == statvis-grant-1 && "$RUN_ID" =~ ^[0-9]+$ && "$GRANTED_AT" =~ ^[0-9]+$ &&
    "$REGISTRATION_TOKEN" =~ ^[A-Za-z0-9_-]+$ && "$REMOVAL_TOKEN" =~ ^[A-Za-z0-9_-]+$ ]] || die "that is not a grant"
  [[ "$policy" == all_external_contributors ]] || die "the grant was not made under the all_external_contributors policy"
  grant_is_fresh || die "the grant has expired; make a new one"
}

grant_is_fresh() { (($(date +%s) - GRANTED_AT < GRANT_SECONDS)); }

# Sets QUEUED_JOB to this run's next job waiting for the label, or to nothing when the run is over.
wait_for_queued_job() {
  local answer status
  QUEUED_JOB=
  note "waiting for run $RUN_ID to queue a $LABEL job (offline until then)"
  while :; do
    if status=$(public_api "repos/$REPO/actions/runs/$RUN_ID" | jq -r .status) &&
      answer=$(public_api "repos/$REPO/actions/runs/$RUN_ID/jobs?filter=latest&per_page=100" |
        jq -r --arg label "$LABEL" 'first(.jobs[] | select(.status == "queued" and (.labels | index($label))) | .name) // empty'); then
      if [[ -n "$answer" ]]; then QUEUED_JOB=$answer; return; fi
      if [[ "$status" == completed ]]; then return; fi
    else
      note "GitHub API not readable, retrying"
    fi
    sleep "$POLL_SECONDS"
  done
}

write_job_hook() {
  # Runs before any workflow step. An exit code is not enough (steps can say always()), so a wrong job's worker is killed.
  cat >"$CI/hook.sh" <<EOF
#!/bin/bash
PATH=/usr/bin:/bin:/usr/sbin:/sbin
got="\$GITHUB_REPOSITORY \$GITHUB_EVENT_NAME \$GITHUB_RUN_ID \$GITHUB_WORKFLOW_REF"
if [[ "\$got" == "$REPO workflow_dispatch $RUN_ID $REPO/$WORKFLOW@refs/heads/$BRANCH" ]]; then
  touch "$CI/accepted"
  exit 0
fi
echo "\$got" >"$CI/rejected"
pkill -KILL -U "\$(id -u)" -x 'Runner\.(Listener|Worker)'
exit 1
EOF
  chmod 500 "$CI/hook.sh"
}

setup_signing_keychain() {
  local keychain=$HOME/Library/Keychains/statvis-apple-ca.keychain-db
  mkdir -p "$HOME/Library/Keychains" "$HOME/Library/Preferences"
  curl -fsS --proto '=https' --retry 3 -o "$CI/apple-ca.cer" "$APPLE_CA_URL"
  echo "$APPLE_CA_SHA256  $CI/apple-ca.cer" | shasum -a 256 -c - >/dev/null || die "Apple intermediate certificate checksum mismatch"
  security create-keychain -p '' "$keychain"
  security import "$CI/apple-ca.cer" -k "$keychain" >/dev/null
  security list-keychains -d user -s "$keychain"
}

# electron-builder keeps the Developer ID key in a temp keychain; an interrupted job leaves it behind.
remove_keychains() {
  local keychain
  require_runner_user
  for keychain in "$TMPDIR"/*.keychain "$TMPDIR"/*.keychain-db "$HOME"/Library/Keychains/*.keychain-db; do
    [[ -e "$keychain" && "${keychain##*/}" != login.keychain-db ]] || continue
    security delete-keychain "$keychain" 2>/dev/null || rm -f "$keychain"
  done
  security list-keychains -d user -s "$HOME/Library/Keychains/login.keychain-db" 2>/dev/null || true
}

# Everything of this user's except this script's own ancestors, caffeinate and Apple's per-user agents.
stray_pids() {
  local keep=" $$ ${CAFFEINATE_PID:-} " pid=$$ command
  while pid=$(ps -o ppid= -p "$pid" | tr -d ' ') && [[ -n "$pid" ]] && ((pid > 1)); do keep+="$pid "; done
  ps -U "$(id -u)" -o pid=,comm= | while read -r pid command; do
    case "$command" in /System/* | /usr/libexec/* | /usr/sbin/*) continue ;; esac
    [[ "$keep" == *" $pid "* ]] || echo "$pid"
  done
}

reap_processes() {
  local pid
  require_runner_user
  for pid in $(stray_pids); do kill -KILL "$pid" 2>/dev/null || true; done
}

# The account exists only for this, so anything a job left in its home goes, hidden files included.
reset_home() {
  local entry
  require_runner_user
  reap_processes
  remove_keychains
  crontab -r 2>/dev/null || true
  while IFS= read -r -d '' entry; do
    case "${entry##*/}" in
      Applications | Desktop | Documents | Downloads | Library | Movies | Music | Pictures | Public | .CFUserTextEncoding | .Trash) ;;
      *) rm -rf "$entry" 2>/dev/null || true ;;
    esac
  done < <(find "${HOME:?}" -mindepth 1 -maxdepth 1 -print0)
  rm -rf "$HOME"/Library/{Caches,LaunchAgents,pnpm,Preferences/pnpm,Logs} "$HOME/Library/Application Support"/[Oo]rca* 2>/dev/null || true
  rm -rf "${TMPDIR:?}"/* 2>/dev/null || true
}

prepare_runner() {
  reset_home
  mkdir -p "$CI/bin" "$CI/runner"
  chmod 700 "$CI"
  # One symlink instead of Homebrew on PATH; the job passes it GH_TOKEN.
  ln -s "$GH_BINARY" "$CI/bin/gh"
  note "downloading actions/runner $RUNNER_VERSION"
  curl -fsSL --proto '=https' --retry 3 -o "$CI/runner.tar.gz" "$RUNNER_URL"
  echo "$RUNNER_SHA256  $CI/runner.tar.gz" | shasum -a 256 -c - >/dev/null || die "actions/runner checksum mismatch"
  tar xzf "$CI/runner.tar.gz" -C "$CI/runner"
  write_job_hook
  setup_signing_keychain
}

register_runner() {
  # The env form keeps the token out of ps. --no-default-labels: only a job naming the label can match.
  (cd "$CI/runner" && ACTIONS_RUNNER_INPUT_TOKEN=$REGISTRATION_TOKEN ./config.sh --unattended --ephemeral --disableupdate \
    --url "https://github.com/$REPO" --name "statvis-mac-$RUN_ID-$$" --labels "$LABEL" --no-default-labels \
    --work "$HOME/work" --replace </dev/null)
}

unregister_runner() {
  # The runner deletes .runner itself once its one job is done and GitHub has dropped it.
  [[ -e "$CI/runner/.runner" ]] || return 0
  local id
  id=$(grep -oE '"agentId": *[0-9]+' "$CI/runner/.runner" | grep -oE '[0-9]+$' || true)
  (cd "$CI/runner" && ACTIONS_RUNNER_INPUT_TOKEN=$REMOVAL_TOKEN ./config.sh remove </dev/null) && return
  note "COULD NOT UNREGISTER. As yourself run: gh api -X DELETE repos/$REPO/actions/runners/${id:-<id>}"
}

run_one_job() {
  local deadline
  prepare_runner
  register_runner
  # setsid: the job gets no controlling terminal to type into, and Ctrl-C reaches it only through cleanup.
  ACTIONS_RUNNER_HOOK_JOB_STARTED=$CI/hook.sh /usr/bin/perl -MPOSIX=setsid \
    -e '$SIG{INT} = $SIG{QUIT} = "DEFAULT"; setsid() >= 0 or die "setsid: $!"; exec @ARGV or die "exec: $!"' "$CI/runner/run.sh" \
    </dev/null &
  RUNNER_PID=$!
  deadline=$(($(date +%s) + JOB_START_SECONDS))
  while kill -0 "$RUNNER_PID" 2>/dev/null; do
    if [[ ! -e "$CI/accepted" ]] && (($(date +%s) > deadline)); then die "no job started within $((JOB_START_SECONDS / 60)) minutes"; fi
    sleep 2
  done
  wait "$RUNNER_PID" || true
  RUNNER_PID=
  if [[ -e "$CI/rejected" ]]; then die "REFUSED a job that is not from run $RUN_ID: $(cat "$CI/rejected")"; fi
  [[ -e "$CI/accepted" ]] || die "the runner stopped without taking a job"
  unregister_runner
}

stop_runner() {
  [[ -n "${RUNNER_PID:-}" ]] || return 0
  local tries=0
  kill -INT -- "-$RUNNER_PID" 2>/dev/null || true
  while kill -0 "$RUNNER_PID" 2>/dev/null && ((tries++ < 20)); do sleep 1; done
  kill -KILL -- "-$RUNNER_PID" 2>/dev/null || true
  RUNNER_PID=
}

cleanup() {
  trap '' INT TERM HUP
  set +e
  note "cleaning up"
  stop_runner
  unregister_runner
  reset_home
  [[ -z "${CAFFEINATE_PID:-}" ]] || kill "$CAFFEINATE_PID" 2>/dev/null
}

run() {
  CI=$HOME/ci RUNNER_PID='' CAFFEINATE_PID='' RUN_ID='' GRANTED_AT='' REGISTRATION_TOKEN='' REMOVAL_TOKEN=''
  preflight || die "fix the problems above first"
  read_grant
  verify_run "$RUN_ID"
  trap cleanup EXIT
  trap 'exit 130' INT TERM HUP
  caffeinate -ims -w $$ &
  CAFFEINATE_PID=$!
  local jobs=0
  # persistence then build-mac; only build-mac when GitHub reuses the day's cached template.
  while ((jobs++ < 2)); do
    wait_for_queued_job
    [[ -n "$QUEUED_JOB" ]] || { note "run $RUN_ID has ended"; break; }
    if ! grant_is_fresh; then
      reset_home
      local pinned_run=$RUN_ID
      note "the tokens expired; make a new grant for run $RUN_ID"
      read_grant
      [[ "$RUN_ID" == "$pinned_run" ]] || die "the new grant is for run $RUN_ID, not $pinned_run"
    fi
    note "taking '$QUEUED_JOB'"
    run_one_job
    note "'$QUEUED_JOB' finished; see https://github.com/$REPO/actions/runs/$RUN_ID"
    reset_home
    [[ "$QUEUED_JOB" != build-mac ]] || break
  done
}

main() {
  local command=${1:-}
  [[ $# == 0 ]] || shift
  case "$command" in
    grant) grant "$@" ;;
    check | run)
      [[ $# == 0 ]] || { usage >&2; exit 2; }
      enter_clean_environment "$command"
      cd /
      umask 022 # GitHub's; a tighter one would end up in the packaged app's file modes
      if [[ "$command" == run ]]; then run; else preflight && note "this Mac and account pass"; fi
      ;;
    -h | --help | help) usage ;;
    *) usage >&2; exit 2 ;;
  esac
}

SELF=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)/$(basename "${BASH_SOURCE[0]}")
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
