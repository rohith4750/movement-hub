// Movement Hub mobile is a standalone project inside the monorepo (not an npm workspace),
// so it keeps its own React / React Native versions. Pin Metro to this folder's node_modules
// so it never picks up the web app's React from the repo root.
const path = require("path");
// Sentry's wrapper around Expo's default config: gives each bundle and its source map a matching Debug ID, so crash
// reports show the real file and line (see src/lib/sentry.ts).
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

const config = getSentryExpoConfig(__dirname);
config.watchFolders = [__dirname];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")];

module.exports = config;
