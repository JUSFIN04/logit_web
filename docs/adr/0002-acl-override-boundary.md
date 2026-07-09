# ADR 0002: ACL Override Boundary Inheritance

## Status
Accepted

## Decision
Permissions inherit upward (document → folder → parent folder)
ONLY when the entity has zero permission rows of its own.
Any ACL row stops upward inheritance for that entity.

## Why
Mirrors Google Drive / Notion behavior. Predictable to users.
Prevents accidental permission leakage.

## Alternatives rejected
- Always inherit, child wins: complex to reason about
- Never inherit: every entity needs explicit grants (verbose)
