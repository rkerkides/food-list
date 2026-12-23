#!/usr/bin/env bash
# The self-check's own copy of Trapezi: a throwaway Postgres on 5544 and a production build on 3100.
# It never touches the real stack (ports 3000 and 5433).
#   tools/selfcheck/stack.sh up|rebuild|down
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=trapezi-selfcheck-db
PORT=3100
export DATABASE_DRIVER=postgres DATABASE_SSL=false NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
export DATABASE_URL=postgresql://selfcheck:selfcheck@127.0.0.1:5544/selfcheck
export SESSION_SECRET=selfcheck-only-not-a-real-secret-000000 PLACES_PROVIDER=osm GOOGLE_PLACES_API_KEY=
RUNS=tools/selfcheck/runs
mkdir -p "$RUNS"

stop_app() { [ -f "$RUNS/app.pid" ] && kill "$(cat "$RUNS/app.pid")" 2>/dev/null || true; rm -f "$RUNS/app.pid"; }
start_app() {
  npx next start -H 127.0.0.1 -p $PORT > "$RUNS/app.log" 2>&1 &
  echo $! > "$RUNS/app.pid"
  for _ in $(seq 60); do curl -fs "localhost:$PORT/api/health" >/dev/null && { echo "up on $PORT"; return; }; sleep 0.5; done
  echo "app did not become healthy; see $RUNS/app.log"; exit 1
}

case "${1:-}" in
  up)
    docker rm -f $DB >/dev/null 2>&1 || true
    docker run -d --name $DB -e POSTGRES_USER=selfcheck -e POSTGRES_PASSWORD=selfcheck -e POSTGRES_DB=selfcheck \
      -p 127.0.0.1:5544:5432 postgres:16-alpine >/dev/null
    until docker exec $DB pg_isready -U selfcheck -h 127.0.0.1 >/dev/null 2>&1; do sleep 0.5; done
    npm run -s db:migrate
    # Public OpenStreetMap venues only. Prefer the real stack's copy (read-only dump of the two
    # catalogue tables, no user data), because Overpass is often overloaded.
    if docker exec food-list-db-1 true 2>/dev/null; then
      docker exec food-list-db-1 sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --data-only -t osm_places -t osm_catalog_metadata' \
        | docker exec -i $DB psql -q -v ON_ERROR_STOP=1 -U selfcheck -d selfcheck >/dev/null
    else
      npm run -s places:sync -- --if-empty
    fi
    stop_app; npm run -s build > "$RUNS/build.log" 2>&1; start_app ;;
  rebuild) stop_app; npm run -s build > "$RUNS/build.log" 2>&1; start_app ;;
  down) stop_app; docker rm -f $DB >/dev/null ;;
  *) echo "usage: stack.sh up|rebuild|down"; exit 2 ;;
esac
