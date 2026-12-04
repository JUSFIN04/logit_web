import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const Link = ({ children, ...props }) => React.createElement('a', props, children)
const navigation = {
  useRouter: () => ({ refresh() {} }),
  redirect: href => { throw new Error(`redirect:${href}`) },
  notFound: () => { throw new Error('not-found') },
}
const stubs = {
  'next/link': { default: Link },
  'next/navigation': navigation,
  '@/components/documents/DocumentEditor': {
    renderItem: item => React.createElement('p', null, item.content?.text),
  },
  '@/components/documents/ShareButton': {
    default: () => React.createElement('button', null, 'Share'),
  },
  '@/components/dashboard/PostsSplitView': {
    default: ({ feed, preview }) => React.createElement(React.Fragment, null, feed, preview),
  },
  '@/lib/client-json': { sendJson() {} },
  '@/lib/supabase/server': {
    createClient: () => { throw new Error('Unexpected database request') },
    createClientWithAccessToken: () => { throw new Error('Unexpected database request') },
  },
  '@/lib/discussions': { contextFeedHref: (table, id) => `/feed?context_table=${table}&context_id=${id}` },
}

function load(relativePath, overrides = {}) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  })
  const compiledModule = { exports: {} }
  const mocks = { ...stubs, ...overrides }
  runInNewContext(outputText, {
    module: compiledModule,
    exports: compiledModule.exports,
    require: name => {
      if (name in mocks) return { __esModule: true, ...mocks[name] }
      if (name.startsWith('@/components/')) return { __esModule: true, default: () => null }
      return require(name)
    },
    URLSearchParams,
    Error,
    fetch: (...args) => globalThis.fetch(...args),
  })
  return compiledModule.exports.default
}

