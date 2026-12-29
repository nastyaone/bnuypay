#!/bin/bash
set -eu
dir=$(mktemp -d)
g++ -O3 scripts/logo.cpp -o "$dir/logo"
"$dir/logo" > "$dir/logo.raw"
g++ -O3 -fopenmp scripts/sky.cpp -o "$dir/sky"
"$dir/sky" > "$dir/sky.raw"
bun -e 'import sharp from "sharp";await sharp(await Bun.file(process.argv[1]+"/logo.raw").bytes(),{raw:{width:960,height:960,channels:4}}).resize(600).webp({quality:96}).toFile("static/bnuy.webp");await sharp(await Bun.file(process.argv[1]+"/sky.raw").bytes(),{raw:{width:2304,height:1152,channels:3}}).webp({quality:93}).toFile("static/sky.webp")' "$dir"
"$dir/sky" night > "$dir/night.raw"
bun -e 'import sharp from "sharp";const night=sharp(await Bun.file(process.argv[1]+"/night.raw").bytes(),{raw:{width:2304,height:1152,channels:3}});await night.webp({quality:93}).toFile("static/scenes/Cloud-dark.webp");await night.resize(240,180,{fit:"fill"}).webp({quality:90}).toFile("static/scenes/Cloud-dark-thumb.webp")' "$dir"
