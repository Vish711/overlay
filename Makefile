# Run every command from the repo root. Each target runs the npm script in one folder.
# The frontend test is a type check of the browser code, not a behaviour test.

.PHONY: install test test-shared test-backend test-frontend run run-desktop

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

run:
	cd backend && npm start

run-desktop:
	cd desktop && npm start
