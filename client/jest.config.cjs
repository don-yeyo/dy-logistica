module.exports = {
  rootDir: '.',
  testEnvironment: 'jsdom',
  testMatch: ['**/__tests__/**/*.test.js'],
  clearMocks: true,
  restoreMocks: true,
  transform: {
    '^.+\\.jsx?$': [
      'babel-jest',
      {
        presets: [['@babel/preset-env', { targets: { node: 'current' } }]]
      }
    ]
  },
  collectCoverageFrom: [
    'src/services/draftStorage.js',
    'src/services/draftSaver.js',
    'src/services/offlineSync.js',
    'src/services/urlResolver.js',
    'src/services/remitoNormalizer.js',
    'src/services/tokenExpiry.js'
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'text-summary', 'lcov'],
  coverageThreshold: {
    global: {
      branches: 85,
      functions: 85,
      lines: 85,
      statements: 85
    }
  }
};
