import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
function load(path, mocks = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  })
  const compiledModule = { exports: {} }
  runInNewContext(outputText, {
    module: compiledModule, exports: compiledModule.exports, crypto: globalThis.crypto,
    require: name => name in mocks ? { __esModule: true, ...mocks[name] } : require(name),
  })
  return compiledModule.exports
}

const blocks = load('../src/components/documents/StructuredBlocks.tsx')
const html = (Component, content) => renderToStaticMarkup(React.createElement(Component, { content }))

function find(node, predicate) {
  if (!node || typeof node !== 'object') return undefined
  if (predicate(node)) return node
  for (const child of React.Children.toArray(node.props?.children)) {
    const result = find(child, predicate)
    if (result) return result
  }
}

test('timeline shows entered events in order and handles an empty timeline', () => {
  const output = html(blocks.TimelineView, { title: 'Roadmap', events: [
    { date: '2026-03-04', title: 'Second', description: 'Details' },
    { date: '2026-01-02', title: 'First', description: '' },
  ] })
  assert.match(output, /Roadmap/)
  assert.match(output, /dateTime="2026-03-04"/)
  assert.ok(output.indexOf('Second') < output.indexOf('First'))
  assert.match(output, /Details/)
  assert.match(html(blocks.TimelineView, { events: [] }), /No timeline events yet/)
})

test('timeline editor adds, edits, and removes events without changing other fields', () => {
  let content = { title: 'Roadmap', events: [] }
  const render = () => blocks.TimelineForm({ content, onChange: next => { content = next } })
  find(render(), e => e.type === 'button' && e.props.children === '+ Add event').props.onClick()
  find(render(), e => e.type === 'input' && e.props.type === 'date').props.onChange({ target: { value: '2026-03-04' } })
  const title = find(render(), e => e.type === 'input' && e.props.value === '')
  title.props.onChange({ target: { value: 'Launch' } })
  assert.equal(content.events[0].date, '2026-03-04')
  assert.equal(content.events[0].title, 'Launch')
  assert.equal(content.title, 'Roadmap')
  find(render(), e => e.type === 'button' && e.props.children === 'Remove event').props.onClick()
  assert.equal(content.events.length, 0)
})

test('contract editor and viewer identify names as unverified, not signatures', () => {
  let content = { title: 'Agreement', parties: 'A and B', terms: 'First term\nSecond term', signers: [] }
  const render = () => blocks.ContractForm({ content, onChange: next => { content = next } })
  find(render(), e => e.type === 'button' && e.props.children === '+ Add name').props.onClick()
  find(render(), e => e.type === 'input' && e.props.value === '').props.onChange({ target: { value: 'Alex' } })
  const output = html(blocks.ContractView, content)
  assert.match(output, /Agreement/)
  assert.match(output, /First term\nSecond term/)
  assert.match(output, /Alex/)
  assert.match(output, /not signatures or identity verification/)
  find(render(), e => e.type === 'button' && React.Children.toArray(e.props.children).join('') === 'Remove name 1').props.onClick()
  assert.equal(content.signers.length, 0)
})

test('document renderer uses both structured blocks', () => {
  const editor = load('../src/components/documents/DocumentEditor.tsx', {
    'next/navigation': { useRouter: () => ({}) },
    '@/lib/supabase/client': { createClient() {} },
    '@/components/tags/TagPicker': { default: () => null },
    './TableCell': {},
    './Invoice': {},
    './StructuredBlocks': blocks,
  })
  const item = (type, content) => ({ id: 'item', type, content, created_at: '', order_key: null })
  assert.match(renderToStaticMarkup(editor.renderItem(item('timeline', { title: 'Milestones', events: [] }))), /Milestones/)
  assert.match(renderToStaticMarkup(editor.renderItem(item('contract', { title: 'Draft', signers: [] }))), /not signatures/)
})

test('public and share document views render structured content', () => {
  const GuestView = load('../src/components/public/GuestPostsView.tsx', {
    'next/link': { default: ({ children, ...props }) => React.createElement('a', props, children) },
    '@/components/dashboard/PostsSplitView': { default: ({ feed, preview }) => React.createElement(React.Fragment, null, feed, preview) },
    '@/components/documents/StructuredBlocks': blocks,
  }).default
  for (const shared of [false, true]) {
    const output = renderToStaticMarkup(React.createElement(GuestView, {
      shared,
      content: { type: 'document', title: 'Post', items: [
        { type: 'timeline', content: { title: 'Schedule', events: [{ title: 'Launch', date: '2026-01-01', description: '' }] } },
        { type: 'contract', content: { title: 'Draft', terms: 'Terms here', signers: ['Alex'] } },
      ] },
    }))
    assert.match(output, /Schedule/)
    assert.match(output, /Launch/)
    assert.match(output, /Terms here/)
    assert.match(output, /not signatures or identity verification/)
  }
})

test('create and update item routes accept and persist both block types', async () => {
  const writes = []
  const query = {
    select() { return this }, eq() { return this }, is() { return this },
    single() { return Promise.resolve({ data: { id: 'existing', owner_id: 'owner' } }) },
    insert(value) { writes.push(value); return Promise.resolve({ error: null }) },
    update(value) { writes.push(value); return this },
    then(resolve) { return resolve({ error: null }) },
  }
  const db = { from: () => query }
  const auth = {
    ...db,
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }), getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
  }
  const mocks = {
    '@/lib/supabase/server': { createClient: async () => auth, createClientWithAccessToken: async () => db },
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
  }
  const create = load('../src/app/api/documents/[id]/items/route.ts', mocks).POST
  const update = load('../src/app/api/documents/[id]/items/[itemId]/route.ts', mocks).PATCH
  for (const type of ['timeline', 'contract']) {
    const content = { title: type }
    const created = await create({ json: async () => ({ type, content }) }, { params: Promise.resolve({ id: 'document' }) })
    assert.equal(created.status, 201)
    assert.equal(writes.at(-1).type, type)
    assert.equal(writes.at(-1).content.title, type)
    const updated = await update({ json: async () => ({ type, content }) }, { params: Promise.resolve({ id: 'document', itemId: 'item' }) })
    assert.equal(updated.status, 200)
    assert.equal(writes.at(-1).type, type)
    assert.equal(writes.at(-1).content.title, type)
  }
})
