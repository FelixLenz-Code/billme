# Releasing

Releases of this fork are made by hand on GitHub; GitHub Actions builds the
Linux AppImage and attaches it to the release. The desktop app's updater reads
the newest release of this repository.

## Steps

1. Merge the changes into `main` (CI must be green).
2. GitHub → *Releases* → *Draft a new release*.
3. Create a new tag `vX.Y.Z` on `main`. The version must be higher than the
   installed one; it does not need to be changed in `package.json` (the
   workflow takes it from the tag).
4. Title and release notes, then *Publish release*.
5. `.github/workflows/publish-release.yml` runs (≈ 10 min):
   - typecheck and tests of the desktop app
   - sets the app version from the tag and builds the AppImage
   - verifies native modules and the update metadata (`latest-linux.yml`,
     update source `FelixLenz-Code/billme`)
   - attaches `Billme-X.Y.Z.AppImage` and `latest-linux.yml` to the release

Re-build an existing release: *Actions* → *Release AppImage* → *Run workflow*
with the tag.

## Updates in the app

Installed AppImages check the newest release at start and every 4 hours and
offer the update in the title bar or under *Einstellungen → System → Updates*.
While a new release has no AppImage yet, the background check stays silent.

## Release Please

`.github/workflows/release-please.yml` only runs when started manually; the
fork has no `RELEASE_PLEASE_TOKEN` secret.
