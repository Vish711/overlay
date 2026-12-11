# Run every command from the repo root. Each target runs the npm script in one folder.
# The frontend test is a type check of the browser code, not a behaviour test.

.PHONY: install test test-shared test-backend test-frontend test-e2e run run-desktop

install:
	cd shared && npm install
	cd frontend && npm install
	cd backend && npm install
	cd desktop && npm install

test: test-shared test-backend test-frontend

test-shared:
	cd shared && npm test

test-backend:
	cd backend && npm test

test-frontend:
	cd frontend && npm test

# Browser tests. They need the Playwright browsers:
#   cd frontend && npx playwright install chromium
# Both builds run first: the test server is the built backend, and it serves
# the built browser code.
test-e2e:
	cd backend && npm run build
	cd frontend && npm run build
	cd frontend && npx playwright test

run:
	cd backend && npm start

run-desktop:
	cd desktop && npm start
