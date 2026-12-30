#!/bin/bash
cd "$(dirname "$0")/.." || exit 1
AMH_SHARED_FILE=/tmp/amh-check-room3.json exec /Users/ruby/.nvm/versions/node/v24.21.0/bin/node scripts/check_shared_room.mjs
