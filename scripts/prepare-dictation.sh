#!/usr/bin/env bash
set -euo pipefail
name=vosk-model-small-fr-0.22
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL --retry 2 --max-time 180 "https://alphacephei.com/vosk/models/$name.zip" -o "$work/fr.zip"
echo "cabf6180e177eb9b3a9a9d43a437bd5e549f3a7d09525e5d69a3fed787be12ad  $work/fr.zip" | sha256sum --check
unzip -q "$work/fr.zip" -d "$work"
mv "$work/$name" "$work/model"
mkdir -p dist/dictee
tar -czf "dist/dictee/$name.tar.gz" -C "$work" model
