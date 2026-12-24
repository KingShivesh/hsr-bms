# Shared Owner and Staff login controls

Navigation Phase 5, deployed 24 December 2026. Never test recovery on production. There
are two shared role logins, not individual staff accounts.

## Normal changes

Open Club > Settings > Account / Login as Owner. Both Change Owner login and
Change Staff login require the **current Owner password**. Staff cannot manage
either login. A blank new login ID retains the current ID.

New IDs: 3-40 ASCII letters, numbers, dots, underscores or hyphens, starting
with a letter or number; the two IDs cannot match, ignoring case. Passwords:
12 non-padding characters minimum, 72 UTF-8 bytes maximum, matching confirmation,
not a trivial/common value or the target's current password. Prefer a long
unique passphrase; this limited policy is not a strength guarantee. Existing
bcrypt hashing is retained. Passwords/hashes are never returned. Visibility
defaults off; secrets are held only in form memory, not browser storage.

Five wrong Owner confirmations within 15 minutes cause a shared 10-minute
confirmation lockout. The additive `login_change_guard` table persists only
counts/timestamps, independently of audit retention/restarts. PostgreSQL RLS is
enabled without public policies. The login-endpoint limiter remains separate.

Only the target role's authentication version increments. Staff changes end
prior Staff sessions; the Owner stays signed in. Owner changes end prior Owner
tokens and return a new JWT for this browser. Same-origin tabs already share
the token store; independent browsers must sign in again. General token expiry
is still 24 hours without silent refresh; Phase 5 does not add token refresh.

Resolve affected-device unsent/unconfirmed orders before a Staff change or any
rename. Drafts are login-ID-isolated and are **not migrated**. This browser blocks
an Owner rename with pending recovery orders. It cannot inspect remote queues;
the acknowledgement checkbox is a human confirmation, not a remote guarantee.
Never clear site storage to resolve uncertain orders.

## Forgotten Owner password: trusted-server recovery

This is a trusted operator procedure, not a public reset link. Authenticate to
the correct hosting provider through the owner's account first. Never share
passwords, connection strings or provider keys in chat, tickets or screenshots.

1. Confirm the correct deployment, a current backup and resolved affected-device
   sends. Use its backend console with its existing environment/requirements.
   If provider access is lost, recover the provider account first. There is no
   application backdoor or seeded-default fallback.
   If the hosting plan has no shell, a trusted operator can use the exact deployed
   checkout and a fresh requirements environment on a secure workstation. Load
   that club's Postgres connection privately into its local environment file,
   require verified TLS and production configuration, and confirm the database
   identity before running. Do not start the application or run a seed script.
   Never paste the connection string into chat or shell history. Remove the
   temporary connection secret from the workstation after verification.
2. In the backend directory run ONE selected command. Omit `--login` to retain
   the ID. Append `--login new.owner.id` only for an intentional rename.

   ```sh
   python recover_logins.py --role admin --apply
   # Staff normally uses Settings. Trusted recovery, if necessary:
   python recover_logins.py --role staff --apply
   ```

3. Type and confirm a new unique passphrase at the hidden terminal prompts.
   It is not echoed or printed. Save it privately before closing. Never put
   it in command arguments, environment variables, shell history or a pipe.
4. Require `business_settings_unchanged=true`. The tool refuses missing/multiple
   Settings rows, foreign-key references or custom Settings triggers/rules. It
   locks the venue and row, changes only the selected ID/hash/version, verifies
   every non-auth Settings field before commit and records a role-only audit
   event. Owner recovery also clears confirmation lockout. It never deletes or
   changes orders, payments, receipts, customers, inventory or sessions.
5. Sign in with the new login in a separate browser. Verify an old session is
   rejected and the other role still works; if the old password is known,
   verify it fails. Read existing club data without inserting test records.
   Keep credentials out of evidence.
6. If recovery refuses or the result is unconfirmed, stop and inspect safe
   provider diagnostics. Connection loss after commit can mean the new password
   is already active. Do not repeatedly reset or disable safeguards.

## Deployment and rollback boundary

One empty security table is added by the existing schema initializer; no
existing credential is seeded, rewritten or rotated. Future rollout requires
the usual idle-club/current-backup approval.

Deploy the secured backend first. Old forms intentionally fail closed with 422
without current password, confirmation and expected version. Refresh Settings
for the new editor; never retain an unsecured endpoint for compatibility.
Other REST contracts are unchanged. Do not revert to the old unsecured backend.
If reverting the frontend, retain the secured backend and additive guard table.
Never restore the entire database just to reverse a password; doing so would
discard business records. Use an Owner-confirmed change or trusted recovery.

Validation/write failures before commit roll back credentials/version; tests
verify the old credentials still work on disposable PostgreSQL. A lost commit
acknowledgement is inherently ambiguous. The UI never automatically retries a
credential write and does not promise the old password is active after an
unconfirmed result. Refresh or check the intended new login before retrying.
