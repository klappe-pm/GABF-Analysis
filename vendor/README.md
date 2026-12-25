# vendor

Small utilities copied into this repository unedited, each under the MIT License in its own folder. The project builds and tests from these copies and fetches nothing at run time.

## what-is-here

| Folder | Version | Used by |
| --- | --- | --- |
| `request-guards/` | 0.1.0 | `web/scripts/serve-out.mjs`: the same origin check and the bounded body read for the review edit endpoints |
| `static-site-check/` | 0.2.0 | `scripts/serve-site.mjs` (the CloudFront address rules) and `scripts/design-system/serve-out.mjs` (the export server for the browser scripts) |

Only the files the project imports are copied: `static-site-check/` holds the server and the three modules it imports, and not the browser sweep, the head check or the command. The upstream READMEs are not copied. A comment that says "See README.md" refers to the upstream README.

## rules

- Never edit a file here. `sources.json` records the upstream path, version and SHA-256 of every file, and `tests/vendor.test.mjs` fails on an edited file or a file that is not recorded.
- To update a component, copy the new files over the old ones, update `sources.json` with the new commit, versions and hashes, and run the tests.
