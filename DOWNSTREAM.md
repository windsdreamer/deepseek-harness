# Downstream patch build

This fork carries a downstream patch set for the Desktop remote-service and LAN DSH client features on top of an upstream DeepSeek Harness release. Keep upstream commits untracked by feature work; keep feature work on the downstream branch.

## Baseline and branches

- Upstream base: `upstream-base/0.4.0-rc.2` (same commit as upstream release tag `dsh-v0.4.0-rc.2`).
- Downstream branch: `downstream/desktop-0.4.0-rc.2`.
- Previous rc.1 downstream branch (kept for rollback): `downstream/desktop-0.4.0-rc.1`, release tag `lan-v0.4.0-rc.1.20261228.1`, based on `upstream-base/0.4.0-rc.1`.
- Previous rc.4 downstream branch (kept for rollback): `downstream/desktop-0.3.0-rc.4`, release tag `lan-v0.3.0-rc.4.20261218.2`, based on `upstream-base/0.3.0-rc.4`.
- Previous rc.3 downstream branch (kept for rollback): `downstream/desktop-lan`, based on `upstream-base/0.3.0-rc.3`.
- Backup of the original five-commit branch: `backup/master-lan-20261218`.
- The fork's `master` mirrors `upstream/master`; do not commit downstream features to `master`.
- Upstream remote: `upstream` -> `https://github.com/deepseek-ai/deepseek-harness.git`.

## Working agreement (follow-up convention)

- **`master` is upstream-only.** Keep it identical to `upstream/master`; do not commit downstream features, downstream experiments, or downstream-only docs to `master`. Advance it only by fast-forward from `upstream/master` and push it to `origin/master`.
- **All feature work is based on the current downstream branch.** `downstream/desktop-0.4.0-rc.2` is the active integration branch for the remote-service and LAN DSH features. Larger changes may use topic branches created from this branch, then return to it by fast-forward or merge.
- **Upstreamable fixes stay separate.** When a change is generic enough for upstream, develop it separately from a `master`-based branch, open the upstream PR, and remove that commit from the downstream patch set after upstream merges it.
- **Each upstream release gets a new downstream base.** Create a new `downstream/desktop-<new-base>` branch from the current downstream branch, rebase it onto the new upstream release commit, recreate the `upstream-base/<new-base>` tag, and update this document.
- **Release tags are immutable.** Tag the exact downstream commit that produced the archived installer with `lan-v<build-version>` and push the tag; never move or reuse a published release tag.
- **Build from a clean tree.** Commit all downstream changes first; package only when the artifact manifest reports `dshBuildDirty: false` and the recorded commit matches the intended release commit.
- **Never overwrite published history.** Old downstream branches, `upstream-base/*` tags, and `lan-v*` tags stay in the repository as rollback references. Align `master` only by fast-forward once it mirrors upstream.

### Daily change flow

```sh
git switch downstream/desktop-0.4.0-rc.2
git pull --ff-only

# Optional topic branch for a larger change
git switch -c feat/my-change downstream/desktop-0.4.0-rc.2
```

Implement, test, and commit on the downstream branch (or its topic branch), then build and archive the installer from that commit.

### Syncing master with upstream

```sh
git fetch upstream --tags
git switch master
git merge --ff-only upstream/master
git push origin master
```

### Upstream release migration

```sh
git fetch upstream --tags
git switch -c downstream/desktop-<new-base> downstream/desktop-0.4.0-rc.2
git rebase --onto upstream/<new-tag> upstream-base/0.4.0-rc.2
git tag upstream-base/<new-base> upstream/<new-tag>
```

Update `DOWNSTREAM.md` for the new base and branch, run the verification below, build and archive the new installer, push the new branch and base tag, then push the release tag on the built commit.

## Patch set

The downstream branch is organized around four feature groups:

1. `feat(host): support a shared LAN listener and a single home writer` - `WebServer.listenAdditional`/`boundHosts`, Connection multi-listener trust, the CLI home write lease, and the Desktop Host LAN listener control.
2. `feat(client): add desktop tabs for the remote service and LAN DSH clients` - the `ui-desktop-tabs` client plugin, the `shell.header` seat, persistent browser guest types, and the Web profile bundle entry.
3. `feat(desktop): add the remote service and LAN client shell integration` - Desktop main/preload IPC, LAN service bridge, browser guest persistence, and check-only update detection in the shell.
4. `feat(desktop): package downstream update detection and runtime checks` - check-only local update feeds, the macOS local-network usage description, and packaged-runtime verification.

When a change is generic enough to be accepted upstream, submit it separately from the downstream-only commits and remove it from this branch after upstream merges it.

## Distribution decisions (first iteration)