const Posts = load('../src/components/dashboard/DashboardPostsBrowser.tsx')
const folder = (id, created_at, parent_id = null) => ({
  id, name: `Folder ${id}`, created_at, parent_id, visibility: 'private',
})
const document = (id, created_at, folder_id = null) => ({
  id, title: `Document ${id}`, created_at, folder_id, visibility: 'private', description: null,
})
const props = {
  folders: [folder('root', '2026-11-01T00:00:00Z'), folder('child', '2026-11-03T00:00:00Z', 'root')],
  documents: [document('older', '2026-11-02T00:00:00Z', 'root'), document('newest', '2026-11-04T00:00:00Z')],
  documentItems: [],
  shareableFolderIds: ['root'],
}
const render = overrides => renderToStaticMarkup(React.createElement(Posts, { ...props, ...overrides }))
const titles = html => [...html.matchAll(/<span class="block text-sm font-medium text-gray-900[^"]*">(.*?)<\/span>/g)].map(match => match[1])

test('Posts interleaves folders and documents newest first in matching feed cards', () => {
  const html = render()
  assert.deepEqual(titles(html), ['Document newest', 'Folder child', 'Document older', 'Folder root'])
  assert.equal((html.match(/<article /g) ?? []).length, 1)
  assert.match(html, /aria-label="Feed list"/)
  assert.match(html, /aria-label="Post preview"/)
  assert.doesNotMatch(html, /New folder/)
  assert.match(html, /New post/)
  assert.doesNotMatch(html, /New document/)
  assert.match(html, /href="\/dashboard\?tab=posts&amp;document=newest"/)
})

test('folder selection shows only direct documents and subfolders with an all-posts link', () => {
  const html = render({ folderId: 'root' })
  assert.deepEqual(titles(html), ['Folder child', 'Document older'])
  assert.match(html, /Viewing folder:/)
  assert.match(html, /href="\/dashboard\?tab=posts"[^>]*>Show all posts/)
  assert.match(html, /Rename folder/)
  assert.match(html, /aria-label="Breadcrumb"/)
  assert.match(html, /href="\/dashboard\?tab=posts&amp;folder=root" aria-current="page"/)
})

test('nested folder breadcrumbs provide in-dashboard ancestor navigation', () => {
  const html = render({ folderId: 'child' })
  assert.match(html, /href="\/dashboard\?tab=posts&amp;folder=root"/)
  assert.match(html, /href="\/dashboard\?tab=posts&amp;folder=child" aria-current="page"/)
  assert.ok(html.indexOf('Folder root</a>') < html.indexOf('Folder child</a>'))
})

test('folder share controls remain permission gated and document previews remain available', () => {
  const html = render({
    documentItems: [{ id: 'content', type: 'text', content: { document_id: 'newest', text: 'Preview text' }, order_key: null, created_at: '2026-11-04T00:00:00Z' }],
  })
  assert.doesNotMatch(html, /<details/)
  assert.match(html, /Preview text/)
  assert.match(html, /Move to/)
  assert.doesNotMatch(render({ shareableFolderIds: [] }), /<button>Share<\/button>/)
})

test('list selection switches the single preview between documents and folders', () => {
  const values = [null, '', '', false, null, null, null]
  let index = 0
  const Component = load('../src/components/dashboard/DashboardPostsBrowser.tsx', {
    react: { ...React, useState: () => { const position = index++; return [values[position], value => { values[position] = value }] } },
  })
  const renderTree = overrides => {
    index = 0
    return Component({ ...props, ...overrides })
  }
  const tree = renderTree()
  const folderButton = findElement(tree, element => element.type === 'button' && element.props['aria-controls'] === 'dashboard-post-preview' && renderToStaticMarkup(element).includes('Folder root'))
  folderButton.props.onClick()
  assert.equal(values[6], 'folder-root')
  const folderHtml = renderToStaticMarkup(renderTree())
  assert.match(folderHtml, /<h3[^>]*><a[^>]*>Folder root<\/a><\/h3>/)
  assert.match(folderHtml, /Folder contents/)
  assert.match(folderHtml, /<button>Share<\/button>/)
  assert.doesNotMatch(renderToStaticMarkup(renderTree({ shareableFolderIds: [] })), /<button>Share<\/button>/)
  const docButton = findElement(renderTree(), element => element.type === 'button' && element.props['aria-controls'] === 'dashboard-post-preview' && renderToStaticMarkup(element).includes('Document older'))
  docButton.props.onClick()
  assert.match(renderToStaticMarkup(renderTree()), /<h3[^>]*><a[^>]*>Document older<\/a><\/h3>/)
  const refreshedHtml = renderToStaticMarkup(renderTree({ documents: [props.documents[1]] }))
  assert.match(refreshedHtml, /<h3[^>]*><a[^>]*>Document newest<\/a><\/h3>/)
})

test('empty feeds distinguish the entire feed from an empty folder', () => {
  assert.match(render({ folders: [], documents: [] }), /No posts yet/)
  assert.match(render({ documents: [], folderId: 'child' }), /No documents or subfolders here yet/)
})

test('dashboard navigation has a single Posts tab and preserves the selected folder', () => {
  const Tabs = load('../src/components/dashboard/DashboardTabs.tsx')
  const html = renderToStaticMarkup(React.createElement(Tabs, {
    profile: null, calendars: [], calendarEvents: [], folders: [], documents: [],
    documentItems: [], groups: [], groupEvents: [], shareableFolderIds: [],
    activeTab: 'posts', selectedFolderId: 'root', panel: null,
  }))
  assert.match(html, /href="\/dashboard\?tab=posts&amp;folder=root" aria-current="page"/)
  assert.match(html, />Posts<\/a>/)
  assert.doesNotMatch(html, />Folders<\/a>|>Documents<\/a>/)
})

test('opening a document renders its panel inside the Posts tab instead of the feed browser', () => {
  const Tabs = load('../src/components/dashboard/DashboardTabs.tsx')
  const html = renderToStaticMarkup(React.createElement(Tabs, {
    profile: null, calendars: [], calendarEvents: [], folders: [], documents: [],
    documentItems: [], groups: [], groupEvents: [], shareableFolderIds: [],
    activeTab: 'posts', panel: null,
    documentPanel: React.createElement('section', { 'aria-label': 'Document editor' }, 'Editor'),
  }))
  assert.match(html, /aria-label="Dashboard sections"/)
  assert.match(html, /aria-label="Document editor"/)
  assert.doesNotMatch(html, /aria-label="Posts feed"/)
})

test('legacy folder and document tabs redirect to Posts preserving query parameters', async () => {
  const Page = load('../src/app/dashboard/page.tsx', { zod: { z: require('zod').z } })
  for (const tab of ['folders', 'documents']) {
    await assert.rejects(Page({ searchParams: Promise.resolve({ tab, folder: 'root', page: '2' }) }),
      /redirect:\/dashboard\?tab=posts&folder=root&page=2/)
  }
})

function findElement(tree, predicate) {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findElement(child, predicate)
      if (found) return found
    }
  } else if (React.isValidElement(tree)) {
    if (predicate(tree)) return tree
    return findElement([tree.props.children, tree.props.feed, tree.props.preview], predicate)
  }
  return null
}

