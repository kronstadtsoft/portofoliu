import type { ConfigContext, ExpoConfig } from 'expo/config'
import { AndroidConfig, withAndroidManifest, withAppBuildGradle } from 'expo/config-plugins'

// app.json holds the values of every build. This file adds:
//
// 1. Plain HTTP to a local dev server only when APP_VARIANT=development and either an explicit
//    local dev flag (PORTOFOLIU_LOCAL_DEV=1) or an EAS development profile is active. Preview,
//    production, and local release builds speak HTTPS only.
// 2. Deterministic numeric version codes derived from `version`: 0.1.0 -> 100.
// 3. Optional hardware declarations on Android so tablets and Chromebooks are supported.
// 4. Disabling Android Auto Backup (`android:allowBackup="false"`) so cached snapshots never
//    upload to Google cloud backups.
// 5. Firebase's settings file, which Android needs to receive price alerts, from the path in
//    PORTOFOLIU_GOOGLE_SERVICES. A build without it works, and cannot turn those alerts on.
// 6. External upload keystore signing for local Gradle release builds (scripts/mobile-release.ts).

export function versionCode(version: string): number {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number)
  return major * 10_000 + minor * 100 + patch
}

const UPLOAD_SIGNING_BLOCK = `
    signingConfigs {
        upload {
            if (project.hasProperty('PORTOFOLIU_UPLOAD_STORE_FILE')) {
                storeFile file(project.property('PORTOFOLIU_UPLOAD_STORE_FILE'))
                storePassword project.property('PORTOFOLIU_UPLOAD_STORE_PASSWORD')
                keyAlias project.property('PORTOFOLIU_UPLOAD_KEY_ALIAS')
                keyPassword project.property('PORTOFOLIU_UPLOAD_KEY_PASSWORD')
            }
        }
    }
`

function withUploadSigning(config: ExpoConfig): ExpoConfig {
  return withAppBuildGradle(config, (modConfig) => {
    let gradle = modConfig.modResults.contents
    if (!gradle.includes('signingConfigs.upload')) {
      const withBlock = gradle.replace(/android \{\n/, `android {\n${UPLOAD_SIGNING_BLOCK}`)
      if (withBlock === gradle) {
        throw new Error('Could not find `android {` block in android/app/build.gradle')
      }
      const withRelease = withBlock.replace(
        /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
        "$1signingConfig project.hasProperty('PORTOFOLIU_UPLOAD_STORE_FILE') ? signingConfigs.upload : signingConfigs.debug",
      )
      if (withRelease === withBlock) {
        throw new Error(
          'Could not patch release signingConfig in android/app/build.gradle; Expo template changed',
        )
      }
      gradle = withRelease
    }
    modConfig.modResults.contents = gradle
    return modConfig
  })
}

const OPTIONAL_FEATURES = ['android.hardware.screen.portrait', 'android.hardware.fingerprint']

function withOptionalHardware(config: ExpoConfig): ExpoConfig {
  return withAndroidManifest(config, (modConfig) => {
    const { manifest } = modConfig.modResults
    const features = manifest['uses-feature'] ?? []
    for (const name of OPTIONAL_FEATURES) {
      if (!features.some((feature) => feature.$['android:name'] === name)) {
        features.push({ $: { 'android:name': name, 'android:required': 'false' } })
      }
    }
    manifest['uses-feature'] = features
    return modConfig
  })
}

// Firebase would otherwise ask Google for a token at the first start, before the member turned
// anything on.
function withoutFirebaseAutoInit(config: ExpoConfig): ExpoConfig {
  return withAndroidManifest(config, (modConfig) => {
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults),
      'firebase_messaging_auto_init_enabled',
      'false',
    )
    return modConfig
  })
}

function withoutBackup(config: ExpoConfig): ExpoConfig {
  return withAndroidManifest(config, (modConfig) => {
    const { manifest } = modConfig.modResults
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] ?? 'http://schemas.android.com/tools'
    for (const application of manifest.application ?? []) {
      const attributes: Record<string, string | undefined> = application.$
      attributes['android:allowBackup'] = 'false'
      const replaced = (attributes['tools:replace'] ?? '').split(',').filter(Boolean)
      if (!replaced.includes('android:allowBackup')) {
        replaced.push('android:allowBackup')
      }
      attributes['tools:replace'] = replaced.join(',')
    }
    return modConfig
  })
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const development = process.env.APP_VARIANT === 'development'
  const profile = process.env.EAS_BUILD_PROFILE
  const localDev = process.env.PORTOFOLIU_LOCAL_DEV === '1'
  if (development && !localDev && !profile?.startsWith('development')) {
    throw new Error(
      `APP_VARIANT=development requires PORTOFOLIU_LOCAL_DEV=1 or an EAS development profile, not ${profile ?? 'none'}`,
    )
  }
  const googleServices = process.env.PORTOFOLIU_GOOGLE_SERVICES
  const version = config.version ?? '0.0.0'
  const base: ExpoConfig = {
    name: 'Portofoliu',
    slug: 'portofoliu',
    ...config,
    ios: { ...config.ios, buildNumber: String(versionCode(version)) },
    android: {
      ...config.android,
      versionCode: versionCode(version),
      ...(googleServices ? { googleServicesFile: googleServices } : {}),
    },
  }
  const hardened = withoutFirebaseAutoInit(
    withoutBackup(withOptionalHardware(withUploadSigning(base))),
  )
  if (!development) {
    return hardened
  }
  return {
    ...hardened,
    ios: {
      ...hardened.ios,
      infoPlist: {
        ...hardened.ios?.infoPlist,
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
      },
    },
    plugins: [
      ...(hardened.plugins ?? []),
      ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
    ],
  }
}
