#!/usr/bin/env bash
# Fetch this morning's Viraat Gazette and send it to the printer.
#
# Run by the launchd agent (macOS) or cron entry (Linux) that install.sh sets
# up, once a morning. Safe to run more than once: an edition is printed once.
#
#   print-gazette.sh            wait for today's edition, print it
#   print-gazette.sh --dry-run  download only, print nothing
#   print-gazette.sh --force    print again even if today's already went out
#   print-gazette.sh --date 2026-10-31
#
# Settings come from ~/.viraat-gazette/config (written by install.sh):
#   GAZETTE_PRINTER   lp destination; empty means the system default printer
#   GAZETTE_SIDES     two-sided-long-edge (one sheet) or one-sided (two sheets)
#   GAZETTE_WAIT_MIN  how long to keep checking for a late edition (default 120)
set -euo pipefail

HOME_DIR="${GAZETTE_HOME:-$HOME/.viraat-gazette}"
[ -f "$HOME_DIR/config" ] && . "$HOME_DIR/config"

REPO="${GAZETTE_REPO:-viraatdas/viraat-gazette}"
PRINTER="${GAZETTE_PRINTER:-}"
SIDES="${GAZETTE_SIDES:-two-sided-long-edge}"
WAIT_MIN="${GAZETTE_WAIT_MIN:-120}"
# The paper is dated by the Pacific calendar, wherever this machine is.
DATE="$(TZ=America/Los_Angeles date +%F)"
DRY_RUN=0
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --force) FORCE=1 ;;
    --date) DATE="$2"; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

mkdir -p "$HOME_DIR/editions"
FILE="$HOME_DIR/editions/viraat-gazette-$DATE.pdf"
URL="https://github.com/$REPO/releases/download/edition-$DATE/viraat-gazette-$DATE.pdf"

if [ "$FORCE" = 0 ] && [ "$DRY_RUN" = 0 ] && [ "$(cat "$HOME_DIR/last-printed" 2>/dev/null)" = "$DATE" ]; then
  log "edition $DATE already printed"
  exit 0
fi

# The build runs at dawn on GitHub's schedule, which can slip; keep checking.
deadline=$(( $(date +%s) + WAIT_MIN * 60 ))
until curl -fsSL --retry 2 -o "$FILE.part" "$URL"; do
  if [ "$(date +%s)" -ge "$deadline" ]; then
    log "no edition for $DATE after ${WAIT_MIN} minutes ($URL)"
    exit 1
  fi
  log "edition $DATE not out yet; checking again in 5 minutes"
  sleep 300
done

if [ "$(head -c 4 "$FILE.part")" != "%PDF" ]; then
  log "downloaded file is not a PDF"
  rm -f "$FILE.part"
  exit 1
fi
mv "$FILE.part" "$FILE"
log "downloaded $FILE"

if [ "$DRY_RUN" = 1 ]; then
  log "dry run: not printing"
  exit 0
fi

lp ${PRINTER:+-d "$PRINTER"} -t "The Viraat Gazette $DATE" \
  -o media=Letter -o sides="$SIDES" -o print-scaling=none "$FILE"
echo "$DATE" > "$HOME_DIR/last-printed"
log "sent edition $DATE to ${PRINTER:-the default printer} ($SIDES)"
