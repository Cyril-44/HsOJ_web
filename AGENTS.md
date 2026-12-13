# Web contributor workflow

Follow the workspace-level `AGENTS.md` for project-wide architecture and security requirements. Keep web-specific deployment notes in this repository and never add deployment credentials or CAPTCHA secrets to frontend files.

## Agent Workflow

The primary agent makes frontend decisions and writes all frontend code directly, including UI, styling, client logic, tests and refactors. It also owns final verification and delivery.

Work solo by default. The workspace limit is **two subagents per task** across all modules combined. Only Sol may assist with frontend verification. Give it a scoped, read-only plan with exact checks and acceptance criteria. The primary agent implements any fixes and verifies the result. Astra implementation assignments are limited to non-frontend work. Subagents may not delegate further.

## Interface Copy

Keep action labels, current state, and necessary feedback beside controls. Put permission requirements, defaults, and other explanatory details in the feature's documentation under `docs/`. See [User Access](docs/problems/edit.md#user-access).

## Delivery

- For every authorized change in this repository, complete the relevant validation, commit the task changes with `git -c user.name=Codex -c user.email=Codex@localhost commit ...`, and push them to the configured GitHub upstream before delivery.
- Verify the pushed commit is present on the remote and, for Pages changes, confirm the GitHub-connected Cloudflare Pages deployment completed.
- The primary agent handles all commits, pushes and deployments. Never force-push, include unrelated changes, or expose credentials.
- A local static copy to Nginx port 81 does not publish the GitHub-connected Cloudflare Pages site.
- For a very small, style-only CSS change with no behavior, API, or data changes, skip the full test/CI suite and do not add tests. Perform local targeted checks, then commit and push. Do not wait for or inspect GitHub CI or Cloudflare deployment for this class of change. This exception does not apply to changes that affect behavior, security, APIs, or data; the general web delivery rule applies to material behavior work.
