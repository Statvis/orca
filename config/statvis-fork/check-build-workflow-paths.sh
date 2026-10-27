#!/usr/bin/env bash
# Statvis fork: fail when statvis-fork-build.yml calls a script or pnpm task upstream moved or renamed
# (v1.4.256 moved config/scripts/*.mjs into subfolders and the mac build died after rebasing cleanly),
# or passes a local workflow/action an input upstream dropped (v1.4.282 removed fast_runners: startup_failure).
set -euo pipefail
cd "$(dirname "$0")/../.."
workflow=.github/workflows/statvis-fork-build.yml
missing=0

for path in $(grep -oE '(\./)?(config|\.github)/[A-Za-z0-9_./-]+' "$workflow" | sed 's#^\./##' | sort -u); do
  if [[ ! -e "$path" ]]; then
    echo "::error file=$workflow::$path no longer exists"
    missing=1
  fi
done

for task in $(grep -oE 'pnpm (run )?[a-z][a-z0-9:-]+' "$workflow" | awk '{print $NF}' | sort -u); do
  case "$task" in install | exec | run) continue ;; esac
  if ! node -e 'process.exit(require("./package.json").scripts?.[process.argv[1]] ? 0 : 1)' "$task"; then
    echo "::error file=$workflow::package.json has no \"$task\" script"
    missing=1
  fi
done

# Why line-based: this runs at sync time before any install, so no YAML parser is available.
if ! node - "$workflow" <<'NODE'
const fs = require('node:fs')
const workflow = process.argv[2]
const indentOf = (line) => line.search(/\S/)
const isContent = (line) => line.trim() !== '' && !line.trim().startsWith('#')

// Keys nested directly under the first line matching `header`, searched from line `from`.
function childKeys(lines, header, from = 0) {
  const start = lines.findIndex((line, i) => i >= from && header.test(line))
  if (start < 0) return { start, keys: [] }
  const keys = []
  let childIndent = -1
  for (const line of lines.slice(start + 1).filter(isContent)) {
    if (indentOf(line) <= indentOf(lines[start])) break
    if (childIndent < 0) childIndent = indentOf(line)
    const key = indentOf(line) === childIndent && /^\s*([\w-]+):/.exec(line)
    if (key) keys.push(key[1])
  }
  return { start, keys }
}

function declaredInputs(target) {
  if (target.startsWith('.github/workflows/')) {
    const lines = fs.readFileSync(target, 'utf8').split('\n')
    const call = lines.findIndex((line) => /^\s+workflow_call:/.test(line))
    if (call < 0) return null
    const end = lines.findIndex((line, i) => i > call && isContent(line) && indentOf(line) <= indentOf(lines[call]))
    return childKeys(end < 0 ? lines.slice(call) : lines.slice(call, end), /^\s+inputs:\s*$/).keys
  }
  const file = ['action.yml', 'action.yaml'].map((name) => `${target}/${name}`).find((path) => fs.existsSync(path))
  return file ? childKeys(fs.readFileSync(file, 'utf8').split('\n'), /^inputs:\s*$/).keys : null
}

const lines = fs.readFileSync(workflow, 'utf8').split('\n')
let failed = false
lines.forEach((line, i) => {
  const uses = /^(\s*(?:- )?)uses:\s*\.\/(\.github\/\S+)/.exec(line)
  if (!uses) return
  const column = uses[1].length
  const next = lines.findIndex((other, j) => j > i && isContent(other) && indentOf(other) < column)
  const block = lines.slice(i + 1, next < 0 ? lines.length : next)
  const passed = childKeys(block, new RegExp(`^ {${column}}with:\\s*$`)).keys
  const declared = declaredInputs(uses[2])
  if (!declared) return
  for (const input of passed.filter((name) => !declared.includes(name))) {
    console.log(`::error file=${workflow},line=${i + 1}::${uses[2]} no longer declares the "${input}" input`)
    failed = true
  }
})
process.exit(failed ? 1 : 0)
NODE
then
  missing=1
fi

if (( missing )); then
  echo "::error::Update $workflow to match upstream's current paths and inputs (see upstream's release-mac-build.yml)." >&2
fi
exit "$missing"
