# Owner-requested login policy

The owner explicitly approved removing the sign-in failure lockout and the
production rejection of the two former default passwords after being informed
that this weakens protection against password guessing.

## Scope

- `/auth/login` no longer tracks failed attempts or returns the application-level
  "Too many login attempts" response. Wrong credentials still return 401.
- A correctly stored password is accepted in production without the old default-
  password denylist. This does not reset either stored password automatically.
- Owner-managed password rotation accepts at least eight non-padding characters,
  consistently in the backend and Settings form. The 72-byte bcrypt limit and
  existing predictable/repeated-character validation remain.
- Password hashing, Owner-only management, current-Owner-password confirmation,
  role permissions, stale-version checks and role-specific session invalidation
  are unchanged. The separate lockout for incorrect Owner password confirmations
  during credential changes remains; this is not the sign-in lockout.
- No startup reset, data migration, username update or business-record update is
  included. Live passwords must be entered and submitted by the owner in Settings.
  A code push alone must never be reported as a successful live password reset.

## Verification

- Account-form unit tests cover the requested eight-character values and preserve
  an empty optional username field (keep the existing login ID).
- Authentication tests exercise ten failed sign-ins followed by a successful one,
  and acceptance of explicitly configured passwords in production mode.
- Rotation tests update both synthetic logins, verify old credentials fail, and
  compare every non-auth Settings field and every business table before/after.
- Existing tests retain role boundaries, token invalidation, confirmation limits,
  concurrency checks and failure rollback coverage.

Tests must use disposable loopback databases only. Do not publish raw backend
logs because checkout tests can include local signed checkout tokens.

The implementation run passed 30 tests on disposable PostgreSQL 16 using fresh
requirements and a production-shaped import (local Python 3.13), seven frontend
account tests, lint, production build and whitespace checks. The SQLite run also
passed, with the two PostgreSQL-only concurrency checks skipped. Build output
retained the existing >500kB chunk warning. Live password rotation remains an
owner-operated step, not a result of these local tests.
