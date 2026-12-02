// Decides what counts as a native change for the 'fingerprint' runtime version (app.config.js). The runtime
// version of a build and of every over-the-air update is a hash of the project's native surface; an update
// reaches only builds whose hash matches. See docs/release-process.md ("Over-the-air updates").
//
// eas.json is left out of the hash: the release workflow rewrites it before building (it adds the App Store
// Connect app id), so hashing it would make the workflow's fingerprint differ from the one on your machine,
// and nothing in it changes the native code (no ios.buildConfiguration or android.gradleCommand overrides).
// If you ever add one of those to eas.json, remove this line.
//
// The npm scripts in package.json and .gitignore are left out too: editing a script or an ignore line
// (adding a release:* command, say) changes no native code and shouldn't force a store build.
//
// The app version stays in the hash on purpose: an update must never reach a build with an older version,
// because the app reads its own version from the JavaScript bundle (APP_VERSION) for the update prompt.
/** @type {import('@expo/fingerprint').Config} */
module.exports = {
	ignorePaths: ['eas.json'],
	sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore'],
};
