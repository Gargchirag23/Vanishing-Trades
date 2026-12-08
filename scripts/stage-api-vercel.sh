#!/usr/bin/env bash
# Copies what the API needs into a clean folder so it can be deployed to Vercel as one serverless
# function (server/vercel-handler.js behind server/vercel.json). Usage:
#   scripts/stage-api-vercel.sh <empty-target-dir>
# then, inside the target: vercel link, add the env vars from DEPLOY.md, vercel deploy --prod.
set -euo pipefail
target="${1:?usage: stage-api-vercel.sh <target-dir>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$target/api" "$target/server" "$target/shared"
cp -r "$root/server/src" "$target/server/src"
cp "$root/server/vercel-handler.js" "$target/server/"
cp -r "$root/shared/." "$target/shared/"
cp "$root/server/package.json" "$root/server/package-lock.json" "$target/"
cp "$root/server/vercel.json" "$target/"
printf "export { default } from '../server/vercel-handler.js';\n" > "$target/api/index.js"
printf 'node_modules\n.env*\nuploads\n' > "$target/.vercelignore"
echo "Staged API in $target"
