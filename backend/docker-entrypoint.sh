#!/bin/sh
# Apply database migrations, then start the given command (the API server by default).
set -eu
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  alembic upgrade head
fi
exec "$@"
