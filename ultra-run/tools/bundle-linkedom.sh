#!/bin/bash
# Makes vendor/linkedom.cjs: linkedom 0.18 and its parsers (htmlparser2, entities, cssom, ...) as one CommonJS file, which ultra-run.mjs
# loads instead of node_modules/linkedom when it is there (FAST START, 16 Dec 2026: 1.3 s instead of 2.7 s on the R36 Ultra).
# Run it again after linkedom changes in package.json. Licence comments are kept at the end of the file.
set -e
cd "$(dirname "$0")/.."
npx -y esbuild@0.24.0 node_modules/linkedom/cjs/index.js --bundle --platform=node --format=cjs --minify-syntax --legal-comments=eof --outfile=vendor/linkedom.cjs
