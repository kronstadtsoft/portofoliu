# Portofoliu mobile (`mobile/`)

Native iOS and Android client for **Portofoliu**, built with Expo Router and React Native.
Architecture decisions live in [`docs/adr/009-native-mobile-app-in-expo.md`](../docs/adr/009-native-mobile-app-in-expo.md)
and the full reference in [`docs/mobile.md`](../docs/mobile.md).

## Local development (zero EAS Cloud usage)

```bash
cd mobile
pnpm install --frozen-lockfile
APP_VARIANT=development PORTOFOLIU_LOCAL_DEV=1 npx expo run:ios
# or Android (after `adb reverse tcp:5173 tcp:5173`):
APP_VARIANT=development PORTOFOLIU_LOCAL_DEV=1 npx expo run:android
```

## Checks

```bash
cd mobile
pnpm run typecheck
pnpm run test
```

## Local release builds

- Android AAB + Google Play upload: `bun scripts/mobile-release.ts check|keystore|build|submit`
- iOS archive: `npx expo prebuild --platform ios --clean` and archive in Xcode.
