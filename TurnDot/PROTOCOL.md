# TurnDot local messages · version 2

The app uses a synchronous in-process adapter on Android. The test harness uses a localhost socket to exercise the community SDK simulator. Neither is a Bluetooth implementation. The version 2 envelope carries a single complete record per SDK message. All integers are little-endian.

| Offset | Length | Description |
| --- | --- | --- |
| 0 | 3 | ASCII TD2 |
| 3 | 1 | H opens a new session. N carries a normal update. D carries a labelled sample. |
| 4 | 8 | Nonzero session number, increasing for each new handshake |
| 12 | 4 | Increasing sequence within the session. Zero is reserved for opening. |
| 16 | 4 | Milliseconds since the handshake, using a monotonic clock |
| 20 | 2 | Remaining validity in milliseconds, at most 12,000 |
| 22 | 0 to 106 | One ASCII record. The opening message has no body, timestamp or lifetime. |

Records have seven fields separated by vertical bars. The first is TD1, followed by mode, action, amount, unit, 24-hour ETA and a short street or stop. A typical record is `TD1|DRIVE|LEFT|300|m|21:22|Park St`. Unknown amount and unit stay empty. Unknown ETA uses `--:--`. The watch renderer accepts short ASCII road labels up to 19 bytes and substitutes question marks for unsupported characters on the phone. Controls use `TD1|WAIT`, `TD1|REROUTE`, `TD1|CHECK`, `TD1|LOST` or `TD1|STOP`.

A 16-byte reply has the ASCII prefix TA2, a one-byte state and the original session and sequence. A reply reports processing, even when the instruction is unchanged. It does not prove that a screen lit up or that a person saw it.

| Value | Meaning |
| --- | --- |
| 0 | Accepted |
| 1 | Duplicate sequence. A replay does not extend the timer. |
| 2 | Reopen the session |
| 3 | Older session or sequence |
| 4 | Timing error or expired message |
| 5 | Malformed record |

The sender updates immediately on changes and repeats unchanged valid guidance every four seconds while the preview is active. Source validity ends 75 seconds after the Maps post. Rechecking the same notification cannot renew its original lifetime. Remaining validity caps the receiver's 12-second timeout. The receiver measures relative delay from the handshake and rejects packets more than 500 ms early or 2,000 ms late, or beyond the supplied lifetime.

A missing or mismatched reply causes a retry after 0.5 seconds. Two misses force a new handshake. Further retries back off to at most four seconds. Each attempt sends the latest observation. No obsolete turn queue is replayed. Opening a new session clears the display first. A pause drops guidance. Older one-way TD1 fixtures are accepted by the offline watch simulator only before the first version 2 session.

The receiver operates in memory. Session numbers and sequence checks are for ordering only. The design assumes a trusted local peer. There is no remote endpoint or authorization mechanism for wireless operation. A future transport must provide its own authenticated channel, verified end-to-end timing and a compatible runtime.
