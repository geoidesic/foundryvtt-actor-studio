#!/usr/bin/env bash
# Bun/npm scripts run in non-interactive bash where `nvm` is not a function.
# Source nvm explicitly, then exec the real command under Node 24.
set -euo pipefail
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm use 24 >/dev/null
fi
exec "$@"
