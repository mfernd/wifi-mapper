[private]
default:
    @just --list --unsorted

# Run the app, reachable from a phone on the same Wi-Fi
dev: install
    pnpm dev --host

# Build, then serve the production version at the same address as `dev`
preview: build
    pnpm preview --host --port 4180 --strictPort

# Install the exact versions of the lockfile
install:
    @pnpm install --frozen-lockfile --silent

# Build the static site into dist/
build: install
    pnpm build

# Check the types
check: install
    pnpm check

# Run the unit tests
[positional-arguments]
test *args: install
    pnpm test "$@"

# Run the browser tests, with the system Chromium if there is one
[positional-arguments]
e2e *args: install
    CHROMIUM_PATH="${CHROMIUM_PATH:-$(command -v chromium || true)}" pnpm e2e "$@"

# Download Playwright's own Chromium, for systems without one
e2e-browser: install
    pnpm exec playwright install chromium

# Everything the deploy workflow checks, plus the browser tests
ci: check test build e2e

# Move every dependency to its latest version
update:
    pnpm update --latest

# Remove generated files
clean:
    rm -rf dist test-results playwright-report
