# Source labels

TCR and other packs often append a source tag to item names, for example `Human (TCR)` or `Human [GMO]`.

`stripSourceBookLabels()` in `src/helpers/Utility.js` removes bracketed or parenthetical tags from display labels. Comma lineages stay intact, so `Elf, High` remains `Elf, High`. Pack badges still show the book or module source.

Covered by `src/tests/test-strip-source-book-labels.test.js` (issue #320).
