#!/bin/sh
set -eu
exec python3 "$(dirname "$0")/editor/print_job.py" --edit "$@"
