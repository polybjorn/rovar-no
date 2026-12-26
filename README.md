# rovar.no

The new website for Røvær, a small island outside Haugesund, Norway, with the
ferry times, places to stay and eat, and the island's history. It is made for
the island community board, Røvær øyting, and will replace the current site at
[rovar.no](https://rovar.no). Until then it runs as a preview at
[polybjorn.codefloe.page/rovar-no](https://polybjorn.codefloe.page/rovar-no/).

## How it works

Built with [Astro](https://astro.build) as static HTML and plain CSS.
Scripts cover what static pages can't: the ferry board and its calendar dialog,
whether a place is open right now, the language menu and the 404 page. Every
page still works without them.

The ferry board reads departures straight from the
[Entur JourneyPlanner API](https://developer.entur.org/), so changes and
cancellations show up without a rebuild. Times are always Norwegian time,
wherever the visitor is.

Opening dates and hours are in `src/data/season.js`, and prices and contact
details in `src/data/facts.js`. Each is written once and formatted per language
at build time.

The texts are the board's own, carried over from the current site with a few
corrections. The pages set no cookies and load nothing from other websites
except the ferry departures.

## Languages

<!-- i18n-status:start -->

| Language | Prefix | Progress | Pages | UI strings |
|---|---|---|---|---|
| Norsk | none (root) | `██████████` 100% | 5/5 | 80/80 |
| English | `/en/` | `██████████` 100% | [5/5](https://github.com/polybjorn/rovar-no/tree/main/src/content/pages/en) | [80/80](https://github.com/polybjorn/rovar-no/tree/main/src/i18n/ui/en.json) |
| Deutsch | `/de/` | `▒▒▒▒▒▒▒▒▒▒` machine-translated | [5/5](https://github.com/polybjorn/rovar-no/tree/main/src/content/pages/de) | [80/80](https://github.com/polybjorn/rovar-no/tree/main/src/i18n/ui/de.json) |
<!-- i18n-status:end -->

Each count links to its files. Norwegian is the original, so its counts are not
links, and it keeps the old site's paths so existing links still work. Other
languages use English paths under their prefix, like `/en/explore/`. A machine translation stays marked until a native speaker has reviewed
it. Untranslated pages are left out, and a missing UI string falls back to
English, then Norwegian.

## License

The license covers the code only. The page texts and photos belong to Røvær
øyting and the photographers.
