#!/bin/sh
# Read-only probe for issue #133. Run on a real webOS TV via SSH.
# An IAMF mention is evidence to investigate, not proof of native passthrough.
set -u
export LC_ALL=C

printf '%s\n' '=== webOS firmware ==='
if command -v luna-send >/dev/null 2>&1; then
  luna-send -n 1 luna://com.webos.service.tv.systemproperty/getSystemInfo '{"keys":["modelName","firmwareVersion","sdkVersion"]}' 2>/dev/null || :
fi
for f in /etc/os-release /etc/webos-release; do
  [ -r "$f" ] && cat "$f"
done

printf '\n%s\n' '=== Media codec capability files ==='
found=0
for d in /etc/umediaserver /etc/gstreamer-1.0 /etc/media; do
  [ -d "$d" ] || continue
  for f in "$d"/*codec* "$d"/*capabilit* "$d"/*decoder*; do
    [ -f "$f" ] && [ -r "$f" ] || continue
    found=1
    printf '\n--- %s ---\n' "$f"
    grep -inE 'iamf|iacb|eclipsa|AC3 PLUS|EAC3|EC-3' "$f" | cut -c 1-400 | head -n 60 || :
  done
done
[ "$found" -eq 1 ] || printf '%s\n' 'No readable candidate codec capability files.'

printf '\n%s\n' '=== Native player and codec library strings ==='
# Retail firmware usually has no strings(1), so split binaries with tr instead.
scanned=0
scan_binary() {
  [ -f "$1" ] && [ -r "$1" ] && [ ! -L "$1" ] || return 0
  scanned=$((scanned + 1))
  hits=$(tr -c ' -~' '\n' < "$1" | grep -iE 'iamf|iacb|eclipsa|opusInfo' | cut -c 1-400 | head -n 40)
  [ -z "$hits" ] || printf '\n--- %s ---\n%s\n' "$1" "$hits"
}
for d in /usr/lib /usr/lib64 /lib /lib64 /usr/lib/gstreamer-1.0 /usr/lib64/gstreamer-1.0; do
  # Skip symlinked directories and files to reduce duplicate results.
  [ -d "$d" ] && [ ! -L "$d" ] || continue
  for f in "$d"/libplayerAPIs.so* "$d"/lib*[Ss]tarfish*.so* "$d"/lib*cbe*.so* "$d"/lib*iamf*.so* "$d"/lib*IAMF*.so* "$d"/lib*media*pipeline*.so* "$d"/libpf-*.so* "$d"/libmedia-resource-calculator.so* "$d"/libumi.so* "$d"/libgstlgaudiodec.so "$d"/libgstomx.so "$d"/libgst*decproxy*.so*; do
    scan_binary "$f"
  done
done
# This process parses the native Load message, so it may name the codec token.
for f in /usr/bin/starfish-media-pipeline /usr/sbin/starfish-media-pipeline; do
  scan_binary "$f"
done
printf 'Binaries scanned: %s\n' "$scanned"

printf '\n%s\n' '=== GStreamer IAMF elements (if available) ==='
if command -v gst-inspect-1.0 >/dev/null 2>&1; then
  # Disable registry updates; the probe must not change installed codecs.
  GST_REGISTRY_UPDATE=no gst-inspect-1.0 2>/dev/null | grep -iE 'iamf|eclipsa' | head -n 40 || :
else
  printf '%s\n' 'gst-inspect-1.0 unavailable.'
fi

printf '\n%s\n' 'Probe complete. Missing matches do not establish lack of support.'
