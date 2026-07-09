# ADR 0001: Universal Entity Registry

## Status
Accepted

## Decision
Every significant object registers in a central `entities` table
via BEFORE INSERT trigger. Domain tables use entities.id as their
own primary key.

## Why
Enables comments, votes, citations, follows, likes, notifications,
and facilitation to attach to any object type without schema changes.

## Alternatives rejected
- Per-feature polymorphic tables: too many join patterns
- Single massive table: poor column density

## Consequences
Every domain table needs an entity trigger.
High-volume transactional rows (messages, votes, likes, ledger entries)
are NOT entities — they reference entities but aren't registered.
