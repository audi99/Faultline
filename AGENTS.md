# Working on Faultline

Start each session by reading this file, README.md and DEVELOPMENT.md. Use the existing isolated checkout unless a separate worktree is explicitly requested.

1. Inspect open GitHub issues and pull requests, recent commits and the working tree. GitHub is the source of truth. Verify what is already implemented and select the highest-priority actionable issue, respecting dependencies.
2. Search open and closed issues before filing substantial work, confirmed defects, performance problems or technical debt. Group related minor improvements. Include context, testable acceptance criteria, priority labels and a milestone.
3. Create a dedicated feature branch for substantial work. Reference the issue in commits and the pull request. Preserve local changes.
4. Run relevant checks from README.md. Review the diff for regressions before marking a PR ready. Report implementation, test evidence, performance impact, screenshots for visual changes and limitations. Do not merge substantial changes without explicit approval.
5. Update DEVELOPMENT.md and related GitHub issues at milestones. If GitHub writes are unavailable, record proposed issues and pull requests in DEVELOPMENT.md, clearly marked as local drafts.

## When resolving GitHub issues

- Verify that all acceptance criteria have been satisfied.
- Run relevant tests and document the results.
- Include `Closes #ISSUE_NUMBER` in the corresponding pull request description.
- Allow GitHub to close the issue automatically when the pull request is merged.
- Do not prematurely close issues with incomplete implementations or unverified fixes.
- Close duplicate or obsolete issues directly, with an explanation.
- Reopen issues if subsequent testing reveals a regression.
- Do not merge substantial pull requests without my approval.
