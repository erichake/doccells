#!/bin/sh
# DocCells file icon (.dcls) on Linux, for DocCells installed as a Chrome app.
# Install:   curl -fsSL https://doctools.org/apps/doccells/linux-icons.sh | sh
# Uninstall: curl -fsSL https://doctools.org/apps/doccells/linux-icons.sh | sh -s uninstall
# Chrome registers the MIME types of the file handlers without icons: a file manager
# shows the hicolor icon named after the type, installed here for the user only.
# Chromium as a snap registers neither the types nor the file argument: declared here.
set -e
URL=https://doctools.org/apps/doccells
DATA=${XDG_DATA_HOME:-$HOME/.local/share}
OWN=$DATA/mime/packages/doccells.xml
SITE=$URL/
TYPES="dcls:application/x-doccells"
# One icon per size: a file manager scaling the 512 px one down to 48 px draws jagged edges.
SIZES="16 24 32 48 64 128 256 512"

case ${LC_ALL:-${LC_MESSAGES:-$LANG}} in
  fr*) I="Icônes DocCells installées."; R="Icônes DocCells retirées."; N="DocCells n’est pas installé depuis Chrome : installez-le depuis $SITE, puis relancez cette commande." ;;
  de*) I="DocCells-Symbole installiert."; R="DocCells-Symbole entfernt."; N="DocCells ist nicht über Chrome installiert: Installieren Sie es über $SITE und führen Sie diesen Befehl dann erneut aus." ;;
  es*) I="Iconos de DocCells instalados."; R="Iconos de DocCells retirados."; N="DocCells no está instalado desde Chrome: instálalo desde $SITE y vuelve a ejecutar este comando." ;;
  it*) I="Icone di DocCells installate."; R="Icone di DocCells rimosse."; N="DocCells non è installato da Chrome: installalo da $SITE, poi esegui di nuovo questo comando." ;;
  nl*) I="DocCells-pictogrammen geïnstalleerd."; R="DocCells-pictogrammen verwijderd."; N="DocCells is niet vanuit Chrome geïnstalleerd: installeer het via $SITE en voer deze opdracht daarna opnieuw uit." ;;
  pt*) I="Ícones do DocCells instalados."; R="Ícones do DocCells removidos."; N="O DocCells não está instalado pelo Chrome: instale-o em $SITE e depois execute este comando de novo." ;;
  el*) I="Τα εικονίδια DocCells εγκαταστάθηκαν."; R="Τα εικονίδια DocCells αφαιρέθηκαν."; N="Το DocCells δεν έχει εγκατασταθεί από το Chrome: εγκαταστήστε το από $SITE και μετά εκτελέστε ξανά αυτή την εντολή." ;;
  zh_TW*|zh_HK*|zh_MO*) I="已安裝 DocCells 圖示。"; R="已移除 DocCells 圖示。"; N="尚未透過 Chrome 安裝 DocCells：請從 $SITE 安裝，然後再次執行此命令。" ;;
  zh*) I="已安装 DocCells 图标。"; R="已移除 DocCells 图标。"; N="尚未通过 Chrome 安装 DocCells：请从 $SITE 安装，然后再次运行此命令。" ;;
  ar*) I="تم تثبيت أيقونات DocCells."; R="تمت إزالة أيقونات DocCells."; N="لم يُثبَّت DocCells من Chrome: ثبّته من $SITE ثم شغّل هذا الأمر مرة أخرى." ;;
  hi*) I="DocCells आइकन इंस्टॉल हो गए।"; R="DocCells आइकन हटा दिए गए।"; N="DocCells, Chrome से इंस्टॉल नहीं है: इसे $SITE से इंस्टॉल करें, फिर यह कमांड दोबारा चलाएँ।" ;;
  ru*) I="Значки DocCells установлены."; R="Значки DocCells удалены."; N="DocCells не установлен из Chrome: установите его с $SITE и выполните эту команду ещё раз." ;;
  *) I="DocCells icons installed."; R="DocCells icons removed."; N="DocCells is not installed from Chrome: install it from $SITE, then run this command again." ;;
esac

# GNOME's desktop icons extensions (Debian's, Ubuntu's) only notice a new icon theme when
# they redraw: restart them.
refresh() {
  xdg-icon-resource forceupdate
  for e in $(gnome-extensions list --enabled 2>/dev/null | grep -x -e ding@rastersoft.com -e desktop-icons@csoriano); do
    gnome-extensions disable "$e"
    gnome-extensions enable "$e"
  done
}

if [ "$1" = uninstall ]; then
  for t in $TYPES; do
    for s in $SIZES; do
      xdg-icon-resource uninstall --noupdate --context mimetypes --size $s "$(echo "${t#*:}" | tr / -)"
    done
  done
  if [ -f "$OWN" ]; then
    rm "$OWN"
    update-mime-database "$DATA/mime"
    for d in $(grep -l '^MimeType=application/x-doccells;application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;$' "$DATA"/applications/chrome-*.desktop 2>/dev/null); do
      sed -i -e '/^MimeType=/d' -e '/^Exec=/s/ %U$//' "$d"
    done
    update-desktop-database "$DATA/applications"
  fi
  refresh
  echo "$R"
  exit
fi

if ! grep -qs application/x-doccells "$DATA"/mime/packages/chrome-*.xml; then
  D=$(grep -lx Name=DocCells "$DATA"/applications/chrome-*.desktop 2>/dev/null | head -1)
  if [ -z "$D" ]; then
    echo "$N"
    exit 1
  fi
  cat > "$OWN" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-doccells"><comment>DocCells</comment><glob pattern="*.dcls"/></mime-type>
</mime-info>
EOF
  update-mime-database "$DATA/mime"
  grep -q ^MimeType= "$D" || sed -i -e '/^Exec=/s/$/ %U/' -e '$a MimeType=application/x-doccells;application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;' "$D"
  update-desktop-database "$DATA/applications"
  xdg-mime default "$(basename "$D")" application/x-doccells
fi
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
for t in $TYPES; do
  for s in $SIZES; do
    f=file_${t%%:*}
    [ $s = 512 ] || f=${f}_$s
    curl -fsSL "$URL/$f.png" > "$T/i.png"
    xdg-icon-resource install --noupdate --context mimetypes --size $s "$T/i.png" "$(echo "${t#*:}" | tr / -)"
  done
done
refresh
echo "$I"