- **App identity**: unsigned local verification builds use the upstream local-build identity (`com.deepseek.harness`, labelled DSH Local Build). Signed internal distribution builds start from the upstream test preset (`DSH_DESKTOP_APP_ID=com.deepseek.dsh`); they replace or share an official installation's identity and user data, so release notes must state this. A side-by-side build with a distinct app id is out of scope.
- **Platforms**: macOS arm64 and Windows x64 are verified locally. macOS x64 is a required target but needs its own build machine. Linux currently does not support the remote-service feature and is not an acceptance target.
- **Signing**: unsigned packages are for internal verification only and cannot publish or auto-update. Signed distribution needs the upstream macOS signing/notarization and Windows code-signing setup described in `apps/desktop/packaging/README.md` and `apps/desktop/windows-signing/README.md`.
- **Updates**: default distribution is manual. Do not point downstream signed builds at the official automatic-update feed. Unsigned local builds can set `DSH_DESKTOP_LOCAL_UPDATE_FEED=official` (macOS through the environment, Windows in `.env.windows`) to enable check-only detection against the official stable feed; the app reports a newer official version without downloading or installing it. On Windows the required mandatory-update policy remains configured and the coordinator's check-only guards stop download and installation. Without that variable the package has no `app-update.yml` and **Check for Updates** fails with `desktop update: this application has no packaged update source`. Check-only detection is not a signed release mechanism; signed builds use manual distribution until a separate downstream feed is configured.

## Build commands

Use a clean checkout of the downstream commit with the pnpm pinned by `packageManager` and a Node installation that includes `include/node` development headers (`pnpm run build` compiles the host Node-API addon). Replace the version with a new `0.4.0-rc.2.YYYYMMDD.N` value for every build.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run typecheck
pnpm --dir apps/desktop run check:package

# macOS arm64, unsigned internal verification build with check-only official update detection
DSH_DESKTOP_LOCAL_UPDATE_FEED=official \
  pnpm --dir apps/desktop run package:mac:arm64:unsigned --build-version 0.4.0-rc.2.20261230.1

# macOS arm64, signed build (requires machine preset and Apple credentials)
DSH_PACKAGING_CONFIG_DIR=/absolute/config DSH_PACKAGING_PRESET=test \
  pnpm --dir apps/desktop run package:mac:arm64 --build-version 0.4.0-rc.2.20261230.1

# Windows x64, unsigned internal verification build with check-only official update detection
# Set DSH_DESKTOP_LOCAL_UPDATE_FEED=official in .env.windows first.
pnpm --dir apps/desktop run package:win:x64:unsigned --build-version 0.4.0-rc.2.20261230.1

# Windows x64 signed build (run on a Windows x64 machine with the machine preset)
DSH_PACKAGING_CONFIG_DIR=C:\absolute\config DSH_PACKAGING_PRESET=test \
  pnpm --dir apps/desktop run package:win:x64 --build-version 0.4.0-rc.2.20261230.1
```

Signed artifacts are written under `apps/desktop/.desktop-build/targets/<target>/artifacts/`; unsigned artifacts are under `.../unsigned-artifacts/`. Confirm the artifact manifest records the downstream commit and `dshBuildDirty: false` before archiving it. Copy final artifacts and checksums into the ignored `release/` directory.

## Verification

Automated checks for the changed surfaces:

```sh
pnpm exec vitest run \
  packages/host/webserver/tests/additional-listener.host.spec.ts \
  packages/client/connection/tests/node-half.host.spec.ts \
  apps/cli/tests/home-write-lease.spec.ts \
  apps/desktop-host/tests/lan-access.spec.ts \
  apps/desktop/tests/lan-service-bridge.spec.ts \
  apps/desktop/tests/host-process.spec.ts \
  apps/desktop/tests/main-startup.spec.ts \
  apps/desktop/tests/update-coordinator.spec.ts \
  packages/client/ui-desktop-tabs/tests \
  packages/client/ui-layout/tests
```

Manual acceptance on each target platform: enable/disable remote service and verify status persistence across restart; reach the LAN DSH login URL from another device; confirm the single-host home lease rejects a second Host; open named LAN DSH tabs and verify offline/online status and guest isolation; exercise macOS Local Network and firewall prompts; check update detection only when a feed was intentionally configured; keep the previous installer for rollback.

## Upstream sync

```sh
git fetch upstream --tags
git switch -c downstream/desktop-<new-base> downstream/desktop-0.4.0-rc.2
git rebase --onto upstream/<new-tag> upstream-base/0.4.0-rc.2
git range-diff upstream-base/0.4.0-rc.2..downstream/desktop-0.4.0-rc.2 upstream/<new-tag>..downstream/desktop-<new-base>
```

After replaying, recreate the base tag for the new upstream commit, run the verification above, and archive the new release separately. Select upstream release tags as the base rather than the daily master tip.