test('split view defaults to one third and supports keyboard and pointer resizing within limits', () => {
    const refs = [
      { current: { getBoundingClientRect: () => ({ left: 100, width: 916 }) } },
      { current: null },
    ]
    let width = 100 / 3
    let refIndex = 0
    const Split = load('../src/components/dashboard/PostsSplitView.tsx', {
      react: {
        ...React,
        useState: () => [width, value => { width = typeof value === 'function' ? value(width) : value }],
        useRef: () => refs[refIndex++],
      },
    })
    const renderTree = () => { refIndex = 0; return Split({ feed: 'Feed', preview: 'Preview' }) }
    const tree = renderTree()
    assert.equal(tree.props.style['--feed-width'], `calc(${100 / 3}% - ${(100 / 3) / 100}rem)`)
    let divider = findElement(tree, element => element.props.role === 'separator')
    assert.equal(divider.props['aria-valuenow'], 33)
    let prevented = false
    divider.props.onKeyDown({ key: 'End', preventDefault: () => { prevented = true } })
    assert.equal(width, 70)
    assert.equal(prevented, true)
    divider = findElement(renderTree(), element => element.props.role === 'separator')
    divider.props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} })
    assert.equal(width, 65)
    divider.props.onKeyDown({ key: 'Home', preventDefault() {} })
    assert.equal(width, 20)
    const handle = { setPointerCapture() {}, getBoundingClientRect: () => ({ width: 16 }) }
    divider.props.onPointerDown({ isPrimary: true, button: 0, pointerId: 7, clientX: 558, currentTarget: handle, preventDefault() {} })
    assert.equal(width, 50)
    divider.props.onPointerMove({ pointerId: 7, clientX: 5000, currentTarget: handle })
    assert.equal(width, 70)
    divider.props.onPointerUp({ pointerId: 7 })
    divider.props.onPointerMove({ pointerId: 7, clientX: 100, currentTarget: handle })
    assert.equal(width, 70)
    divider.props.onPointerDown({ isPrimary: true, button: 0, pointerId: 8, clientX: 100, currentTarget: handle, preventDefault() {} })
    assert.equal(width, 20)
    divider.props.onPointerCancel({ pointerId: 8 })
    divider.props.onPointerMove({ pointerId: 8, clientX: 558, currentTarget: handle })
    assert.equal(width, 20)
})

test('creating folders and documents preserves the selected folder and refreshes the feed', async () => {
  for (const kind of ['folder', 'document']) {
    const values = [kind, ' New post ', 'root', false, null, null]
    let index = 0
    const calls = []
    let refreshed = false
    const Component = load('../src/components/dashboard/DashboardPostsBrowser.tsx', {
      react: { ...React, useState: () => { const position = index++; return [values[position], value => { values[position] = value }] } },
      'next/navigation': { useRouter: () => ({ refresh: () => { refreshed = true } }) },
      '@/lib/client-json': { sendJson: async (...args) => { calls.push(args); return { ok: true } } },
    })

    const tree = Component({ ...props, folderId: 'root' })
    await findElement(tree, element => element.type === 'form').props.onSubmit({ preventDefault() {} })
    assert.deepEqual(calls.map(([url, method, body]) => [url, method, JSON.parse(JSON.stringify(body))]), [[
      `/api/${kind === 'folder' ? 'folders' : 'documents'}`, 'POST',
      kind === 'folder'
        ? { name: 'New post', parent_id: 'root', visibility: 'private' }
        : { title: 'New post', folder_id: 'root', visibility: 'private' },
    ]])
    assert.equal(refreshed, true)
    assert.equal(values[0], null)
    assert.equal(values[3], false)
  }
})

