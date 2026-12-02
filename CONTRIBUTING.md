# Contributing to ista-connect-client

Thank you for your interest in contributing! Please read these guidelines carefully before submitting a pull request.

## Ground Rules (Privacy & Security)

- **Never commit real credentials, tokens, `.har` files, addresses, or real meter serial numbers.** All tests and fixtures must use anonymized/mock data.
- Keep **zero runtime dependencies**: the library relies exclusively on built-in Node.js APIs (`fetch`, `node:crypto`).

## Development Workflow

1. **Never work or commit directly on `main`.** Always fork/branch from `main` (e.g. `feat/water-consumption` or `fix/token-refresh`).
2. Install dependencies and run tests:
   ```bash
   npm install
   npm test
   ```
3. Follow **Conventional Commits** (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
4. Add or update unit tests in `test/client.test.ts` using a mocked `fetch` implementation.
5. Open a Pull Request targeting `main` (merges run CI verification, GitHub Release creation with generated notes, and npm publish when `NPM_TOKEN` is configured).

## Licensing of Contributions

By submitting a pull request to this repository, you agree that your contributions will be licensed under the project's [LICENSE](./LICENSE) (Source-Available Non-Commercial Personal Use License).
