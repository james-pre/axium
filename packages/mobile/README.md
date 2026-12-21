# Axium for Android

The Axium app signs you in to your Axium server and manages your account: your profile, preferences, passkeys, sessions, and notifications.
Other Axium apps, like [Tasks](../tasks/mobile), sign in through it, so install it first.

[<img src="https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png" alt="Get it on Obtainium" height="60">](https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22app.axium%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2Fjames-pre%2Faxium%22%2C%22author%22%3A%22James%20Prevett%22%2C%22name%22%3A%22Axium%22%2C%22preferredApkIndex%22%3A0%2C%22additionalSettings%22%3A%22%7B%5C%22includePrereleases%5C%22%3Afalse%2C%5C%22fallbackToOlderReleases%5C%22%3Atrue%2C%5C%22filterReleaseTitlesByRegEx%5C%22%3A%5C%22%5Emobile%40%5C%22%2C%5C%22versionExtractionRegEx%5C%22%3A%5C%22%5B%5E%40%5D%2B%24%5C%22%2C%5C%22matchGroupToUse%5C%22%3A%5C%22%5C%22%2C%5C%22versionDetection%5C%22%3Atrue%2C%5C%22autoApkFilterByArch%5C%22%3Atrue%2C%5C%22about%5C%22%3A%5C%22Signs%20you%20in%20to%20Axium%20and%20manages%20your%20account%20for%20the%20other%20Axium%20apps.%5C%22%7D%22%7D)

APKs are also attached to each [`mobile@` release](https://github.com/james-pre/axium/releases?q=mobile%40) on GitHub.
Most phones need the `arm64-v8a` APK.

## Development

This package is also the shared library for every Axium Android app, with components, styles, icons, and build configuration.

Builds need the Android SDK command-line tools and JDK 21, at the paths in [`mobile.env`](../../mobile.env).

`npm run dev:mobile` (or `npm run dev:mobile start`) sets up testing against a local dev server. It:

- installs missing SDK packages and creates the emulator
- starts the emulator and a proxy that lets it reach the dev server by the host's names for it, such as entries in `/etc/hosts`
- trusts the dev server's certificate in debug builds (`--server <host:port>`, `localhost:443` by default)
- builds and installs every app, or only the packages given, like `npm run dev:mobile start -- -p tasks`

`--no-build` installs the existing builds. Logs are written to `tmp/mobile`.
`npm run dev:mobile status` shows what is running, and `npm run dev:mobile stop` stops the emulator and proxy.
`npm run dev:mobile help` lists the commands and their options.

Releases are tagged `mobile@<version>` like other Axium packages.
A plugin's app lives in the plugin's `mobile` directory and is released with the plugin, using the plugin's version.
The release workflow signs one APK per ABI and attaches them to the GitHub release.

The Obtainium buttons are generated from the `package.json` of the package that releases each app: the plugin's `axium.apps` name and `description`, or this package's `displayName` and `description`.
Run `npm run build:obtainium` after changing them.
