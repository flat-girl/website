#!/bin/sh
set -eu
cd "$(dirname "$0")/../../.."
revision=c5834d682a186c24e42637d7e8b88132d5fb8b2b
base=https://raw.githubusercontent.com/ToastyMallows/wordart-on-demand/$revision/css
dest=.local/wordart-on-demand/css
mkdir -p "$dest/fonts"
curl -fsSL "$base/style.css" -o "$dest/style.css"
curl -fsSL "$base/fonts/MicrosoftSansSerif.woff" -o "$dest/fonts/MicrosoftSansSerif.woff"
