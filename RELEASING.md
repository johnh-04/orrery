# Releasing a new version

One version number lives in the root `package.json`. `npm run version:sync` copies it to the
Electron app, `packages/core`, iOS (`MARKETING_VERSION` → `CFBundleShortVersionString`,
`CURRENT_PROJECT_VERSION` → build number) and Android (`versionName`, `versionCode`).

## Steps

```bash
git switch main && git pull

# 1. bump (choose patch | minor | major, or an explicit version like 1.4.0)
npm version patch --no-git-tag-version

# 2. propagate to every platform
npm run version:sync

# 3. check
npm run typecheck && npm run lint && npm test

# 4. commit and push — a new version in package.json on main starts .github/workflows/release.yml,
#    which creates the tag vX.Y.Z itself
VERSION=$(node -p "require('./package.json').version")
git commit -am "Release v$VERSION"
git push origin main
```

Pushing a tag yourself still works too (`git tag v$VERSION && git push origin v$VERSION`): the
workflow then uses that tag. If the tag for the current version already exists, a push to `main`
releases nothing.

## What happens next

- `release.yml` checks that every platform is in sync (and, for a pushed tag, that it equals the version), then
  builds macOS (`.dmg` + `.zip`), Windows (`.exe`), Android (`.apk` + `.aab`) and iOS in parallel.
- It creates the GitHub Release **Orrery x.y.z** with notes generated from the commits and attaches
  every artifact (plus `latest*.yml`, which the desktop auto-updater reads).
- Installed desktop apps find the update on their next launch and offer _Restart & update_.
- The PWA is redeployed by `pages.yml` on the push to `main`; open clients see _New version — tap to reload_.
- With the iOS secrets, the build is uploaded to TestFlight (build number = workflow run number).

## Fixing a failed release

```bash
git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z   # remove the tag
# fix, commit, push, then tag again
```

Delete the half-created GitHub Release in the web UI if one exists. You can also run the workflow by
hand (**Actions → Release → Run workflow**); without a tag it creates a _draft_ release.

## Store submissions

- **Google Play**: upload `Orrery-x.y.z-android.aab` in Play Console → _Production_ (or a testing track).
- **App Store**: in App Store Connect pick the TestFlight build for the new version and submit for review.
