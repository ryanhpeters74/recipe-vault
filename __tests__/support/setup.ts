// expo-crypto is a native module; in Node tests, back randomUUID with Node's implementation.
jest.mock('expo-crypto', () => ({
  randomUUID: () => (require('node:crypto') as typeof import('node:crypto')).randomUUID(),
}));
