# Contest batch tests

Upload one ZIP archive containing contestants' source files. The archive may
have one common top-level directory; its contents are used as the archive root.
Accepted layouts are `contestant/problem.cpp` and
`contestant/problem/problem.cpp`, where `problem` is the contest label (`A`,
`B`, and so on). A contestant directory can contain one source for each
contest problem. The archive limit is 32 MiB.

Batch testing is controlled by the contest's separate `Batch testing` grant.
It is available to users with full access in a Fully Open contest by default;
contest managers and platform administrators can use it in any contest. The
batch run is isolated from ordinary contest submissions and result lists.

The batch tab shows remaining contestants, problems, and source files. Its
completion log is scoped to the selected batch and is fetched incrementally.
