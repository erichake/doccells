#!/bin/sh
# DocCells file icon (.dcls) on macOS, for DocCells installed as a browser app.
# Install:   curl -fsSL https://doctools.org/apps/doccells/macos-icons.sh | sh
# Uninstall: curl -fsSL https://doctools.org/apps/doccells/macos-icons.sh | sh -s uninstall
# The icon is declared by a small app built here (never downloaded, never launched),
# so Chrome updates leave it in place. Not for .xlsx: macOS ignores any icon declared for a
# type of its own, except by the application that opens it (INSTALLATION.md).
set -e
URL=https://doctools.org/apps/doccells
APP="$HOME/Applications/DocCells Types.app"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

remove() {
  if [ -d "$APP" ]; then "$LSREGISTER" -u "$APP" || true; rm -rf "$APP"; fi
}

case $(defaults read -g AppleLanguages 2>/dev/null | sed -n 2p | tr -d ' ",') in
  fr*) I="Icônes DocCells installées."; R="Icônes DocCells retirées." ;;
  de*) I="DocCells-Symbole installiert."; R="DocCells-Symbole entfernt." ;;
  es*) I="Iconos de DocCells instalados."; R="Iconos de DocCells retirados." ;;
  it*) I="Icone di DocCells installate."; R="Icone di DocCells rimosse." ;;
  nl*) I="DocCells-pictogrammen geïnstalleerd."; R="DocCells-pictogrammen verwijderd." ;;
  pt*) I="Ícones do DocCells instalados."; R="Ícones do DocCells removidos." ;;
  el*) I="Τα εικονίδια DocCells εγκαταστάθηκαν."; R="Τα εικονίδια DocCells αφαιρέθηκαν." ;;
  zh-Hant*) I="已安裝 DocCells 圖示。"; R="已移除 DocCells 圖示。" ;;
  zh*) I="已安装 DocCells 图标。"; R="已移除 DocCells 图标。" ;;
  ar*) I="تم تثبيت أيقونات DocCells."; R="تمت إزالة أيقونات DocCells." ;;
  hi*) I="DocCells आइकन इंस्टॉल हो गए।"; R="DocCells आइकन हटा दिए गए।" ;;
  ru*) I="Значки DocCells установлены."; R="Значки DocCells удалены." ;;
  *) I="DocCells icons installed."; R="DocCells icons removed." ;;
esac

# The Finder keeps the icons it has drawn until it restarts, and the user's icon cache,
# which a restart leaves, keeps those of former declarations.
refresh() {
  rm -rf "$(getconf DARWIN_USER_CACHE_DIR)/com.apple.iconservices"
  killall iconservicesagent
  killall Finder
}

if [ "$1" = uninstall ]; then
  remove
  refresh
  echo "$R"
  exit
fi

T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
B="$T/DocCells Types.app"
mkdir -p "$B/Contents/Resources" "$B/Contents/MacOS"
for e in dcls; do
  curl -fsSL "$URL/file_$e.png" -o "$T/$e.png"
  mkdir "$T/$e.iconset"
  for z in 16 32 128 256 512; do
    sips -z $z $z "$T/$e.png" --out "$T/$e.iconset/icon_${z}x$z.png" >/dev/null
    if [ $z -le 256 ]; then sips -z $((z*2)) $((z*2)) "$T/$e.png" --out "$T/$e.iconset/icon_${z}x$z@2x.png" >/dev/null; fi
  done
  iconutil -c icns "$T/$e.iconset" -o "$B/Contents/Resources/$e.icns"
done
printf '#!/bin/sh\n' > "$B/Contents/MacOS/types"
chmod +x "$B/Contents/MacOS/types"

decl() {
  echo "<dict><key>UTTypeIdentifier</key><string>org.doctools.doccells.$1</string><key>UTTypeDescription</key><string>$2</string><key>UTTypeConformsTo</key><array><string>public.data</string></array><key>UTTypeIconFile</key><string>$1.icns</string><key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>$1</string></array><key>public.mime-type</key><array><string>$3</string></array></dict></dict>"
}
cat > "$B/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.doctools.doccells.types</string>
<key>CFBundleName</key><string>DocCells Types</string>
<key>CFBundleExecutable</key><string>types</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
<key>UTExportedTypeDeclarations</key><array>
$(decl dcls "DocCells" application/x-doccells)
</array></dict></plist>
EOF
codesign --force -s - "$B" 2>/dev/null
remove
mkdir -p "$HOME/Applications"
mv "$B" "$APP"
"$LSREGISTER" -f "$APP"
refresh
echo "$I"
