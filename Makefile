# Run every command from the repo root. Each target runs the npm script in one folder.
# The frontend test is a type check of the browser code, not a behaviour test.

.PHONY: install test test-shared test-backend test-frontend test-e2e run run-desktop

install:
	cd shared && npm install
	cd frontend && npm install
	cd backend && npm install
	cd desktop && npm install
	cd e2e && npm install && npx playwright install chromium firefox

test: test-shared test-backend test-frontend

test-shared:
	cd shared && npm test

test-backend:
	cd backend && npm test

test-frontend:
	cd frontend && npm test

# Browser tests (Playwright). Slower than the others, so not part of `make test`.
test-e2e:
	cd e2e && npm test

run:
	cd backend && npm start

run-desktop:
	cd desktop && npm start
