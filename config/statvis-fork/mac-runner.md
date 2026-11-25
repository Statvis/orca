# Building the fork on a Mac you own

For when GitHub has no hosted macOS arm64 runner ("The job was not acquired by Runner of type hosted").
`statvis-fork-build.yml` takes a `self_hosted_mac` input (off by default). On, it sends `build-mac` and the
`persistence (macos-15)` lane to the label `statvis-mac`; every other job stays on GitHub. `mac-runner.sh`
brings the Mac up for that one run and takes it down again. Nothing is installed as a service.

## Set up once

1. Require approval for every outside contributor's workflow run: Settings > Actions > General >
   "Require approval for all external contributors". `mac-runner.sh grant` refuses otherwise.
2. Create the account. It is a standard user in its own group, not `staff`, with a password you choose:

   ```sh
   sudo dseditgroup -o create -i 610 statvis-runner
   sudo sysadminctl -addUser statvis-runner -fullName "Statvis runner" -GID 610 -shell /bin/bash -home /Users/statvis-runner -password -
   sudo createhomedir -c -u statvis-runner
   sudo dscl . -create /Users/statvis-runner IsHidden 1
   chmod 700 "$HOME"   # yours: macOS lets the staff group read it
   id statvis-runner   # expect no admin and no staff
   ```

3. Install the script where that account cannot change it (repeat after every change to it):

   ```sh
   sudo install -d -o root -g wheel -m 755 /usr/local/libexec/statvis
   sudo install -o root -g wheel -m 755 config/statvis-fork/mac-runner.sh /usr/local/libexec/statvis/
   ```

4. In a new Terminal window: `exec login statvis-runner`, then `/usr/local/libexec/statvis/mac-runner.sh check`.

Use `login`, not `sudo -u`: it moves the session to that user's own launchd domain, where `sudo` would leave the
job in yours. `exec` leaves no shell of yours behind on that terminal.

## Use it

1. The draft release must exist. Pause the sync first: once the tag's commit is 3 hours old, each sync cancels this tag's
   unfinished builds, deletes the draft and dispatches a hosted build. A new draft does not reset that clock, because
   GitHub dates a draft by the tag's commit.

   ```sh
   gh workflow disable statvis-fork-sync.yml -R Statvis/orca
   gh run list -R Statvis/orca --workflow statvis-fork-sync.yml -L 1   # let one that is still running finish
   ```

   Then cancel any hosted run of the same tag, or the new run waits behind it.

2. Dispatch and note the run id:

   ```sh
   gh workflow run statvis-fork-build.yml -R Statvis/orca --ref statvis/main -f tag=vX.Y.Z -f self_hosted_mac=true
   gh run list -R Statvis/orca --workflow statvis-fork-build.yml -L 1
   ```

3. Within about 10 minutes (the template job gives up on the Mac lane after 25), in a new Terminal window:
   `exec login statvis-runner`, then `/usr/local/libexec/statvis/mac-runner.sh run`.
4. In your own window: `config/statvis-fork/mac-runner.sh grant <run-id>`. Paste at the hidden prompt.
5. Leave it plugged in with the lid open. If it asks for a new grant (after 50 minutes), repeat step 4. It exits after
   `build-mac`. If a job failed, `gh run rerun <run-id> --failed` and repeat steps 3 and 4 with the same id,
   the sync still paused.
6. Once the release is published, `gh workflow enable statvis-fork-sync.yml -R Statvis/orca`. Enabling it while the release
   is still a draft lets the next sync replace it with a hosted build, also when a rerun is in progress.

