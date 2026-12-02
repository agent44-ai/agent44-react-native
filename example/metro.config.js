// Uses the SDK from this repository (the folder above) with this app's own React and React Native:
// the library's own node_modules (its dev dependencies) are left out, so there's one copy of each.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const root = path.resolve(__dirname, '..');
const escape = (s) => s.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&');
const config = getDefaultConfig(__dirname);

config.watchFolders = [root];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
config.resolver.extraNodeModules = { '@agent44/react-native': root };
// The SDK's `exports` has a `source` condition (src/index.ts); without it Metro looks for the
// blocked lib/ build and warns that package.json is invalid.
config.resolver.unstable_conditionNames = ['source', ...(config.resolver.unstable_conditionNames ?? [])];
config.resolver.blockList = [new RegExp(`^${escape(path.join(root, 'node_modules'))}\\/.*$`), new RegExp(`^${escape(path.join(root, 'lib'))}\\/.*$`)];

module.exports = config;
