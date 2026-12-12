# Yunmai SE cutouts

Two product shots of the same scale, cropped, perspective-corrected, and keyed
to a transparent background with ImageMagick 7.

| File | Size | Source |
| --- | --- | --- |
| `yunmai-se-front.png` | 1296×1294 | [32250999…](https://user-images.githubusercontent.com/361985/32250999-b385120c-be97-11e7-8576-6aeccc638964.jpg) |
| `yunmai-se-alt.png` | 426×426 | [32305871…](https://user-images.githubusercontent.com/361985/32305871-9c5f6c46-bf80-11e7-9554-808792f2f4d4.jpg) |

The originals are the photos posted in
[openScale#71](https://github.com/oliexdev/openScale/issues/71). The desktop
and web clients use the display-free alt cutout as the virtual scale platform.

| Front | Alt |
| --- | --- |
| <img src="yunmai-se-front.png" alt="Yunmai SE front cutout" width="420"> | <img src="yunmai-se-alt.png" alt="Yunmai SE alt cutout" width="180"> |

## Rebuild

```sh
# Front. The scale is much brighter than the walnut floor, so a luminance
# mask separates it. 55% keeps the dark top rim intact; 57% and above drop
# the rim and leave a notch in the top edge, while 50% starts picking up
# wood reflections. Closing fills the button and logo, opening shaves the
# wood rim. The four control points are the silhouette's corner
# intersections (top edge 75px narrower than the bottom).
magick source-1.jpg \
  \( +clone -colorspace gray -threshold 55% \
     -morphology open diamond:1 -morphology close disk:45 \
     -morphology open disk:10 \) \
  -alpha off -compose CopyOpacity -composite -compose Over \
  -background none -virtual-pixel transparent \
  -distort Perspective '203.958,406.824 203.958,406.824 2666.319,325.429 2705.327,406.824 2770.917,2817.441 2705.327,2903.423 233.417,2905.644 203.958,2903.423' \
  +repage -trim +repage -resize '1200x1200>' \
  -channel A -blur 0x0.7 +channel \
  -bordercolor none -border 48x48 -strip \
  yunmai-se-front.png

# Alt. Lower resolution and uneven lighting make thresholding noisy, so
# flood-fill the connected wood from the border. The scale is both rotated
# and keystoned (the sides are 1.27° off vertical and the right side is 10px
# taller), so use the four silhouette edge intersections, not -rotate.
magick source-2.jpg -crop 400x401+36+30 +repage \
  -alpha set -fuzz 30% -fill none \
  -draw "color 0,0 floodfill" -draw "color 399,0 floodfill" \
  -draw "color 0,400 floodfill" -draw "color 399,400 floodfill" \
  -draw "color 200,0 floodfill" -draw "color 0,200 floodfill" \
  -draw "color 399,200 floodfill" -draw "color 200,400 floodfill" \
  -channel A -blur 0x0.8 +channel \
  -channel A -morphology Erode diamond:1 +channel \
  -background none -virtual-pixel transparent \
  -distort Perspective '13.347,26.057 13.347,26.057 381.000,12.162 381.636,26.057 389.714,386.217 381.636,395.087 21.070,389.878 13.347,395.087' \
  +repage -trim +repage \
  -bordercolor none -border 24x24 -strip \
  yunmai-se-alt.png
```

### Perspective correction

Both photos are keystoned as well as rotated: the opposite side edges are not
parallel, so no single rotation can make all four edges axis-aligned. The
control points above are the four intersections of least-squares fits to the
silhouette edges, mapped to an axis-aligned rectangle.

- **Front**: the top edge is 75px narrower than the bottom and the two sides
  differ by 1.7° from vertical. Mapping the intersections to a 2501×2497
  rectangle leaves the top and bottom within 0.04° of horizontal, the sides
  vertical, and the side lengths within 0.06% (1.6px maximum edge deviation).
- **Alt**: the sides are 1.27° off vertical and the right side is 10px taller
  than the left; the top and bottom edges differ in slope by 1.6°, which is
  why `-rotate 1.3` used to leave a ±0.8° residual. Mapping the flood-filled
  silhouette's intersections to a 366×367 rectangle leaves the top and bottom
  within 0.07° of horizontal, the sides within 0.17° of vertical, and the
  top/bottom widths within 0.6% (1.1px maximum edge deviation).

`-compose Over` after `CopyOpacity` is required: otherwise the later `-border`
inherits `CopyOpacity` and zeroes the RGB channels. `-background none` plus
`-virtual-pixel transparent` keeps everything outside the warped silhouette
transparent, and `-strip` drops the source EXIF and metadata.

### App asset

The desktop and web clients use the **alt** cutout as the virtual scale
platform. It has no reading baked into the surface, so the live weight can be
drawn on top. The app copies are trimmed to drop the 24px transparent margin:

```sh
magick yunmai-se-alt.png -trim +repage \
  ../../crates/ui-kit/assets/yunmai-scale.png
cp ../../crates/ui-kit/assets/yunmai-scale.png \
  ../../packages/ui/src/assets/yunmai-scale.png
```

The GPUI ui-kit embeds the first copy with `include_bytes!`, and Vite bundles
the second one. The front cutout stays the high-resolution reference for the
rim, button, and display placement.
