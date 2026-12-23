# assets

Build files for GladOffice (template pictures, hosted fonts, models), pinned by packs.json in gladoffice/gladoffice. Not app releases.

The git tree holds the sources of the templates: `packages/templates/templates/`, `translations/`,
`lexicon/` and the records of the pictures in `assets/`, at the same paths as in
gladoffice/gladoffice, and the music library in `packages/music-library/library/`: the scores in
`pieces/`, the catalogues, the search data and the names in other languages. The rest is in the releases.

To change a template or a piece of music, clone this repository as `assets` beside a checkout of
gladoffice/gladoffice and follow `tools/packs/README.md` there.

The templates are MIT licensed, with an additional permission for the works made from them, and
the pictures are CC0-1.0: see [`packages/templates/LICENSE`](packages/templates/LICENSE).
The music library is CC0-1.0: see
[`packages/music-library/library/LICENSE-CONTENT`](packages/music-library/library/LICENSE-CONTENT).
