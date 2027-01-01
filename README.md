# assets

Build files for GladOffice (template pictures, hosted fonts, models), pinned by packs.json in gladoffice/gladoffice. Not app releases.

The git tree holds the sources of the templates: `packages/templates/templates/`, `translations/`,
`lexicon/` and the records of the pictures in `assets/`, at the same paths as in
gladoffice/gladoffice, and the music library in `packages/music-library/library/`: the scores in
`pieces/`, the catalogues, the search data and the names in other languages. The rest is in the releases.

To change a template or a piece of music, clone this repository as `assets` beside a checkout of
gladoffice/gladoffice and follow `tools/packs/README.md` there.

Before a new or changed film template goes in, export it to MP4 at 30 fps and run
`bun tools/flash.ts film.mp4` (needs ffmpeg): over 25 % it flashes more than WCAG 2.3.1 allows, which is
three flashes a second in a quarter of any 10 degrees of the screen; the film is taken as large as
WCAG's screen of 1024 × 768 shows it. Look at the second it names from 15 % on. Its test:
`node --test tools/flash.test.ts`. The tool is Apache-2.0.

The templates are MIT licensed, with an additional permission for the works made from them, and
the pictures are CC0-1.0: see [`packages/templates/LICENSE`](packages/templates/LICENSE).
The music library is CC0-1.0: see
[`packages/music-library/library/LICENSE-CONTENT`](packages/music-library/library/LICENSE-CONTENT).
