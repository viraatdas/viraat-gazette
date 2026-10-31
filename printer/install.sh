#!/usr/bin/env bash
# Install the morning print job on the computer next to the printer.
#
#   curl -fsSL https://raw.githubusercontent.com/viraatdas/viraat-gazette/main/printer/install.sh | bash
#   curl -fsSL .../install.sh | bash -s -- --printer "Brother_HL_L2350DW" --time 06:45 --one-sided
#
# macOS gets a launchd agent; Linux (a Raspberry Pi, say) gets a crontab line.
# Either way it runs print-gazette.sh once a morning. A Mac that is asleep at
# the set time prints when it wakes. Run again to change settings; --uninstall
# removes it.
set -euo pipefail

REPO="viraatdas/viraat-gazette"
HOME_DIR="$HOME/.viraat-gazette"
LABEL="dev.viraat.gazette"
PRINTER=""
TIME="07:00"
SIDES="two-sided-long-edge"
UNINSTALL=0

while [ $# -gt 0 ]; do
  case "$1" in
    --printer) PRINTER="$2"; shift ;;
    --time) TIME="$2"; shift ;;
    --one-sided) SIDES="one-sided" ;;
    --uninstall) UNINSTALL=1 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

HOUR=$((10#${TIME%%:*}))
MINUTE=$((10#${TIME##*:}))
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ "$UNINSTALL" = 1 ]; then
  if [ "$(uname)" = Darwin ]; then
    launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
    rm -f "$PLIST"
  else
    (crontab -l 2>/dev/null | grep -v 'print-gazette.sh') | crontab -
  fi
  echo "Removed the morning print job. ($HOME_DIR is left in place.)"
  exit 0
fi

command -v lp >/dev/null || { echo "lp not found: this needs CUPS (built into macOS; apt install cups-client on Linux)." >&2; exit 1; }

mkdir -p "$HOME_DIR"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [ -n "$HERE" ] && [ -f "$HERE/print-gazette.sh" ]; then
  cp "$HERE/print-gazette.sh" "$HOME_DIR/print-gazette.sh"
else
  curl -fsSL "https://raw.githubusercontent.com/$REPO/main/printer/print-gazette.sh" -o "$HOME_DIR/print-gazette.sh"
fi
chmod +x "$HOME_DIR/print-gazette.sh"

cat > "$HOME_DIR/config" <<EOF
# Read by print-gazette.sh each morning. Edit freely.
GAZETTE_PRINTER="$PRINTER"
GAZETTE_SIDES="$SIDES"
GAZETTE_WAIT_MIN=120
EOF

if [ "$(uname)" = Darwin ]; then
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$HOME_DIR/print-gazette.sh</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>$HOUR</integer>
    <key>Minute</key><integer>$MINUTE</integer>
  </dict>
  <key>StandardOutPath</key><string>$HOME_DIR/print.log</string>
  <key>StandardErrorPath</key><string>$HOME_DIR/print.log</string>
</dict>
</plist>
EOF
  launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
  WHERE="launchd agent $LABEL"
else
  LINE="$MINUTE $HOUR * * * /bin/bash $HOME_DIR/print-gazette.sh >> $HOME_DIR/print.log 2>&1"
  (crontab -l 2>/dev/null | grep -v 'print-gazette.sh'; echo "$LINE") | crontab -
  WHERE="crontab"
fi

echo "The Viraat Gazette will print every morning at $(printf '%02d:%02d' "$HOUR" "$MINUTE") ($WHERE)."
echo "  printer: ${PRINTER:-system default}  ($(lpstat -d 2>/dev/null | sed 's/^system default destination: //' || true))"
echo "  sides:   $SIDES"
echo "  log:     $HOME_DIR/print.log"
echo
echo "Printers this machine knows:"
lpstat -p 2>/dev/null | awk '{print "  " $2}' || echo "  (none found; add one in System Settings > Printers & Scanners)"
echo
echo "Print the latest edition now:  bash $HOME_DIR/print-gazette.sh --force"
if [ "$(uname)" = Darwin ]; then
  echo "To have the Mac wake itself for the paper (optional, asks for your password):"
  echo "  sudo pmset repeat wakeorpoweron MTWRFSU $(printf '%02d:%02d' "$HOUR" "$MINUTE"):00"
fi
