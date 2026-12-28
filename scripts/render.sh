#!/bin/bash
set -eu
dir=$(mktemp -d)
g++ -O3 scripts/logo.cpp -o "$dir/logo"
"$dir/logo" > "$dir/logo.raw"
g++ -O3 -fopenmp scripts/sky.cpp -o "$dir/sky"
"$dir/sky" > "$dir/sky.raw"
bun -e 'import sharp from "sharp";await sharp(await Bun.file(process.argv[1]+"/logo.raw").bytes(),{raw:{width:960,height:960,channels:4}}).resize(600).webp({quality:96}).toFile("static/bnuy.webp");await sharp(await Bun.file(process.argv[1]+"/sky.raw").bytes(),{raw:{width:2304,height:1152,channels:3}}).webp({quality:93}).toFile("static/sky.webp")' "$dir"
