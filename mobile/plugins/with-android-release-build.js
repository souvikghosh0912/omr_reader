const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

/**
 * The release signing configuration.
 *
 * The Expo template signs release builds with the debug keystore, which
 * produces an APK that installs but cannot be updated in place and is not
 * acceptable for distribution. This plugin points the release build type at
 * a real keystore instead.
 *
 * The credentials live in `keystore.properties` next to this file so that
 * they are not written into the generated Gradle project.
 */
const PROPERTIES_FILE = 'keystore.properties';

/**
 * The ProGuard rules the native modules need.
 *
 * The camera and the Nitro image loader are reached through the JNI
 * registry rather than through Java calls, so R8 cannot see the references
 * and would otherwise strip them.
 */
const PROGUARD_RULES = `
# react-native-vision-camera
-keep class com.mrousavy.camera.** { *; }
-keep class com.mrousavy.** { *; }
-dontwarn com.mrousavy.**

# react-native-nitro-modules
-keep class com.margelo.nitro.** { *; }
-keep class com.margelo.nitro.** { *; }
-dontwarn com.margelo.nitro.**

# react-native-nitro-image
-keep class com.margelo.nitro.image.** { *; }

# react-native-worklets
-keep class com.swmansion.worklets.** { *; }
`;

function readProperties(projectRoot) {
  const file = path.join(projectRoot, PROPERTIES_FILE);

  if (!fs.existsSync(file)) return null;

  const properties = {};

  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;

    const separator = trimmed.indexOf('=');
    if (separator === -1) continue;

    properties[trimmed.slice(0, separator).trim()] = trimmed.slice(separator + 1).trim();
  }

  return properties;
}

/**
 * Adds the release signing configuration to the generated Gradle project.
 */
const withReleaseSigning = (config) =>
  withAppBuildGradle(config, (config) => {
    const properties = readProperties(config.modRequest.projectRoot);

    if (!properties) {
      // Without a keystore the release build falls back to the debug key.
      return config;
    }

    // In SDK 58 the mod hands over a file-info object rather than a string.
    const contents =
      typeof config.modResults === 'string'
        ? config.modResults
        : config.modResults.contents;

    const signingBlock = `    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
        release {
            // The keystore lives outside the generated Android project, so it
            // is resolved from the Gradle root rather than from the module.
            storeFile rootProject.file('../${properties.storeFile}')
            storePassword '${properties.storePassword}'
            keyAlias '${properties.keyAlias}'
            keyPassword '${properties.keyPassword}'
        }
    }`;
    const existingSigning = contents.match(/signingConfigs \{[\s\S]*?\n    \}/);

    let updated;

    if (existingSigning) {
      updated = contents.replace(existingSigning[0], signingBlock);
    } else {
      updated = contents.replace(
        /(\n    defaultConfig \{)/,
        `${signingBlock}\n    defaultConfig {`,
      );
    }

    // Point the release build type at the real key.
    updated = updated.replace(
      /(release \{[^}]*?)signingConfig signingConfigs\.debug/s,
      '$1signingConfig signingConfigs.release',
    );

    if (typeof config.modResults === 'string') {
      config.modResults = updated;
    } else {
      config.modResults.contents = updated;
    }

    return config;
  });

/**
 * Appends the ProGuard rules the native modules need.
 */
const withNativeProguardRules = (config) =>
  withDangerousMod(config, [
    'android',
    async (config) => {
      const file = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );

      if (!fs.existsSync(file)) return config;

      const current = fs.readFileSync(file, 'utf8');

      if (!current.includes('com.mrousavy.camera')) {
        fs.writeFileSync(file, `${current}\n${PROGUARD_RULES}`, 'utf8');
      }

      return config;
    },
  ]);

module.exports = function withAndroidReleaseBuild(config) {
  return withNativeProguardRules(withReleaseSigning(config));
};
