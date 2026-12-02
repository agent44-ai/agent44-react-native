/** @type {import('jest').Config} */
module.exports = {
  preset: 'react-native',
  testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
  setupFiles: ['<rootDir>/__tests__/support/setup.ts'],
  // The backdrop's masks only exist at @3x, which Metro picks but Jest can't resolve.
  moduleNameMapper: { '\\.png$': '<rootDir>/__tests__/support/image.ts' },
  modulePathIgnorePatterns: ['<rootDir>/lib/', '<rootDir>/example/'],
};