test('the single New post button opens a form that can switch to folder creation', () => {
  const values = [null, '', '', false, null, null]
  let index = 0
  const Component = load('../src/components/dashboard/DashboardPostsBrowser.tsx', {
    react: { ...React, useState: () => { const position = index++; return [values[position], value => { values[position] = value }] } },
  })
  function renderTree() {
    index = 0
    return Component({ ...props, folderId: 'root' })
  }
  const tree = renderTree()
  findElement(tree, element => element.type === 'button' && element.props.children === '+ New post').props.onClick()
  assert.equal(values[0], 'document')
  assert.equal(values[2], 'root')
  const formTree = renderTree()
  assert.match(renderToStaticMarkup(formTree), /<option value="document" selected="">Document<\/option>/)
  const typePicker = findElement(formTree, element => element.type === 'select' && element.props.value === 'document')
  assert.equal(typePicker.props.disabled, false)
  typePicker.props.onChange({ target: { value: 'folder' } })
  assert.equal(values[0], 'folder')
  assert.equal(values[2], 'root')
  const html = renderToStaticMarkup(renderTree())
  assert.match(html, /Folder name/)
  assert.match(html, /Parent folder/)
  assert.match(html, /value="folder" selected/)
  assert.doesNotMatch(html, /\+ New folder/)
})

test('creation failures remain visible and retain the form without a success refresh', async () => {
  const values = ['folder', 'New folder', 'root', false, null, null]
  let index = 0
  let refreshed = false
  const Component = load('../src/components/dashboard/DashboardPostsBrowser.tsx', {
    react: { ...React, useState: () => { const position = index++; return [values[position], value => { values[position] = value }] } },
    'next/navigation': { useRouter: () => ({ refresh: () => { refreshed = true } }) },
    '@/lib/client-json': { sendJson: async () => { throw new Error('Permission denied') } },
  })
  const tree = Component(props)
  await findElement(tree, element => element.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(refreshed, false)
  assert.equal(values[0], 'folder')
  assert.equal(values[3], false)
  assert.equal(values[5], 'Permission denied')
})

async function renderDocumentPath(folderId, folderRows, dashboard = false) {
  const doc = { id: 'c610417c-f805-4af4-b12a-2b552249658f', title: 'Document title', folder_id: folderId, owner_id: 'user', visibility: 'private' }
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) },
    rpc: async () => ({ data: [], error: null }),
    from(table) {
      let id
      const query = {
        select() { return query },
        eq(key, value) { if (key === 'id') id = value; return query },
        is() { return query },
        order: async () => ({ data: [], error: null }),
        maybeSingle: async () => {
          if (table === 'documents') return { data: doc, error: null }
          assert.equal(table, 'folders')
          return folderRows[id] ?? { data: null, error: null }
        },
      }
      return query
    },
  }
  const Panel = load('../src/components/documents/DocumentPanel.tsx', {
    '@/lib/supabase/server': { createClient: async () => db },
    '@/components/documents/DocumentEditor': { default: () => null },
  })
  return renderToStaticMarkup(await Panel({ id: doc.id, userId: 'user', dashboard }))
}

