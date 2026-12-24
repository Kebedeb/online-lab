// The only host feature models and their tests may use: printing measured
// numbers. Everything else a model needs is plain JavaScript (ES2023), so a
// model works the same in the browser, in Node, and in tests.
declare const console: {
  log(...values: unknown[]): void
}
