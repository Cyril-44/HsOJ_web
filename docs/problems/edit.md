# Problem editor

## User Access

Only the Site Owner can select **Transfer Ownership** beside the problem owner. Search for an active account, check its name and ID, then confirm. The new owner gains control immediately. The previous owner keeps any separately granted permissions. The transfer appears in the Access history. Restoring access rules leaves the current owner unchanged. To reverse the transfer, use **Transfer Ownership** again.

For standard submissions, **Enable test data downloads** controls whether ordinary viewers can preview testcase input and answers, contestant output (including stdout), stderr, feeds, and communication or interaction captures. The viewer must be able to view both the problem and the submission. Downloads also follow the site's existing file ownership and authorization rules, so enabling the setting does not grant every viewer access to another user's output files. Effective problem editors and platform administrators can inspect these files through their existing permissions. The current setting also applies to historical revisions. Contest and temporary submissions follow their own file access rules.

## Testdata Import Formats

Supported problem package layouts (`config.yml`, `problem.yaml`, `problem.json`, `problem.conf`), pairing rules, time/memory unit conventions, and subtask fallback behavior are documented in [testdata-import.md](./testdata-import.md).
