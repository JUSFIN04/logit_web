# ADR 0002: Additive ACL Inheritance

## Status
Accepted

## Decision
Document and folder access inherits upward (document → folder → parent
folder). Direct user and group grants add to inherited access. Setting
`inherit_permissions` to `false` on a document or folder stops inheritance
at that entity while preserving its direct grants and ownership.

Public or unlisted visibility remains an independent way to view an entity;
stopping folder inheritance does not silently change its visibility.

## Why
Sharing a child with one person should not unexpectedly remove the parent
folder's collaborators. An explicit restricted-access setting makes the
exception visible and deliberate.

## Alternatives rejected
- Replacing inherited access whenever a child has direct grants: surprising
  for ordinary “add a collaborator” sharing
- Never inherit: every entity needs explicit grants (verbose)
