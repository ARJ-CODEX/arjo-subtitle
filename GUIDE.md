# ARJO Subtitle — Guide

Edit, shift and sync SRT / WebVTT subtitles on Linux — fully offline.

## Load

- **Open SRT / VTT…** or paste subtitle text and press **Parse text**.
- WebVTT cue identifiers (including purely numeric ones) and cue settings
  are preserved on export; NOTE/STYLE/REGION blocks and malformed lines are
  skipped and counted, valid cues are kept and sorted by start time. Cue
  text that is exactly a number, contains `-->`, or looks like a timing
  line is preserved as text. Cues missing the blank-line separator are
  still split at the next sequential index + timing line. Inputs over
  20,000 cues are truncated with a warning, never silently.
- Unsaved changes ask before being discarded, including on window close.

## Edit

- Every cue's start, end and text is editable in the table (first 400 cues
  shown; export always includes all, up to 20,000 cues). Text edits commit
  as you type; an invalid typed time is kept in its field and blocks other
  actions until you fix it or press Escape in that field to revert it —
  typed work is never silently discarded.
- Statistics flag overlaps, lines over 42 characters, cues faster than
  21 characters/second, and empty cues.

## Shift & sync

- **Shift** moves everything by milliseconds; cues pushed before zero are
  clamped and reported, never lost silently.
- **Framerate conversion** (e.g. 23.976 → 25) scales all times.
- **Two-point sync** fixes drift: give where two lines are vs where they
  should be, and everything is scaled linearly between the anchors.
- **Fix overlaps** trims the earlier cue; **Remove empty cues** and
  **Strip formatting tags** clean the file.

## Find & replace

- Literal or regular-expression replacement across cue text, with optional
  case-insensitivity. The replacement text is always literal: `$$`, `$&`,
  `$'`, `` $` `` and `$1` in it are inserted exactly as typed. The number
  of replacements is reported. Patterns with
  nested quantifiers or backreferences are rejected so a bad pattern cannot
  hang the editor.

## Export

- Save as SRT or WebVTT, or copy SRT to the clipboard. Save/copy failures
  are reported, never silent. Blank lines inside cue text are collapsed to
  single lines on export (the formats cannot represent them) and the
  export message says so.
