#!/bin/sh
set -eu
cd "$(git rev-parse --show-toplevel)"
git diff --check HEAD
node --check site/mcp-gateway.js
node --check site/license-worker.js
npm run typecheck
npm test
