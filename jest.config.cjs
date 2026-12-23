/** @type {import('jest').Config} */
module.exports = {
  clearMocks: true,
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // `server-only` is a React bundler directive that throws outside a server render.
    // Next's own preset (next/jest) maps it to an empty module for tests; match that
    // so the real server modules are exercised instead of being replaced wholesale.
    // The package only exports ".", so the shim is resolved by file path.
    '^server-only$': require.resolve('server-only').replace(/index\.js$/, 'empty.js'),
  },
  // Build output contains its own package.json, which collides with the root one in Jest's haste map.
  testPathIgnorePatterns: ['/node_modules/', '/\\.next/'],
  modulePathIgnorePatterns: ['<rootDir>/\\.next/'],
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: { module: 'commonjs' } }],
  },
}
