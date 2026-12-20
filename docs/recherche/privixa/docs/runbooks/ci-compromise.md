# Runbook: CI / Supply-Chain Compromise

> Audit OR24 / SH4 / SH5 / SH6 / SH18 / P5-018. Use this when there is
> credible evidence that the build pipeline, signing keys, or registry
> tokens have been used by an unauthorized actor.

## Trigger examples

- Unexpected commit on `main` from an unknown author.
- GHCR shows an image tag pushed outside of CI runs.
- A pre-commit hook or workflow file changed without a matching PR.
- Dependabot alert for a malicious package version that landed before
  detection.
- A signing key was exposed in a public location (paste, fork, log).

## Severity

P0 by default. Page the on-call. Treat **every artifact built since the
suspected compromise time** as poisoned until proven otherwise.

## Containment (first 30 minutes)

1. **Freeze CI.**
   - In repo settings → Actions → Disable Actions.
   - Optionally lock the branches: settings → Branches → add a temporary
     ruleset blocking pushes to `main`, `test`, `prod`.
2. **Revoke tokens.**
   - GHCR: rotate `GITHUB_TOKEN` permissions (set workflows to
     `permissions: read-all` only; remove `packages: write`).
   - Any classic PATs in `Secrets` — delete immediately.
   - OIDC trust between GH and any cloud account — disable.
3. **Quarantine artifacts.**
   - Mark every image pushed in the suspect window as `do-not-deploy`
     (rename or move to a quarantine repo).
   - Pin running production to the last known-good SHA — see
     [`rollback.md`](rollback.md).
4. **Open an incident channel.** `#incident-<date>-ci-compromise`. Invite
   on-call, security lead, release manager.

## Investigation (1-4 hours)

1. **Audit log.** `gh api /repos/<owner>/<repo>/actions/runs` for the
   suspect period. Look for runs triggered by unknown PRs, forks, or
   off-hours pushes.
2. **Diff workflows.** `git log --all --since="<incident-start>" --
   .github/` — any change to a workflow, action SHA, or secret reference
   is suspicious.
3. **Diff dependencies.** `git log -p server/go.sum android/**/build.gradle*
   ios/**/Package.resolved` since the incident start.
4. **Re-run govulncheck and trivy** on the suspect commits. The
   workflows (`govulncheck.yml`, `trivy.yml`) can be triggered manually
   via `workflow_dispatch`.
5. **Inspect host audit logs.** SSH to prod, `journalctl -u docker
   --since "<incident-start>"` for any pulls of unexpected images.

## Eradication & recovery

1. **Revert** any unauthorized commit. Force-push only with full
   four-eyes review; document the action.
2. **Rotate every secret** in scope. Follow [`key-rotation.md`](key-rotation.md)
   for the relevant keys. Treat **all** CI-accessible secrets as exposed —
   GH Actions secrets, signing keys, KMS access, etc.
3. **Rebuild from a clean known-good commit.** Run the full pipeline,
   compare digests against the historical record stored in
   `docs/audit/DECISIONS.md` (release register).
4. **Re-enable CI** only after every workflow has been re-pinned by SHA
   (SH4) and `permissions:` is declared (SH6).
5. **Notify users** if a poisoned build reached end-users. The
   coordinated-disclosure policy in [`SECURITY.md`](../../SECURITY.md)
   applies.

## Post-incident

- Post-mortem within 5 business days. Blameless. Output stored in
  `docs/audit/incidents/YYYY-MM-DD.md`.
- Update this runbook with anything that didn't work or wasn't covered.
- Open issues for each preventative control identified.
- Consider Sigstore / cosign signing of every artifact (P5-013) so
  future tampering is detectable by clients pulling images.
