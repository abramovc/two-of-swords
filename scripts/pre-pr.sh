#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ -f "$ROOT_DIR/scripts/ensure-node.sh" ]; then
  # shellcheck disable=SC1091
  source "$ROOT_DIR/scripts/ensure-node.sh"
fi

run_step() {
  local label="$1"
  shift

  printf '\n==> %s\n' "$label"
  "$@"
}

run_step "TypeScript" npm run typecheck
run_step "Lint" npm run lint
run_step "Build" npm run build
run_step "Whitespace diff check" git diff --check
run_step "Git status" git status --short --branch
