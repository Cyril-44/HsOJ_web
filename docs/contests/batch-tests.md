# Contest batch tests

Upload one ZIP archive containing contestants' source files. The archive may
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

The batch tab shows remaining contestants, problems, and source files. Its log
is scoped to the selected batch and is fetched incrementally. Judged results
show their verdict and score; skipped archive entries show the full archive
path and a localized reason. Completed batches expose cursor pages on demand;
the log keeps every fetched skipped entry and shows 100 rows per page so large
archives remain navigable without rendering every row at once.
