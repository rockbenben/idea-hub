#!/usr/bin/env bash
# Render the brand assets from their HTML sources into web/public/.
#
#   scripts/logo.html    -> logo.png, apple-touch-icon.png, favicon.png
#   scripts/og-card.html -> og-card.png
#
# Everything renders oversampled and is downsampled with Lanczos, because the
# marks carry ink grain that aliases badly at 1x. Fonts come from Google Fonts,
# so this needs network access.
#
# Usage: scripts/render-brand.sh [path-to-chrome]
set -euo pipefail

cd "$(dirname "$0")/.."
# On Git Bash, plain `pwd` yields an MSYS path (/d/...) that neither Chrome's
# file:// handler nor Windows Python can open. `pwd -W` gives D:/... there and
# is absent elsewhere, where plain pwd is already correct.
ROOT=$(pwd -W 2>/dev/null || pwd)
PUB="$ROOT/web/public"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

CHROME=${1:-}
if [ -z "$CHROME" ]; then
  for c in \
    "/c/Program Files/Google/Chrome/Application/chrome.exe" \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "$(command -v google-chrome || true)" \
    "$(command -v chromium || true)"; do
    [ -x "$c" ] && CHROME="$c" && break
  done
fi
[ -n "$CHROME" ] || { echo "Chrome not found; pass its path as \$1" >&2; exit 1; }

# shot <out> <w> <h> <scale> <url> [--transparent]
shot() {
  local out=$1 w=$2 h=$3 scale=$4 url=$5 extra=${6:-}
  "$CHROME" --headless --disable-gpu --hide-scrollbars $extra \
    --force-device-scale-factor="$scale" --window-size="$w,$h" \
    --virtual-time-budget=9000 --user-data-dir="$TMP/profile-$out" \
    --screenshot="$TMP/$out.png" "$url" >/dev/null 2>&1
}

LOGO="file:///$ROOT/scripts/logo.html"
CARD="file:///$ROOT/scripts/og-card.html"

# --- Icons first -------------------------------------------------------------
# og-card.html embeds web/public/logo.png as its seal, so the icons must be
# written before the card is screenshotted. Rendering them together would bake
# the *previous* seal into every new card.
shot full  512 512 2 "$LOGO?v=full" --default-background-color=00000000
shot tile  180 180 4 "$LOGO?v=tile"
shot small  64  64 8 "$LOGO?v=small"

python - "$TMP" "$PUB" <<'PY'
import sys
from PIL import Image

tmp, pub = sys.argv[1], sys.argv[2]

# The seal is a single ink colour; only coverage varies. Flattening RGB to that
# constant leaves PNG only the alpha channel to compress, which roughly halves it.
full = Image.open(f"{tmp}/full.png").resize((512, 512), Image.LANCZOS)
r, g, b = (Image.new("L", full.size, v) for v in (196, 58, 42))
Image.merge("RGBA", (r, g, b, full.getchannel("A"))).save(f"{pub}/logo.png", optimize=True)

# iOS composites transparency onto black and applies its own mask, so this one
# is opaque kraft with the stamp pressed on it.
Image.open(f"{tmp}/tile.png").convert("RGB").resize((180, 180), Image.LANCZOS) \
    .save(f"{pub}/apple-touch-icon.png", optimize=True)

Image.open(f"{tmp}/small.png").convert("RGB").resize((64, 64), Image.LANCZOS) \
    .quantize(colors=64, dither=Image.NONE).save(f"{pub}/favicon.png", optimize=True)
PY

# --- Then the card, which stamps the seal just written ------------------------
shot card 1200 630 2 "$CARD"

python - "$TMP" "$PUB" <<'PY'
import sys
from PIL import Image

tmp, pub = sys.argv[1], sys.argv[2]

# Flat artwork: a 256-colour palette is visually identical and ~3x smaller.
Image.open(f"{tmp}/card.png").convert("RGB").resize((1200, 630), Image.LANCZOS) \
    .quantize(colors=256, dither=Image.NONE).save(f"{pub}/og-card.png", optimize=True)

for n in ("logo.png", "apple-touch-icon.png", "favicon.png", "og-card.png"):
    im = Image.open(f"{pub}/{n}")
    print(f"  {n:22} {im.mode:5} {im.size[0]}x{im.size[1]}")
PY

echo "brand assets written to web/public/"
