# Mitr and Anuphan

The typefaces of this system (`DESIGN.md`, "Typography"): Mitr for headings and titles, Anuphan for
all other text. `src/client/fonts.css` declares them, and no font request leaves the site.

The files are byte-for-byte copies of `src/assets/fonts/` in the songhealth website at commit
`9f56ac04cf70bcff0a96baee18272b10ccec087d`. That folder's README records their origin: the Google
Fonts builds packed by `@fontsource/mitr` 5.3.1 and `@fontsource/anuphan` 5.3.1. Neither package is a
dependency of this project.

Licence: SIL Open Font License 1.1.

- Mitr: [OFL-Mitr.txt](./OFL-Mitr.txt)
- Anuphan: [OFL-Anuphan.txt](./OFL-Anuphan.txt)

Each weight has one `thai` and one `latin` file. A letter that neither holds shows in the reader's own
sans-serif.
