const { withPodfile, withXcodeProject } = require('@expo/config-plugins');

/**
 * Native setup that @react-native-firebase/analytics and /crashlytics don't do for Expo (iOS side;
 * Android is covered by the crashlytics plugin and by app.config.js `blockedPermissions` + firebase.json):
 *
 * 1. Analytics without the advertising ID. The default Firebase/Analytics pod links AdSupport and
 *    reads the IDFA; `$RNFirebaseAnalyticsWithoutAdIdSupport = true` swaps in Firebase/AnalyticsWithoutAdIdSupport.
 *    Angelia doesn't track across apps, so no ATT prompt is needed (docs/analytics.md).
 * 2. A build phase that uploads dSYMs to Crashlytics, so native iOS crashes show readable stack traces.
 *
 * Both steps are idempotent.
 */

const NO_AD_ID_LINE = '$RNFirebaseAnalyticsWithoutAdIdSupport = true';
const DSYM_PHASE_NAME = 'Upload Crashlytics Symbols';

const withNoAdId = (config) =>
  withPodfile(config, (cfg) => {
    if (!cfg.modResults.contents.includes('$RNFirebaseAnalyticsWithoutAdIdSupport')) {
      cfg.modResults.contents = `${NO_AD_ID_LINE}\n${cfg.modResults.contents}`;
    }
    return cfg;
  });

const withCrashlyticsSymbolUpload = (config) =>
  withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const phases = project.hash.project.objects.PBXShellScriptBuildPhase ?? {};
    const exists = Object.values(phases).some(
      (phase) => phase && typeof phase === 'object' && phase.name === `"${DSYM_PHASE_NAME}"`,
    );
    if (exists) return cfg;

    project.addBuildPhase([], 'PBXShellScriptBuildPhase', DSYM_PHASE_NAME, project.getFirstTarget().uuid, {
      shellPath: '/bin/sh',
      shellScript: '"${PODS_ROOT}/FirebaseCrashlytics/run"',
      // The inputs Firebase documents for the run script, so Xcode orders it after the dSYM is built.
      inputPaths: [
        '"${DWARF_DSYM_FOLDER_PATH}/${DWARF_DSYM_FILE_NAME}/Contents/Resources/DWARF/${TARGET_NAME}"',
        '"$(SRCROOT)/$(BUILT_PRODUCTS_DIR)/$(INFOPLIST_PATH)"',
      ],
    });
    return cfg;
  });

module.exports = (config) => withCrashlyticsSymbolUpload(withNoAdId(config));