test('single-document breadcrumb links Home, nested folders, and the current document', async () => {
  const html = await renderDocumentPath('child', {
    child: { data: { id: 'child', name: 'Child folder', parent_id: 'root' } },
    root: { data: { id: 'root', name: 'Root folder', parent_id: null } },
  })
  assert.match(html, /aria-label="Breadcrumb"/)
  assert.match(html, /href="\/dashboard\?tab=posts"[^>]*>Home/)
  assert.match(html, /href="\/dashboard\?tab=posts&amp;folder=root"/)
  assert.match(html, /href="\/dashboard\?tab=posts&amp;folder=child"/)
  assert.ok(html.indexOf('Root folder') < html.indexOf('Child folder'))
  assert.match(html, /href="\/documents\/c610417c-f805-4af4-b12a-2b552249658f" aria-current="page"/)
  const embedded = await renderDocumentPath('root', {
    root: { data: { id: 'root', name: 'Root folder', parent_id: null } },
  }, true)
  assert.match(embedded, /href="\/dashboard\?tab=posts&amp;document=c610417c-f805-4af4-b12a-2b552249658f" aria-current="page"/)
})

test('document breadcrumbs handle unfiled documents and inaccessible ancestors', async () => {
  assert.doesNotMatch(await renderDocumentPath(null, {}), /tab=posts&amp;folder=/)
  const html = await renderDocumentPath('child', {
    child: { data: { id: 'child', name: 'Accessible folder', parent_id: 'hidden' } },
  })
  assert.match(html, /Accessible folder/)
  assert.doesNotMatch(html, /folder=hidden/)
})

test('breadcrumb query errors are surfaced instead of displaying a misleading path', async () => {
  await assert.rejects(renderDocumentPath('child', {
    child: { data: null, error: { message: 'Connection failed' } },
  }), /Unable to load document folder path: Connection failed/)
})

test('document panel rejects inaccessible documents and invalid IDs', async () => {
  const Panel = load('../src/components/documents/DocumentPanel.tsx', {
    '@/lib/supabase/server': { createClient: async () => ({
      from: () => {
        const query = {
          select: () => query, eq: () => query, is: () => query,
          maybeSingle: async () => ({ data: null, error: null }),
        }
        return query
      },
    }) },
  })
  await assert.rejects(Panel({ id: 'invalid', userId: 'user', dashboard: true }), /not-found/)
  await assert.rejects(Panel({ id: 'c610417c-f805-4af4-b12a-2b552249658f', userId: 'user', dashboard: true }), /not-found/)
})

test('guest folder view renders only the authorized items returned by the public endpoint', async () => {
  const folderId = 'c610417c-f805-4af4-b12a-2b552249658f'
  const childId = 'a4d7134d-735e-4b54-a526-36cd6bb05ddc'
  const docId = 'f875f924-47d7-4c75-8c2c-b7f30ebc0b99'
  const calls = []
  const GuestView = load('../src/components/public/GuestPostsView.tsx')
  const View = load('../src/components/public/PublicEntityView.tsx', {
    '@/components/public/GuestPostsView': { default: GuestView },
    '@/lib/supabase/server': { createClient: async () => ({
      rpc: async (...args) => {
        calls.push(args)
        return { data: { type: 'folder', id: folderId, title: 'Public folder',
          folders: [{ id: childId, name: 'Child' }],
          documents: [{ id: docId, title: 'Document', description: null }] }, error: null }
      },
    }) },
  })
  const html = renderToStaticMarkup(await View({ table: 'folders', id: folderId }))
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['get_public_entity', { p_table: 'folders', p_id: folderId }]])
  assert.match(html, /aria-label="Feed list"/)
  assert.match(html, /aria-label="Post preview"/)
  assert.match(html, />Child<\/span>/)
  assert.match(html, />Document<\/span>/)
  assert.match(html, /Viewing as a guest/)
})

