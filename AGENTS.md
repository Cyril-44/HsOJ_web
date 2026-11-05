# Web contributor workflow

Follow the workspace-level `AGENTS.md` for project-wide architecture and security requirements. Keep web-specific deployment notes in this repository and never add deployment credentials or CAPTCHA secrets to frontend files.

## Delivery

- For every authorized change in this repository, complete the relevant validation, commit the task changes with `git -c user.name=Codex -c user.email=Codex@localhost commit ...`, and push them to the configured GitHub upstream before delivery.
- Verify the pushed commit is present on the remote and, for Pages changes, confirm the GitHub-connected Cloudflare Pages deployment completed.
- A sub-agent must not commit, push, or deploy unless the task owner explicitly delegates those steps. Never force-push, include unrelated changes, or expose credentials.
- A local static copy to Nginx port 81 does not publish the GitHub-connected Cloudflare Pages site.
- For a small, style-only CSS change with no behavior, API, or data changes, skip the full test/CI suite and do not add tests. Perform a targeted diff and style sanity check, then commit, push, deploy, and verify publication as above. This exception does not apply to changes that affect behavior, security, APIs, or data.
