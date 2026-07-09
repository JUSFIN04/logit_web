# ADR 0003: Single Generic Job Queue

## Status
Accepted

## Decision
All async work (notifications, reminders, search indexing,
facilitation scoring, exports) flows through one `jobs` table.
No specialized queues.

## Why
One retry mechanism. One monitoring surface. One worker pattern.
Specialized queues each reinvent error handling and retry logic.

## Consequences
Job `kind` field is the dispatch mechanism. Workers route by kind.
New async work = new kind + new handler. No new tables needed.
