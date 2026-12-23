# @muharrir/export

## 1.1.0

### Added

- DOCX keeps highlights and named colors, list starts and numbering, everything inside a list item, indents, dividers, link titles, image captions and widths, header columns, cell colors and alignment, and merged cells, in both directions.
- What Word has no place for is listed by name in the Fidelity Report.

### Fixed

- Documents from other programs keep text in direction changes, text boxes and nested tables.
- `fromXlsx`, `fromDocx` and `readZipAsync` fail with a `MuharrirError` (`E_SCHEMA`) when a compressed part is damaged.

## 1.0.0

DOCX export and import, and CSV and XLSX tables, with a bounded ZIP reader.