test('guest feed selection offers direct full view only for independently public items', () => {
  const values = ['root', false]
  let index = 0
  const GuestView = load('../src/components/public/GuestPostsView.tsx', {
    react: { ...React, useState: () => { const position = index++; return [values[position], value => { values[position] = value }] } },
  })
  const content = {
    type: 'folder', title: 'Folder',
    folders: [{ id: 'public-folder', name: 'Public folder' }],
    documents: [{ id: 'public-doc', title: 'Public doc', description: 'Summary' }],
  }
  const renderTree = () => { index = 0; return GuestView({ content, shared: false }) }
  const button = findElement(renderTree(), element => element.type === 'button' && element.props['aria-controls'] === 'guest-post-preview' && renderToStaticMarkup(element).includes('Public doc'))
  button.props.onClick()
  assert.equal(values[0], 'document:public-doc')
  const html = renderToStaticMarkup(renderTree())
  assert.match(html, /href="\/documents\/public-doc"[^>]*>Open full view/)
  assert.match(html, /Open the document to view its content/)
  values[0] = 'folder:public-folder'
  assert.match(renderToStaticMarkup(renderTree()), /href="\/folders\/public-folder"[^>]*>Open full view/)
})

test('shared private document opens full view without navigating outside the share capability', () => {
  const values = ['root', false]
  let index = 0
  const GuestView = load('../src/components/public/GuestPostsView.tsx', {
    react: { ...React, useState: () => { const position = index++; return [values[position], value => { values[position] = value }] } },
  })

  const content = {
    type: 'folder', title: 'Private share',
    folders: [{ id: 'root', name: 'Private share', depth: 0, parent_id: null }, { id: 'child', name: 'Private folder', depth: 1, parent_id: 'root' }],
    documents: [{ id: 'doc', folder_id: 'root', title: 'Private document', description: null, items: [{ type: 'text', content: { text: 'Private content' } }] }],
  }
  const renderTree = () => { index = 0; return GuestView({ content, shared: true }) }
  findElement(renderTree(), element => element.type === 'button' && element.props.children === 'Open full view').props.onClick()
  assert.match(renderToStaticMarkup(renderTree()), /aria-label="Folder contents"/)
  const fullDocument = findElement(renderTree(), element => element.type === 'button' && element.props.children === 'Private document')
  fullDocument.props.onClick()
  assert.match(renderToStaticMarkup(renderTree()), /Private content/)
  findElement(renderTree(), element => element.type === 'button' && element.props.children === 'Back to feed').props.onClick()
  values[0] = 'root'
  const button = findElement(renderTree(), element => element.type === 'button' && element.props['aria-controls'] === 'guest-post-preview' && renderToStaticMarkup(element).includes('Private document'))
  button.props.onClick()
  const preview = renderTree()
  assert.match(renderToStaticMarkup(preview), /Private content/)
  assert.doesNotMatch(renderToStaticMarkup(preview), /href="\/documents\/|href="\/folders\//)
  findElement(preview, element => element.type === 'button' && element.props.children === 'Open full view').props.onClick()
  const full = renderTree()
  assert.match(renderToStaticMarkup(full), /Full view/)
  assert.doesNotMatch(renderToStaticMarkup(full), /aria-label="Feed list"/)
  findElement(full, element => element.type === 'button' && element.props.children === 'Back to feed').props.onClick()
  assert.match(renderToStaticMarkup(renderTree()), /aria-label="Feed list"/)
  assert.equal(values[0], 'document:doc')
})

test('share viewer requires a code and retries invalid codes without showing content', async () => {
  const values = [null, '', false, false, true, null]
  let index = 0
  let effect
  const originalFetch = globalThis.fetch
  const responses = [
    { status: 401, data: { error: 'Access code required', code_required: true } },
    { status: 401, data: { error: 'Incorrect access code' } },
    { status: 200, data: { content: { type: 'document', title: 'Private', items: [] } } },
  ]
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/share-links/token/resolve')
    assert.equal(init.cache, 'no-store')
    const result = responses.shift()
    return { ok: result.status === 200, json: async () => result.data }
  }
  try {
    const Viewer = load('../src/components/documents/ShareLinkViewer.tsx', {
      react: {
        ...React,
        useState: () => { const position = index++; return [values[position], value => { values[position] = value }] },
        useEffect: callback => { effect = callback },
      },
    })
    const renderTree = () => { index = 0; return Viewer({ token: 'token' }) }
    renderTree()
    effect()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(values[2], true)
    assert.equal(values[0], null)
    values[1] = 'wrong'
    findElement(renderTree(), element => element.type === 'form').props.onSubmit({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(values[2], true)
    assert.equal(values[5], 'Incorrect access code')
    assert.equal(values[0], null)
    values[1] = 'correct'
    findElement(renderTree(), element => element.type === 'form').props.onSubmit({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(values[0].title, 'Private')
    assert.equal(values[2], false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('shared selected folder previews only its own children and opens nested documents', () => {
  const values = ['root', false]
  let index = 0
  const GuestView = load('../src/components/public/GuestPostsView.tsx', {
    react: { ...React, useState: () => { const position = index++; return [values[position], value => { values[position] = value }] } },
  })
  const content = {
    type: 'folder', title: 'Root',
    folders: [
      { id: 'root', name: 'Root', depth: 0, parent_id: null },
      { id: 'child', name: 'Child', depth: 1, parent_id: 'root' },
      { id: 'nested', name: 'Nested', depth: 2, parent_id: 'child' },
      { id: 'other', name: 'Other', depth: 1, parent_id: 'root' },
    ],
    documents: [
      { id: 'doc', folder_id: 'child', title: 'Child document', description: null, items: [{ type: 'text', content: { text: 'Child content' } }] },
      { id: 'other-doc', folder_id: 'other', title: 'Other document', description: null, items: [] },
    ],
  }
  const renderTree = () => { index = 0; return GuestView({ content, shared: true }) }
  findElement(renderTree(), element => element.type === 'button' && element.props['aria-controls'] === 'guest-post-preview' && renderToStaticMarkup(element).includes('Child</span>')).props.onClick()
  const tree = renderTree()
  const section = findElement(tree, element => element.props['aria-label'] === 'Folder contents')
  const html = renderToStaticMarkup(section)
  assert.match(html, /Nested/)
  assert.match(html, /Child document/)
  assert.doesNotMatch(html, /Other document|>Other</)
  findElement(section, element => element.type === 'button' && element.props.children === 'Child document').props.onClick()
  assert.match(renderToStaticMarkup(renderTree()), /Child content/)
  values[0] = 'folder:child'
  findElement(renderTree(), element => element.type === 'button' && element.props.children === 'Open full view').props.onClick()
  assert.match(renderToStaticMarkup(renderTree()), /Child document/)
  findElement(renderTree(), element => element.type === 'button' && renderToStaticMarkup(element).includes('Back to Root')).props.onClick()
  assert.equal(values[0], 'root')
  findElement(renderTree(), element => element.type === 'button' && element.props.children === 'Child').props.onClick()
  findElement(renderTree(), element => element.type === 'button' && element.props.children === 'Nested').props.onClick()
  assert.match(renderToStaticMarkup(renderTree()), /No items to show/)
  findElement(renderTree(), element => element.type === 'button' && renderToStaticMarkup(element).includes('Back to Child')).props.onClick()
  assert.equal(values[0], 'folder:child')
})

test('legacy share payload explicitly reports unavailable nested hierarchy', () => {
  const GuestView = load('../src/components/public/GuestPostsView.tsx')
  const html = renderToStaticMarkup(React.createElement(GuestView, {
    shared: true, hierarchyAvailable: false,
    content: { type: 'folder', title: 'Root', folders: [{ id: 'root', name: 'Root', depth: 0 }], documents: [] },
  }))
  assert.match(html, /Nested folder contents are unavailable/)
})

test('guest view rejects unavailable resources and surfaces database failures', async () => {
  const id = 'c610417c-f805-4af4-b12a-2b552249658f'
  for (const [result, expected] of [
    [{ data: null, error: null }, /not-found/],
    [{ data: null, error: { message: 'Database error' } }, /Unable to load public item: Database error/],
  ]) {
    const View = load('../src/components/public/PublicEntityView.tsx', {
      '@/lib/supabase/server': { createClient: async () => ({ rpc: async () => result }) },
    })
    await assert.rejects(View({ table: 'documents', id }), expected)
    await assert.rejects(View({ table: 'documents', id: 'invalid' }), /not-found/)
  }
})
