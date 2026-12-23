# NovaPath iOS

[简体中文](README_zh.md)

NovaPath iOS is the mobile companion to [NovaPath Desktop](../../README.md). The desktop runs the agents. The iOS client is designed to view sessions, follow task progress, and send commands to authorized computers.

**Public build availability.** You can run the app in guest mode, explore the interface, and run the client tests. This build ships without account sign-in. Device discovery, remote sessions, and other account-backed operations require an authenticated integration. Client telemetry is off by default.

## Quick start

1. Install Xcode with the **iOS 27.1 SDK or later**. The project has been verified with **Xcode 27.2**. The app deployment target is **iOS 15.0**.
2. Install Ruby and Bundler. The lockfile uses Bundler `1.17.2` and CocoaPods `1.12.1`. Clone this repository using its **Code** menu, then enter the checkout directory.
3. Install the public dependencies and open the workspace.

```sh
cd apps/ios
bundle install --path vendor/bundle
LOBSTER_BUILD=public bundle exec pod install --deployment
open Novapath.xcworkspace
```

In Xcode, select the `Novapath` scheme and an installed iOS simulator, then choose **Run**.

For a physical device, create `Config/Local.xcconfig` with your own bundle identifier and signing team. Trust your Mac and enable Developer Mode on the device.

```xcconfig
LOBSTER_BUNDLE_IDENTIFIER = com.example.myapp
LOBSTER_DEVELOPMENT_TEAM = YOUR_TEAM_ID
```

## Archive for iPhone and iPad

After configuring signing, run `npm run ios:archive` from the repository root. The public Release archive is written under `apps/ios/build/`. Open the resulting `.xcarchive` in Xcode Organizer to export a signed IPA. To check compilation without signing, run `npm run ios:archive -- CODE_SIGNING_ALLOWED=NO`. An unsigned archive cannot be installed on a device.

## Tests

Run the shared `NovapathTests` scheme on an installed simulator. Run `xcrun simctl list devices available` and replace `SIMULATOR_UDID` below with a device ID from the list.

```sh
xcodebuild test \
  -workspace Novapath.xcworkspace \
  -scheme NovapathTests \
  -destination 'platform=iOS Simulator,id=SIMULATOR_UDID'
```

## Development and contributions

For an iOS-only checkout, run the following once from the repository root to enable the staged-file audit. If you use desktop Husky or custom Git hooks, keep that setup and call `apps/ios/.githooks/pre-commit` from your existing pre-commit hook if needed.

```sh
cd "$(git rev-parse --show-toplevel)"
hook=$(git rev-parse --git-path hooks/pre-commit)
if ! git config --get core.hooksPath >/dev/null && [ ! -e "$hook" ] && [ ! -L "$hook" ]; then
  mkdir -p "$(dirname "$hook")"
  printf '%s\n' '#!/bin/sh' 'exec apps/ios/.githooks/pre-commit' > "$hook"
  chmod +x "$hook"
fi
```

- [Remote-control protocol](docs/remote-control.md) describes version negotiation, session reads, and file delivery.
- [Duo layout](Config/DUO-ADAPTATION.md) describes adaptive layout and simulator checks.
- [Client telemetry and privacy](docs/privacy.md) explains the opt-in behavior.
- [Model icons](docs/model-icons.md) describes the catalog mapping and icon assets.

Use the repository’s **Issues** tab for bugs and feature requests. For UI pull requests, include before-and-after screenshots with sample data. For protocol and recovery changes, describe compatibility and include the relevant test results. Share only redacted log excerpts in public issues.


Authorized developers can use the [extension build instructions](docs/extension.md) in a separate development checkout.

## License

The project uses the [MIT License](LICENSE). Third-party code and assets retain their respective licenses.
