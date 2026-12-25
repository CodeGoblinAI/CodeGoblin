#!/usr/bin/env bash
# Signs the Mac program with the Developer ID certificate and has Apple check it (notarization). Runs on a Mac in the
# publish workflow, on a machine that is thrown away afterwards. Without the secrets it says so and changes nothing.
# Entitlements (npm/mac-entitlements.plist): Bun compiles JavaScript as it runs, and voice input loads its own library.
set -euo pipefail
program="${1:?which program}"
if [ -z "${MAC_CERT_P12:-}" ] || [ -z "${APPLE_API_KEY_P8:-}" ]; then
  echo "No signing secrets here: the Mac program stays unsigned, and will not be published."
  echo "signed=false" >> "${GITHUB_OUTPUT:-/dev/null}"; exit 0
fi
work="$(mktemp -d)"; chain="$work/sign.keychain-db"; chain_password="$(openssl rand -hex 16)"
security create-keychain -p "$chain_password" "$chain"
security set-keychain-settings -lut 3600 "$chain"
security unlock-keychain -p "$chain_password" "$chain"
printf '%s' "$MAC_CERT_P12" | base64 --decode > "$work/cert.p12"
security import "$work/cert.p12" -k "$chain" -P "$MAC_CERT_PASSWORD" -T /usr/bin/codesign
# Apple's own certificate between ours and its root; codesign needs the whole chain.
curl -fsS --retry 3 -o "$work/g2.cer" https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer
security import "$work/g2.cer" -k "$chain" || true
security set-key-partition-list -S apple-tool:,apple: -s -k "$chain_password" "$chain" >/dev/null
security list-keychains -d user -s "$chain" "$HOME/Library/Keychains/login.keychain-db"
identity="$(security find-identity -v -p codesigning "$chain" | awk '/Developer ID Application/ {print $2; exit}')"
[ -n "$identity" ] || { echo "::error::The certificate is not a usable Developer ID Application one."; security find-identity -p codesigning "$chain"; exit 1; }

chmod +x "$program"
codesign --force --options runtime --timestamp --identifier io.codegoblin.cli \
  --entitlements "$(dirname "$0")/../npm/mac-entitlements.plist" --sign "$identity" --keychain "$chain" "$program"
codesign --verify --strict --verbose=2 "$program"

printf '%s' "$APPLE_API_KEY_P8" > "$work/key.p8"
ditto -c -k "$program" "$work/program.zip"
answer="$(xcrun notarytool submit "$work/program.zip" --key "$work/key.p8" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER_ID" --wait --timeout 40m --output-format json)" || true
echo "$answer"
status="$(printf '%s' "$answer" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("status",""))' 2>/dev/null || true)"
if [ "$status" != "Accepted" ]; then
  id="$(printf '%s' "$answer" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("id",""))' 2>/dev/null || true)"
  [ -n "$id" ] && xcrun notarytool log "$id" --key "$work/key.p8" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER_ID" || true
  echo "::error::Apple did not accept the Mac program (${status:-no answer})."; exit 1
fi
codesign --verify --strict --check-notarization -R="notarized" --verbose=2 "$program"
echo "signed=true" >> "${GITHUB_OUTPUT:-/dev/null}"
echo "Signed, and accepted by Apple."
