const fs = require('fs');
const path = require('path');

// Added during `prebuild` step
// Handle google-services.json from environment variable
// Can run `npm run env:android` to set this env variable for development builds
const googleServicesPath = process.env.GOOGLE_SERVICES_JSON;
// Create the google-services.json file
if (googleServicesPath && fs.existsSync(googleServicesPath)) {
	const targetPath = path.join(__dirname, 'google-services.json');
	fs.copyFileSync(googleServicesPath, targetPath);
	console.log('✅ Successfully copied google-services.json');
}

// Handle GoogleService-Info.plist from environment variable
const googleServiceInfoPath = process.env.GOOGLE_SERVICE_INFO_PLIST;
// Create the GoogleService-Info.plist file
if (googleServiceInfoPath && fs.existsSync(googleServiceInfoPath)) {
	const targetPath = path.join(__dirname, 'GoogleService-Info.plist');
	fs.copyFileSync(googleServiceInfoPath, targetPath);
	console.log('✅ Successfully copied GoogleService-Info.plist');
}

// The iOS share extension (the "Angelia" entry in the share sheet) is its own app target with its own
// bundle id and provisioning profile. The extension and the app talk through an App Group; the plugin
// copies shared files there and the app reads them. See docs/2026/12/11/SHARE_INTENT.md.
const IOS_BUNDLE_ID = 'com.angelia.app';
const SHARE_EXTENSION_NAME = 'AngeliaShare';
const SHARE_EXTENSION_BUNDLE_ID = `${IOS_BUNDLE_ID}.share-extension`;
// App Group ids are unique across ALL Apple developer teams, and `group.com.angelia.app` (the plugin's default)
// is already registered by another team, so EAS can't create it ("not available"). Ours is distinct.
const SHARE_APP_GROUP = `group.${IOS_BUNDLE_ID}.shared-media`;

export default {
	expo: {
		owner: 'novamoon',
		name: 'Angelia',
		slug: 'angelia',
		version: '1.0.10',
		orientation: 'portrait',
		icon: './assets/images/icon.png',
		scheme: 'angelia',
		userInterfaceStyle: 'automatic',
		ios: {
			supportsTablet: true,
			bundleIdentifier: IOS_BUNDLE_ID,
			googleServicesFile: './GoogleService-Info.plist',
			infoPlist: {
				ITSAppUsesNonExemptEncryption: false,
				// Analytics and Crashlytics wait for the person's choice (Settings > "Share usage and crash reports"):
				// nothing is collected until the app turns it on (src/lib/analytics). No advertising ID, no ad
				// storage or personalisation, and screens are reported by route pattern, not by the OS.
				FIREBASE_ANALYTICS_COLLECTION_ENABLED: false,
				FirebaseAutomaticScreenReportingEnabled: false,
				GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_STORAGE: false,
				GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_USER_DATA: false,
				GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_PERSONALIZATION_SIGNALS: false,
			},
		},
		android: {
			adaptiveIcon: {
				foregroundImage: './assets/images/android-icon-foreground.png',
				backgroundImage: './assets/images/android-icon-background.png',
				monochromeImage: './assets/images/android-icon-monochrome.png',
			},
			package: 'com.angelia.app',
			softwareKeyboardLayoutMode: 'pan',
			googleServicesFile: './google-services.json',
			// Firebase Analytics (play-services-measurement) adds the advertising-ID permission and the
			// Privacy Sandbox ad-services ones; we use no ad ID or attribution (docs/analytics.md).
			blockedPermissions: [
				'com.google.android.gms.permission.AD_ID',
				'android.permission.ACCESS_ADSERVICES_AD_ID',
				'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
			],
		},
		web: {
			output: 'static',
			favicon: './assets/images/favicon.png',
		},
		plugins: [
			'./plugins/withFirebaseMessagingColor',
			'expo-router',
			[
				'expo-audio',
				{
					microphonePermission: 'Allow $(PRODUCT_NAME) to access your microphone.',
				},
			],
			'@react-native-community/datetimepicker',
			[
				'expo-splash-screen',
				{
					backgroundColor: '#ffffff',
					image: './assets/images/splash-icon.png',
					imageWidth: 200,
				},
			],
			'@react-native-firebase/app',
			'./plugins/withFirebaseAppConfigure',
			'@react-native-firebase/auth',
			'@react-native-firebase/messaging',
			'@react-native-firebase/crashlytics',
			'./plugins/withFirebaseAnalytics',
			'@react-native-google-signin/google-signin',
			[
				'expo-notifications',
				{
					icon: './assets/images/icon.png',
					color: '#ffffff',
				},
			],
			[
				'expo-build-properties',
				{
					ios: {
						useFrameworks: 'static',
						forceStaticLinking: [
							'RNFBApp',
							'RNFBAnalytics',
							'RNFBAuth',
							'RNFBCrashlytics',
							'RNFBFirestore',
							'RNFBMessaging',
							'RNFBStorage',
						],
					},
					android: {
						minSdkVersion: 24,
					},
				},
			],
			'expo-video',
			'expo-web-browser',
			[
				// Photos and videos only (no text or links). A share sheet offers Angelia for up to
				// 100 of each at once; the composer takes the first MAX_FILES.
				'expo-share-intent',
				{
					iosActivationRules: {
						NSExtensionActivationSupportsImageWithMaxCount: 100,
						NSExtensionActivationSupportsMovieWithMaxCount: 100,
					},
					// 'Angelia Share' becomes the target AngeliaShare; it must differ from the app target 'Angelia'.
					iosShareExtensionName: 'Angelia Share',
					iosShareExtensionBundleIdentifier: SHARE_EXTENSION_BUNDLE_ID,
					iosAppGroupIdentifier: SHARE_APP_GROUP,
					// The EAS appExtensions entry is written out below instead of added by the plugin: the
					// plugin would add a second one next to it and refuse to build.
					disableExperimental: true,
					androidIntentFilters: ['image/*', 'video/*'],
					androidMultiIntentFilters: ['image/*', 'video/*'],
				},
			],
			[
				'react-native-vision-camera',
				{
					cameraPermissionText: 'Angelia needs camera access to let you capture photos and videos for posts.',
					enableMicrophonePermission: true,
					microphonePermissionText: 'Angelia needs microphone access to record audio with your videos.',
				},
			],
		],
		experiments: {
			typedRoutes: true,
		},
		extra: {
			router: {},
			eas: {
				projectId: '966178ad-a43f-425c-9ca2-b31b4a367d7c',
				build: {
					experimental: {
						ios: {
							// Tells EAS about the share extension target so it can create its provisioning profile and sign it.
							appExtensions: [
								{
									targetName: SHARE_EXTENSION_NAME,
									bundleIdentifier: SHARE_EXTENSION_BUNDLE_ID,
									entitlements: {
										'com.apple.security.application-groups': [SHARE_APP_GROUP],
									},
								},
							],
						},
					},
				},
			},
		},
		updates: {
			url: 'https://u.expo.dev/966178ad-a43f-425c-9ca2-b31b4a367d7c',
		},
		// An over-the-air update only reaches builds with the same runtime version. 'fingerprint' hashes
		// everything native (the app version, plugins, native dependencies, assets), so an update reaches
		// exactly the builds it is compatible with and a native change can never ship as an update.
		// What counts: fingerprint.config.js. How releases use it: docs/release-process.md ("Over-the-air updates").
		runtimeVersion: {
			policy: 'fingerprint',
		},
	},
};
