#!/bin/bash
# 한 번만 실행하면 돼요: 매일 06:07에 update.sh가 돌도록 Mac에 등록해요.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE_DIR="$(dirname "$(command -v node)")"
LABEL="com.ziro0914.cvs-deals-data"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
chmod +x "$DIR/update.sh"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/update.sh</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$NODE_DIR:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string></dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>7</integer></dict>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "등록했어요. 매일 06:07에 실행돼요 (Mac이 잠자고 있었다면 깨어날 때 실행)."
echo "지금 한 번 실행해 볼게요..."
bash "$DIR/update.sh"; tail -5 "$DIR/update.log"