The registration token: `grant` runs as you, checks the policy and the run with your `gh`, and puts a registration and a
removal token (valid one hour, for this repo's runners only) on your clipboard. You paste them into the other account's
prompt. They are never in a file, an argument list or a job's environment, and that account has no `gh` login.

To remove everything: `sudo sysadminctl -deleteUser statvis-runner`, `sudo dseditgroup -o delete statvis-runner`.
Doing that after each use is the only complete cleanup; the script's is thorough but runs as the same user as the job.

## GitHub's macos-15 image compared with this Mac

Compared with the hosted v1.4.274 build: GitHub macOS 15.8.2, SDK 15.5; here macOS 27.2.1, Xcode 26.2, SDK 26.2.

| Difference                                 | Effect                                                                                                                                                        | What was done                                                                                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `xcrun`'s default SDK                      | With `DEVELOPER_DIR` alone it still picks the command line tools' 27.2 SDK and `ld` fails ("unknown architecture").                                           | The script sets `SDKROOT` to Xcode's SDK too.                                                                                                                                         |
| SDK version in shipped code                | Locally compiled helpers and addons say `sdk=26.2`, not 15.5, so macOS may apply newer "linked on or after" behaviour. Minimum macOS is the same (11.0/13.4). | Accepted. Matching GitHub exactly needs Xcode 16.4. Electron, Node and the app's `Info.plist` are prebuilt and unchanged.                                                             |
| Developer ID G2 intermediate               | GitHub adds it to the System keychain; a new user may lack it, and electron-builder's bundled keychain only names WWDR, so `codesign` could find no identity. | The script downloads it from Apple, checks its SHA-256 (the one in the released app's chain) and puts it in that user's search list.                                                  |
| `CSC_LINK` keychain                        | electron-builder makes a temp keychain, changes the user's search list, and can leave both behind if killed.                                                  | Separate user, so your keychains and search list are not touched; the script deletes leftovers.                                                                                       |
| Homebrew, mise, `/usr/local`               | Other tools or headers could get into the build.                                                                                                              | Clean environment, system `PATH`, plus one symlink to Homebrew's `gh` (build-mac publishes with it). Node and pnpm come from the workflow's own setup steps. Python is Xcode's 3.9.6. |
| Caches                                     | GitHub-hosted builds would restore what this Mac saved, and the reverse.                                                                                      | Off for `build-mac` on self-hosted. `pnpm/setup` still keeps its small lockfile record. The persistence lane already skips the pnpm store in template builds.                         |
| Qualified template cache                   | Keyed `github-hosted` even when the Mac built the darwin-arm64 slot, so a hosted rerun the same day reuses that slot.                                         | Accepted; same commit and same tests. Changing the key means another upstream line.                                                                                                   |
| State left between jobs                    | GitHub gives each job a fresh VM.                                                                                                                             | Before, between and after jobs the script kills that user's processes and removes `~/ci`, `~/work`, every hidden file, caches, LaunchAgents, crontab, temp files and keychains.       |
| Sleep, no GUI session, longer paths, umask | Could stop, fail or change a build.                                                                                                                           | `caffeinate`; the system `TMPDIR` (a long one breaks Unix sockets); work folder at the same depth as GitHub's; umask 022.                                                             |
| Pinned runner                              | GitHub stops using a pinned runner 30 days after a newer release.                                                                                             | `grant` warns. Bump `RUNNER_VERSION` and `RUNNER_SHA256` together, from the actions/runner release notes.                                                                             |

## What a malicious pull request could do

The repo is public, so anyone can open a pull request whose workflow says `runs-on: statvis-mac`. If that job ran here it
could run any code as `statvis-runner` for as long as the job lasts, and try to stay behind for `build-mac`, which has
the signing secrets. What stops it:

- **Approval** (server side): no outside contributor's workflow runs until you approve it. This is the main control. Never
  approve a pull request's workflows while the runner is up, and read any `.github` change first.
- **Window**: the runner is registered only when this run's job is already queued, and takes one job (`--ephemeral`).
- **Label**: no default labels, so only a job that names `statvis-mac` matches.
- **Job check**: a hook runs before any step and kills the runner unless repo, event, run id and workflow ref are exactly
  this run's. It gets its values from the runner, not from the workflow's `env`.
- **Secrets**: GitHub gives fork pull requests no secrets and a read-only token.
- **Account**: no admin, keychain, SSH keys, `gh` login or way into your home; no controlling terminal.

What does not stop it: anyone with write access needs no approval; the Free plan cannot tie a runner to one workflow;
code in a job can reach your network and anything listening on localhost (dev servers, databases), so stop those first;
upstream's code and npm packages run here too, with the signing secrets in `build-mac`, as they do on GitHub's VMs; and a
job started from Terminal may inherit Terminal's privacy grants (Full Disk Access), though not file permissions.
