'use strict'

const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
const sharedRoot = path.resolve(__dirname, '../packages/shared')

// Watch the symlinked `@portfolio/shared` package so Metro bundles its pure TypeScript modules
// directly without requiring a separate build step or merging the mobile lockfile into root.
config.watchFolders = [...(config.watchFolders ?? []), sharedRoot]
config.resolver = {
  ...config.resolver,
  nodeModulesPaths: [path.resolve(__dirname, 'node_modules')],
  extraNodeModules: {
    '@portfolio/shared': sharedRoot,
  },
}

module.exports = config
