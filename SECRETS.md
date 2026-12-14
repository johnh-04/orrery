# Signing secrets

All secrets are **optional**. Without them the workflows still succeed and produce unsigned builds
(iOS: a compile check only). Add them in **GitHub → repository → Settings → Secrets and variables →
Actions → New repository secret**.

Encoding a file as base64 for a secret:

```bash
# macOS
base64 -i file.p12 | pbcopy
# Linux
base64 -w0 file.p12
# Windows (PowerShell)
[Convert]::ToBase64String([IO.File]::ReadAllBytes("file.pfx")) | Set-Clipboard
```

Never commit these files (they are listed in `.gitignore`).

---

## macOS — sign and notarize the `.dmg`

Requires the Apple Developer Program.

| Secret                        | What it is                                                              |
| ----------------------------- | ----------------------------------------------------------------------- |
| `CSC_LINK`                    | base64 of a **Developer ID Application** certificate exported as `.p12` |
| `CSC_KEY_PASSWORD`            | the password you chose when exporting the `.p12`                        |
| `APPLE_ID`                    | your Apple ID e-mail                                                    |
| `APPLE_APP_SPECIFIC_PASSWORD` | an app-specific password for that Apple ID                              |
| `APPLE_TEAM_ID`               | your 10-character Team ID                                               |

1. <https://developer.apple.com/account/resources/certificates> → **+** → _Developer ID Application_.
   Create the CSR with _Keychain Access → Certificate Assistant → Request a Certificate From a
   Certificate Authority_ (save to disk), upload it, download the `.cer` and double-click it.
2. In Keychain Access → _My Certificates_, right-click _Developer ID Application: …_ → _Export_ →
   `.p12`, choose a password → that is `CSC_KEY_PASSWORD`.
3. `base64 -i DeveloperID.p12 | pbcopy` → paste as `CSC_LINK`.
4. <https://account.apple.com> → _Sign-In and Security → App-Specific Passwords_ → generate one →
   `APPLE_APP_SPECIFIC_PASSWORD`.
5. Team ID: <https://developer.apple.com/account> → _Membership details_ → `APPLE_TEAM_ID`.

With all five present the Release workflow signs with the hardened runtime and notarizes.

## Windows — code signing (optional)

| Secret                 | What it is                                                  |
| ---------------------- | ----------------------------------------------------------- |
| `WIN_CSC_LINK`         | base64 of an Authenticode code-signing certificate (`.pfx`) |
| `WIN_CSC_KEY_PASSWORD` | its password                                                |

Buy an OV/EV code-signing certificate from a CA (or use Azure Trusted Signing — that needs a different
electron-builder configuration). Export it with its private key as `.pfx`, base64 it (PowerShell
command above) and save the two secrets. Note: since 2023 most CAs deliver OV/EV keys on hardware
tokens that cannot be exported; in that case use a cloud signing service instead.

## Android — release keystore

| Secret                      | What it is                    |
| --------------------------- | ----------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | base64 of the `.jks` keystore |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password             |
| `ANDROID_KEY_ALIAS`         | key alias (e.g. `orrery`)     |
| `ANDROID_KEY_PASSWORD`      | key password                  |

```bash
keytool -genkeypair -v -keystore release.jks -alias orrery \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 release.jks        # Linux   (macOS: base64 -i release.jks | pbcopy)
```

Keep `release.jks` and its passwords in a password manager: **losing it means you cannot update the
app** (with Play App Signing it is only the upload key and can be reset through Play support).

## iOS — signed `.ipa` and TestFlight

| Secret               | What it is                                                                  |
| -------------------- | --------------------------------------------------------------------------- |
| `IOS_P12_BASE64`     | base64 of an **Apple Distribution** certificate (`.p12`)                    |
| `IOS_P12_PASSWORD`   | its export password                                                         |
| `IOS_PROFILE_BASE64` | base64 of an **App Store** provisioning profile for `com.gpmartello.orrery` |
| `ASC_KEY_ID`         | App Store Connect API key ID (for the TestFlight upload)                    |
| `ASC_ISSUER_ID`      | App Store Connect issuer ID                                                 |
| `ASC_KEY_P8`         | contents of the `AuthKey_XXXX.p8` file (paste the text, not base64)         |

1. **Identifier**: <https://developer.apple.com/account/resources/identifiers> → **+** → App IDs →
   `com.gpmartello.orrery`.
2. **Certificate**: Certificates → **+** → _Apple Distribution_ (CSR from Keychain Access as above),
   download, double-click, export as `.p12` from Keychain Access → `IOS_P12_BASE64` + `IOS_P12_PASSWORD`.
3. **Profile**: Profiles → **+** → _App Store Connect_ → choose the App ID and the certificate →
   download `.mobileprovision` → `base64 -i Orrery_AppStore.mobileprovision | pbcopy` → `IOS_PROFILE_BASE64`.
4. **App record**: <https://appstoreconnect.apple.com> → _Apps_ → **+** → New App with that bundle ID.
5. **API key**: App Store Connect → _Users and Access → Integrations → App Store Connect API_ →
   generate a key with _App Manager_ access → note the Key ID (`ASC_KEY_ID`) and Issuer ID
   (`ASC_ISSUER_ID`), download the `.p8` once and paste its text into `ASC_KEY_P8`.

With the three `IOS_*` secrets the workflow archives and exports a signed `.ipa` (attached to the
release); with the three `ASC_*` secrets too it uploads it to TestFlight.

## GitHub token

Releases use the built-in `GITHUB_TOKEN` (the workflow requests `contents: write`); nothing to add.
