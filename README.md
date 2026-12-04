# logit_web

This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

The UI currently uses a light color scheme, including when the system prefers
dark mode, so inherited text stays readable on its light cards and form surfaces.

Guest direct views require the `024_public_entity_view` migration. Signed-out
visitors can open public or unlisted documents, folders, calendars, and global
or personal tags by direct link. A public folder lists only immediate children
that are independently public; private and unlisted children are not listed.
Unlisted items remain accessible to visitors who have their direct links.
Local and private tags are not available through direct guest links. Existing
bearer share links continue to have their own permissions and access-code rules.
The direct guest view is read-only; anonymous comments, reactions, and attached
forms are not implemented yet.
Guest and share-link views use a resizable feed and preview, with a full-view
option. Share-link contents stay within the same capability: private shared
items are not opened through public direct links.
Nested shared-folder previews require the `025_shared_folder_hierarchy`
migration. Without it, existing shares remain readable but show a notice that
folder hierarchy is unavailable.

Posts (`/dashboard?tab=posts`, also the default dashboard section) combines folders
and documents into one newest-first feed list alongside a selected-post preview.
The two panes stack on small screens; selecting a list entry shows its document
content or folder contents and actions in the preview. On wider screens the feed
starts at one-third of the available width; drag the divider or use the arrow
keys (Home/End for the limits) to resize the panes. Folder cards open a feed of
their direct documents and subfolders. Creation, renaming, sharing
folders, moving documents, and document content previews remain available.
Opening a document from Posts shows its full editor and management controls
within the dashboard. Folder views and open documents have clickable Home /
parent folders / document breadcrumbs; paths only include readable folders.
Direct document URLs remain available, including for shared and public links.
The single New post button opens a form with Document and Folder types, including
folder placement or parent-folder selection.
The former `tab=folders` and `tab=documents` URLs redirect to Posts and preserve
folder selection. Additional sorting and display options are deferred.
The Timeline and Contract draft content blocks require the
`026_timeline_contract_blocks` migration. Timelines currently contain manually
entered events in their entered order; calendar syncing and entity links are not
implemented. Contracts contain editable terms and names only: names are not
signatures or identity verification. Authenticated signing, edit policies, and
contract history are not implemented. Contract content is visible to anyone who
can view the document, including guests with access to a shared or public copy.
Run the Posts rendering and legacy-navigation regressions with
`node --test tests/dashboard-posts.test.mjs`.

Tags, Shared, Notifications, and Forms render below the dashboard's section
navigation, selected by `/dashboard?tab=...`. Filters, form selection, and
pagination stay within the dashboard. Their previous URLs redirect to the
matching dashboard section, preserving query parameters; the notification bell
and public guest form/receipt URLs remain available.

## Publishing, discussions, and guest forms

Apply all Supabase migrations, including
[`022_discussions_and_guest_forms`](./supabase/migrations/20261101000000_022_discussions_and_guest_forms.sql),
after the sharing migration.
Until this schema is installed, the feed shows an explicit upgrade notice and
keeps the legacy document feed accessible; new publishing/form pages remain
unavailable. Migrations are never applied automatically to a connected database.

- `/feed` has separate Home, Following, Groups, Tags, Folders, Entities,
  and Documents feeds. Documents preserves the existing document/activity view.
  Following uses existing resource/profile follows. Sidebar lists are bounded;
  resource pages also link directly to their scoped feeds. Context sidebars
  show accessible attached tags, a document's parent folder, folder children,
  and tagged resources without widening their permissions.
- Blog posts and forum threads use `/threads/[id]`, with replies, reply targets,
  author editing, locking, and removal. Publishing and feed browsing currently
  require sign-in. "Public" posts mean all signed-in users, not anonymous readers.
- A post has at most one audience context. Context membership/ACL is checked
  on every read and write, even if the post is marked public or the reader is
  its author. Tags do not grant access to tagged documents. An inserted document
  preserves its separate permissions and opens the existing document editor.
  DMs remain in their private inbox and are not mixed into feeds.
- `/notifications` supports unread/category filters, pagination, and mark-read
  actions. Replies notify the post author and parent-reply author (at most two
  recipients); guest submissions notify the host. Alerts respect in-app
  preferences and use generic text, avoiding private content in alert previews.
  General subscription fan-out remains the existing worker's responsibility.
- `/forms` lets hosts create text-question forms and generate or supply codes.
  Individual invitations are single-use and host-labeled; shared codes have
  a bounded use count. Codes expire, can be revoked, and are bcrypt-hashed.
  Codes require 8-64 printable ASCII characters without spaces. Each form
  supports up to 100 active codes; eight failed codes cause a global per-form
  ten-minute cooldown (including temporary lockout of legitimate guests).
- Guests use `/forms/[token]` without an account and receive a private
  `/guest/[token]` receipt dashboard for status and host responses. Form and
  receipt bearer tokens are random, stored only as SHA-256 hashes, and must be
  saved when issued. Hosts can close/reopen forms and review submissions.
  Anyone holding a receipt link can see its updates; do not redistribute it.
- An accepted invitation/access code is **authorization, not verified identity**.
  Guest names are self-reported, including names associated with host-issued
  invitations. Email/SMS contact verification, external notification delivery,
  rich blog formatting, and general document form-block integration are
  deferred. No delivery is simulated, and no provider credentials are required
  for this stage.

Validate with `npx tsc --noEmit`, `npm run build`, focused ESLint, and
`node --experimental-strip-types --test tests/discussions.test.mjs` (Node 22+).
With the
local Supabase stack running, execute:

```bash
supabase test db --local supabase/tests/022_discussions_test.sql
```

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
