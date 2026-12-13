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
The batch list API supplies the current upload limit in `maxUploadBytes`.
By default, files and remote downloads share a 1 GiB budget per batch.
The selected source files also have a separate 1 GiB limit after extraction.
Empty source files are accepted. Files larger than the per-source limit
(1 MiB by default) are skipped and logged as missing submissions.

Starting batch tests is controlled by the contest's separate `Batch testing`
grant. Contest managers can inspect all batch runs and batch statistics without
that grant. Other users need `Batch testing` to see the batch tab and can inspect
only their own runs. The batch run is isolated from ordinary contest submissions
and result lists.

The grant defaults to denied for ordinary users and allowed for effective
contest managers. Grant configuration may override those defaults; an explicit
deny can prevent an editor from starting runs while they retain manager read
access. Sitewide contest administrators and creators with the contest-wide
`manage_all` permission retain their existing bypass. Run history is paged in
groups of 20. Paging in the batch or statistics picker keeps the current run
selected until you choose another one. Edit the title and press Enter or click
the checkmark to save it.

During preparation, queueing and judging, authorized users can choose **Stop
batch** and confirm the named run. **Statistics / Export** appears in its place
once a run with submissions finishes or stops.

The batch tab shows remaining contestants, problems and source files. The
scoreboard preserves the contest’s configured problem order and casing.

The Judging log lists completed programs and skipped files together, newest
first. Results show the verdict and score. Skips show the file path and reason.
The first page refreshes while judging and shows active programs with their
completed test case counts. When a program finishes, it leaves the active list
and its result slides in at the top of the log with a brief highlight; reduced
motion keeps only the highlight. Choose 20, 50, 100 or 200 log entries per page.
Older pages keep their contents as judging continues. Return to the first
page to resume live updates.
