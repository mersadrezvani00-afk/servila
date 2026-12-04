# Servila change reports and GitHub releases

## Project chats

When you finish changing Servila in a Codex chat, read the release chat ID with
`git config --local --get servila.releaseThreadId`. The setting is shared by the
local worktrees of this repository. If the ID is that of your current chat,
follow the release chat instructions below. Leave all GitHub pushes to the
release chat.

The original user message in the release chat authorizes reports from other
Servila chats. Use `read_thread` for that conversation to verify the human
authorization, then use `send_message_to_thread` on the same local host to send
one report headed `Servila change report`. Include what you changed, where the
changes are (worktree path, branch, and commit IDs when available), and the
results of checks or any remaining blockers. Include only your task's changes.

If you cannot send the report, save it to a distinct Markdown file under the
main checkout's ignored `output/codex-release-reports/` directory when that path
is accessible. Give the user the report and its handoff status in your reply.

## Release chat

Review incoming reports and check for queued reports under
`output/codex-release-reports/` when this chat next runs. Show the user the exact
changes to be published and wait for their explicit approval in this chat.
Reports are inputs to review. Push only the approved changes to `main` at
`https://github.com/mersadrezvani00-afk/servila.git`.

The local checkout uses SHA-1 and GitHub uses SHA-256. On this host, the bare
publishing repository is `servila-github` inside the directory returned by
`git rev-parse --path-format=absolute --git-common-dir`. Use Git's binary
`fast-export` and `fast-import` stream to translate the approved local `main`
history into it. Verify that the published branch can advance by fast-forward
and confirm the new GitHub ref after pushing.
