#!/usr/bin/env bash
#
# Creates the release signing key used to sign the Android APK.
#
# The key is a development credential: it is generated locally, it is not
# shared, and it must be replaced before the app is published anywhere.
#
# Usage: scripts/generate-keystore.sh [password]

set -euo pipefail

MOBILE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KEYSTORE_DIR="$MOBILE_DIR/keystore"
KEYSTORE_PATH="$KEYSTORE_DIR/release.keystore"
PROPERTIES_PATH="$MOBILE_DIR/keystore.properties"
ALIAS="omr-reader"

PASSWORD="${1:-omrreader}"

if [ -f "$KEYSTORE_PATH" ]; then
  echo "The keystore already exists at $KEYSTORE_PATH."
  echo "Delete it first if you want to create a new one."
  exit 1
fi

mkdir -p "$KEYSTORE_DIR"

keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore "$KEYSTORE_PATH" \
  -alias "$ALIAS" \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -storepass "$PASSWORD" \
  -keypass "$PASSWORD" \
  -dname "CN=OMR Reader, OU=Development, O=OMR Eval, L=, ST=, C=US"

cat > "$PROPERTIES_PATH" <<EOF
storeFile=keystore/release.keystore
storePassword=$PASSWORD
keyAlias=$ALIAS
keyPassword=$PASSWORD
EOF

echo
echo "Created $KEYSTORE_PATH"
echo "Wrote $PROPERTIES_PATH"
echo
echo "Keep both files together: the key is needed to update the installed app."
