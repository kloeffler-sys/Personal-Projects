#!/bin/bash
set -e
pnpm install --frozen-lockfile
echo "Apply pending SQL migrations before restarting the API. See README.md for new and existing database setup."
