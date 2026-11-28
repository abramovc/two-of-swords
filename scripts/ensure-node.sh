#!/usr/bin/env bash

ensure_node_is_sourced() {
  if [ -n "${BASH_VERSION:-}" ]; then
    [ "${BASH_SOURCE:-$0}" != "$0" ]
    return
  fi

  if [ -n "${ZSH_VERSION:-}" ]; then
    case "${ZSH_EVAL_CONTEXT:-}" in
      *:file*) return 0 ;;
      *) return 1 ;;
    esac
  fi

  return 1
}

ensure_node_fail() {
  printf 'ensure-node: %s\n' "$1" >&2
  return 1
}

ensure_node_script_path() {
  if [ -n "${BASH_VERSION:-}" ]; then
    printf '%s\n' "${BASH_SOURCE[0]}"
    return
  fi

  if [ -n "${ZSH_VERSION:-}" ]; then
    eval 'printf "%s\n" "${(%):-%x}"'
    return
  fi

  printf '%s\n' "$0"
}

ensure_node_repo_root() {
  if command -v git >/dev/null 2>&1; then
    git rev-parse --show-toplevel 2>/dev/null && return
  fi

  ensure_node_script="$(ensure_node_script_path)" || return 1
  printf '%s\n' "$(CDPATH= cd -- "$(dirname -- "$ensure_node_script")/.." && pwd)"
}

ensure_node_main() {
  ensure_node_root="$(ensure_node_repo_root)" ||
    ensure_node_fail "could not determine the repository root." ||
    return 1
  ensure_node_nvmrc="$ensure_node_root/.nvmrc"

  if [ ! -f "$ensure_node_nvmrc" ]; then
    ensure_node_fail "missing .nvmrc at $ensure_node_nvmrc." ||
      return 1
  fi

  ensure_node_requested_version="$(cat "$ensure_node_nvmrc")" ||
    ensure_node_fail "could not read $ensure_node_nvmrc." ||
    return 1

  if ! command -v nvm >/dev/null 2>&1; then
    if [ -s "$HOME/.nvm/nvm.sh" ]; then
      # shellcheck disable=SC1091
      . "$HOME/.nvm/nvm.sh"
    elif [ -s "/opt/homebrew/opt/nvm/nvm.sh" ]; then
      # shellcheck disable=SC1091
      . "/opt/homebrew/opt/nvm/nvm.sh"
    fi
  fi

  if command -v nvm >/dev/null 2>&1; then
    nvm use "$ensure_node_requested_version" >/dev/null ||
      ensure_node_fail "nvm could not use the Node version from .nvmrc." ||
      return 1
  else
    printf 'ensure-node: nvm not found; checking the current shell Node/npm.\n'
  fi

  if ! command -v node >/dev/null 2>&1; then
    ensure_node_fail "node is unavailable. Install/use Node from .nvmrc, then retry." ||
      return 1
  fi

  if ! command -v npm >/dev/null 2>&1; then
    ensure_node_fail "npm is unavailable. Source nvm or run source scripts/ensure-node.sh, then retry." ||
      return 1
  fi

  ensure_node_expected_version="v$ensure_node_requested_version"
  ensure_node_actual_version="$(node -v)" ||
    ensure_node_fail "could not read node version." ||
    return 1
  ensure_node_npm_version="$(npm -v)" ||
    ensure_node_fail "could not read npm version." ||
    return 1

  if [ "$ensure_node_actual_version" != "$ensure_node_expected_version" ]; then
    ensure_node_fail "expected Node $ensure_node_expected_version, found $ensure_node_actual_version." ||
      return 1
  fi

  printf 'ensure-node: Node %s and npm %s are ready.\n' \
    "$ensure_node_actual_version" \
    "$ensure_node_npm_version"
}

ensure_node_main "$@"
ensure_node_status=$?

if [ "$ensure_node_status" -ne 0 ]; then
  if ensure_node_is_sourced; then
    return "$ensure_node_status"
  fi

  exit "$ensure_node_status"
fi
