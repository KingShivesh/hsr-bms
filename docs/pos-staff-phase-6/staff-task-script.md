# Staff Task Script

Status: **Staff testing not yet performed.** Do not enter automated timings here.
Use 1-2 counter staff, their normal hand/device, and an observer with a stopwatch.
Allow one untimed practice round, then three measured rounds per person. Allow
roughly 25-35 minutes; this is a session budget, not a measured completion time.

## Safe Setup

- Local QA only: `http://127.0.0.1:5206/live-floor`, API port 8026. Never use the
  production site for these tasks. Local-only Staff `staff/staff123`; Owner
  `admin/admin123`. These are not production credentials.
- Automated checks have finished. This isolated workspace now contains an
  intentional training fixture: QA menu/member data, no sessions or sales.
  Coordinate before rerunning automated checks; they reset this QA DB.
- Use QA Checkout Tea, QA Checkout Coffee and QA Checkout Member. No real
  customer, payment, account or booking data. UPI is simulated: do not transfer
  money. Cancel the print dialog after preview. Do not send WhatsApp messages.
- Staff performs normal operations. Switch to local Owner for discount,
  historical reprint and day close. Never grant Staff revenue access to pass a test.
- Begin on Live Floor with no dialog open. The observer may prepare independent
  running tables between tasks; exclude setup time and log the starting state.
- Run one round in each theme. On a second device/person, use the mobile width
  normally used at the counter. Do not call desktop browser emulation a phone test.

## Timing And Counting

Read the goal without explaining the buttons. Start the timer at "go"; stop at
the visible confirmation specified below. Count clicks/taps (including field
focus), not typed characters. An already focused field costs no extra focus tap;
a native select counts as two tap equivalents. Record swipes/scrolls separately.
Do not count the observer's fixture setup or screenshot time. Do not coach during
a timed attempt. If blocked, record failure, elapsed time and the help required.

Record every hesitation over two seconds, mis-tap, backtrack, delayed feedback,
and "did it save?" question. Mark whether the cause was discovery, reachability,
unclear wording, feedback, network or correctness. Network wait remains in the
human elapsed time; record it separately if visible.

| ID | Say This Goal | Stop When | Original Tap Target |
| --- | --- | --- | ---: |
| 01 | Start an unnamed walk-in on idle T1 | T1 shows running timer | 1 |
| 02 | Add Tea and Coffee to T1; send both | Server-confirmed order, two bill lines | 4 |
| 03 | Pause T1, then resume it | Both changes visibly acknowledged | 1 + 1 |
| 04 | Move T1's session to idle T2 | T1 idle, T2 same session/food | 3 |
| 05 | Close a prepared table using exact Cash | Receipt, then Next returns to Floor | 3 |
| 06 | Close a prepared table using UPI; confirm only after simulated receipt | Receipt, then Floor | 4 |
| 07 | Find QA Checkout Member and close to Credit | Credit receipt, then Floor | 5 + one query |
| 08 | Close a prepared table with Cash + UPI, entering the Cash portion | Correct split receipt, then Floor | 5 + one amount entry |
| 09 | As Owner, apply 10% with a reason, then Cash checkout | Discounted receipt, then Floor | 4 + reason entry |
| 10 | Add QA Walk-in [initials/round] to the queue | Name appears in Waitlist | 3 + name entry |
| 11 | As Owner, find a QA receipt in Sales and reprint | Print preview opens; cancel, dismiss receipt | 4 + one query |
| 12 | Start a counter order, add a note, disconnect, refresh, then reconnect and send | Same draft restored; one server receipt | Safety probe; record taps, no Phase 0 target |
| 13 | As Owner, review and close the disposable day; enter counted cash | Saved close; no discrepancy silently ignored | 4 + cash entry |

The split target is the verified Phase 3 path; Phase 0's provisional limit was
six. Merge-running-tables and split-an-existing-session are **not built** and
are not success tasks. Do not confuse split tender with session splitting.
Normal orders retain explicit Send and checkout confirmation. Do not remove
financial guards just to hit a tap target.

Day close is last and ends that disposable business date. Repeat independent
rounds only after the engineer resets the QA fixture. Do not change the device
clock, bypass reconciliation, or point cleanup at another database.

## Return Results

Fill [staff-results.csv](staff-results.csv), one row per task/round/person.
Use actual seconds/taps, not estimates. Record theme, device, scrolls, errors,
hesitations and assistance. Leave unperformed rows blank, never zero.

For each task, compare median time and tap count across three rounds, plus
worst time, mistakes and help. Prioritize correctness/duplicate risks first,
then the slowest repeated task or most frequent hesitation. Only tune observed
problems; colors/fonts and accounting rules stay unchanged. Run the relevant
regressions again after a fix. No merge until the owner reviews the findings.
