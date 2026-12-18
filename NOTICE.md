# Attribution

Birding Wrapped uses third party data and artwork. Keep this notice, and the credits block in `site/index.html`, with any copy or deployment.

| What | Source | Licence |
|---|---|---|
| Bird sticker illustrations | [huashu-bird-sticker](https://github.com/alchaincyf/huashu-bird-sticker) by alchaincyf (Huashu). AI generated artwork. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Taxonomy (orders, families, scientific and English names) and IUCN categories | AviList v2026, with IUCN categories from BirdLife International via AviList | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Body mass | AVONET | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

## Taxonomy version

Species are matched to AviList v2026. eBird exports use the eBird/Clements names, so a species that one list changed very recently may not match. It is still counted, but can appear without a sticker or details. The Bird Family Tree page follows the 2025 eBird/Clements checklist instead (see its own notice).

## Changes made

- `site/data/birds.json` is a compact index built from huashu-bird-sticker's `data/species.json` (selected fields only: scientific name, English name, order, family, sticker path, mass, habitat, migration, IUCN category). Build it with `node tools/build-data.mjs`.
- `site/data/atlas.webp` is a scaled down copy of every sticker (40 pixel tiles on one sheet), built with `node tools/build-atlas.mjs`. It is used only where hundreds of birds have to be drawn at once, so the same credit and CC BY 4.0 licence apply to it.
- The full size stickers themselves are not copied into this repository. They load from the original repository through jsDelivr (falling back to raw.githubusercontent.com). On the story cards they are scaled, rotated and arranged, and nothing else is done to them.

## Not affiliated

This is an independent personal project. It is not affiliated with or endorsed by eBird, the Cornell Lab of Ornithology, iNaturalist, Instagram, or the authors of the datasets above. eBird is a service of the Cornell Lab of Ornithology.

## Privacy

A visitor's CSV is parsed in their browser and is never uploaded. The page counts visits with Vercel Web Analytics and Google Tag Manager (which can set cookies); neither is sent the file or anything from it. The other network requests are for the page itself, fonts, the html2canvas and JSZip libraries and the sticker image files. A copy of the file is kept in the browser for the Bird Family Tree page until the visitor chooses New file.

## Code licence

The code in this repository (everything except the third party material above) is released under the MIT licence in `LICENSE`.

## Bird Family Tree

`site/birdfamilytree/` is a copy of the [Bird Family Tree](https://github.com/himanshugupta2312/birdfamilytree) page. Its credits (AvesData tree, McTavish et al. 2025, CC BY 4.0, and the Clements names) are in its own `NOTICE.md` and in the About section of the page. Update the copy with `node tools/sync-tree.mjs`.
