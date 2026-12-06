# Contest batch tests

Upload one or more ZIP archives, contestant folders, loose `.cpp` source files,
or remote archive links; multiple uploads can be staged and stitched together
into a single batch run before starting. Each archive or folder may
have one or more nested common top-level wrapper directories; their contents are
used as the archive root. UTF-8 and Windows GBK/GB18030 ZIP entry names are
decoded automatically, and common metadata files such as `__MACOSX`,
`.DS_Store`, `._*`, and `Thumbs.db` are ignored.

Accepted layouts are `contestant/problem.cpp` and
`contestant/problem/problem.cpp`, where `problem` matches the contest label
(`A`, `B`, and so on), the linked problem slug, or an unambiguous File IO base
name. A contestant directory can contain one source for each contest problem.
The ZIP archive limit is 32 MiB. Empty source files are accepted. Source files
larger than 1 MiB are skipped; that contestant is treated as not submitted for
the corresponding problem.

Batch testing is controlled by the contest's separate `Batch testing` grant.
It is available to users with full access in a Fully Open contest by default;
contest managers and platform administrators can use it in any contest. The
batch run is isolated from ordinary contest submissions and result lists.

The batch tab shows remaining contestants, problems, and source files, per-problem
real-time judging progress bars in the contest's configured problem order and
casing, and a live scoreboard alongside the Judging Log. While
the batch is running, the Judging Log also shows each active contestant program,
its compile or judging phase, and its completed test cases. The log is scoped to
the selected batch and loads more entries automatically as you scroll. Judged
results show their verdict and score; skipped archive entries show the full
archive path and a localized reason. The log virtualizes rows so large archives
remain navigable without rendering every fetched row at once. Scrolling near the
newest entry keeps the view following live results; scrolling older entries
keeps your reading position as new results arrive.
