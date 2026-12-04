'use client'

import { useEffect, useState } from 'react'

type EntityTable = 'folders' | 'documents' | 'calendars' | 'tags'
type Share = {
  principal_type: 'user' | 'group'
  principal_id: string
  label: string
  role: string
  can_interact: boolean
  can_moderate: boolean
  expires_at: string | null
}
type ShareLink = {
  id: string
  expires_at: string | null
  has_access_code: boolean
  require_sign_in: boolean
  created_at: string
}

function isoDate(value: string) {
  return value ? new Date(value).toISOString() : null
}

export default function ShareModal({
  entityTable,
  entityId,
  onClose,
}: {
  entityTable: EntityTable
  entityId: string
  onClose: () => void
}) {
  const [principalType, setPrincipalType] = useState<'user' | 'group'>('user')
  const [principal, setPrincipal] = useState('')
  const [role, setRole] = useState<'viewer' | 'editor' | 'admin'>('viewer')
  const [canInteract, setCanInteract] = useState(false)
  const [canModerate, setCanModerate] = useState(false)
  const [expiresAt, setExpiresAt] = useState('')
  const [accessCode, setAccessCode] = useState('')
  const [requireSignIn, setRequireSignIn] = useState(false)
  const [shares, setShares] = useState<Share[]>([])
  const [links, setLinks] = useState<ShareLink[]>([])
  const [createdLink, setCreatedLink] = useState('')
  const [inheritsAccess, setInheritsAccess] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  async function requestSharing() {
    const response = await fetch(
      `/api/collaborators?table=${entityTable}&id=${entityId}`,
      { cache: 'no-store' },
    )
    const data = await response.json()
    let settingsResponse: Response | null = null
    let settingsData: { inherit_permissions?: boolean; error?: string } | null = null
    if (entityTable === 'documents' || entityTable === 'folders') {
      settingsResponse = await fetch(
        `/api/share-settings?table=${entityTable}&id=${entityId}`,
        { cache: 'no-store' },
      )
      settingsData = await settingsResponse.json()
    }
    return { response, data, settingsResponse, settingsData }
  }

  function applySharing(result: Awaited<ReturnType<typeof requestSharing>>) {
    if (!result.response.ok) {
      setError(result.data.error ?? 'Unable to load sharing settings.')
    } else {
      setShares(result.data.shares ?? [])
      setLinks(result.data.links ?? [])
    }
    if (result.settingsResponse?.ok && result.settingsData) {
      setInheritsAccess(result.settingsData.inherit_permissions ?? null)
    } else if (result.response.ok && result.settingsResponse) {
      setError(result.settingsData?.error ?? 'Unable to load inherited access settings.')
    }
    setLoading(false)
  }

  async function loadSharing() {
    applySharing(await requestSharing())
  }

  useEffect(() => {
    let cancelled = false
    requestSharing().then(result => {
      if (!cancelled) applySharing(result)
    }).catch(error => {
      if (cancelled) return
      setError(error instanceof Error ? error.message : 'Unable to load sharing settings.')
      setLoading(false)
    })
    return () => { cancelled = true }
    // Load once for the selected entity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityTable, entityId])

  async function handleShare(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setSuccess(null)

    const response = await fetch('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity_table: entityTable,
        entity_id: entityId,
        principal_type: principalType,
        principal: principal.trim(),
        role,
        can_interact: canInteract,
        can_moderate: canModerate,
        expires_at: isoDate(expiresAt),
      }),
    })
    const data = await response.json()
    if (!response.ok) {
      setError(data.error ?? 'Unable to share this item.')
    } else {
      setSuccess(`Shared with ${data.shared_with}.`)
      setPrincipal('')
      await loadSharing()
    }
    setBusy(false)
  }

  async function revokeShare(share: Share) {
    setBusy(true)
    setError(null)
    const response = await fetch('/api/share', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity_table: entityTable,
        entity_id: entityId,
        principal_type: share.principal_type,
        principal_id: share.principal_id,
      }),
    })
    const data = await response.json()
    if (!response.ok) {
      setError(data.error ?? 'Unable to revoke access.')
    } else {
      await loadSharing()
    }
    setBusy(false)
  }

  async function createLink(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setSuccess(null)
    const response = await fetch('/api/share-links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity_table: entityTable,
        entity_id: entityId,
        access_code: accessCode || undefined,
        require_sign_in: requireSignIn,
        expires_at: isoDate(expiresAt),
      }),
    })
    const data = await response.json()
    if (!response.ok) {
      setError(data.error ?? 'Unable to create a share link.')
    } else {
      setCreatedLink(new URL(data.path, window.location.origin).toString())
      setAccessCode('')
      setSuccess('Read-only link created. Copy it now; the secret URL is shown only once.')
      await loadSharing()
    }
    setBusy(false)
  }

  async function revokeLink(linkId: string) {
    setBusy(true)
    setError(null)
    const response = await fetch('/api/share-links', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ link_id: linkId }),
    })
    const data = await response.json()
    if (!response.ok) {
      setError(data.error ?? 'Unable to revoke this link.')
    } else {
      if (createdLink) setCreatedLink('')
      await loadSharing()
    }
    setBusy(false)
  }

  async function setInheritance(inheritPermissions: boolean) {
    setBusy(true)
    setError(null)
    const response = await fetch('/api/share-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity_table: entityTable,
        entity_id: entityId,
        inherit_permissions: inheritPermissions,
      }),
    })
    const data = await response.json()
    if (!response.ok) {
      setError(data.error ?? 'Unable to update inherited access.')
    } else {
      setInheritsAccess(inheritPermissions)
      setSuccess(inheritPermissions
        ? 'Access from parent folders is enabled.'
        : 'Restricted access is enabled. Parent-folder access no longer applies.')
    }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white shadow-xl">
        <div className="sticky top-0 flex items-center justify-between border-b bg-white p-5">
          <h2 className="text-lg font-semibold text-gray-900">Share</h2>
          <button onClick={onClose} className="text-xl leading-none text-gray-400 hover:text-gray-700" aria-label="Close sharing dialog">
            ×
          </button>
        </div>

        <div className="space-y-6 p-5">
          {error && <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {success && <p role="status" className="rounded border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">{success}</p>}

          <form onSubmit={handleShare} className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-800">Invite people or groups</h3>
            <div className="flex gap-2">
              <select value={principalType} onChange={event => setPrincipalType(event.target.value as 'user' | 'group')} className="rounded border px-3 py-2 text-sm">
                <option value="user">Person</option>
                <option value="group">Group</option>
              </select>
              <input
                value={principal}
                onChange={event => setPrincipal(event.target.value)}
                placeholder={principalType === 'user' ? 'Username' : 'Group slug'}
                required
                className="min-w-0 flex-1 rounded border px-3 py-2 text-sm"
              />
            </div>

            <label className="block text-xs font-medium text-gray-600">
              Access level
              <select value={role} onChange={event => setRole(event.target.value as typeof role)} className="mt-1 block w-full rounded border px-3 py-2 text-sm">
                <option value="viewer">View — read only</option>
                <option value="editor">Edit — read and change content</option>
                <option value="admin">Manage access — invite and revoke others</option>
              </select>
            </label>

            <label className="block text-xs font-medium text-gray-600">
              Optional expiration (applies to the next share or link)
              <input type="datetime-local" value={expiresAt} onChange={event => setExpiresAt(event.target.value)} className="mt-1 block w-full rounded border px-3 py-2 text-sm" />
            </label>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-gray-700">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={canInteract} onChange={event => setCanInteract(event.target.checked)} />
                Can interact (e.g. react)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={canModerate} onChange={event => setCanModerate(event.target.checked)} />
                Can moderate
              </label>
            </div>

            <button type="submit" disabled={busy || !principal.trim()} className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
              {busy ? 'Saving…' : 'Share'}
            </button>
          </form>

          <form onSubmit={createLink} className="space-y-3 border-t pt-5">
            <div>
              <h3 className="text-sm font-semibold text-gray-800">Public read-only link</h3>
              <p className="mt-1 text-xs text-gray-500">Anyone with the link can view this item. The link can optionally require sign-in and an access code.</p>
            </div>
            <label className="block text-xs font-medium text-gray-600">
              Optional access code (8–128 characters)
              <input minLength={8} maxLength={128} value={accessCode} onChange={event => setAccessCode(event.target.value)} className="mt-1 block w-full rounded border px-3 py-2 text-sm" />
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={requireSignIn} onChange={event => setRequireSignIn(event.target.checked)} />
              Require sign-in to open this link
            </label>
            <button type="submit" disabled={busy} className="rounded border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              Create read-only link
            </button>
            {createdLink && (
              <div className="flex gap-2">
                <input readOnly value={createdLink} onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 rounded border bg-gray-50 px-3 py-2 text-xs" aria-label="New share link" />
                <button type="button" onClick={() => navigator.clipboard.writeText(createdLink)} className="rounded border px-3 py-2 text-xs">
                  Copy
                </button>
              </div>
            )}
          </form>

          <section className="space-y-3 border-t pt-5">
            <h3 className="text-sm font-semibold text-gray-800">People and groups with access</h3>
            {loading ? <p className="text-sm text-gray-400">Loading…</p> : shares.length === 0 ? <p className="text-sm text-gray-500">No direct shares.</p> : (
              <ul className="divide-y">
                {shares.map(share => (
                  <li key={`${share.principal_type}:${share.principal_id}`} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-gray-800">{share.label}</p>
                      <p className="text-xs text-gray-500">
                        {share.role}
                        {share.can_interact ? ' · interact' : ''}
                        {share.can_moderate ? ' · moderate' : ''}
                        {share.expires_at ? ` · expires ${new Date(share.expires_at).toLocaleString()}` : ''}
                      </p>
                    </div>
                    <button disabled={busy} onClick={() => void revokeShare(share)} className="shrink-0 text-xs text-red-600 hover:underline disabled:opacity-50">
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3 border-t pt-5">
            <h3 className="text-sm font-semibold text-gray-800">Active public links</h3>
            {links.length === 0 ? <p className="text-sm text-gray-500">No active links.</p> : (
              <ul className="divide-y">
                {links.map(link => (
                  <li key={link.id} className="flex items-center justify-between gap-3 py-2">
                    <p className="text-xs text-gray-600">
                      {link.require_sign_in ? 'Sign-in required' : 'No sign-in required'}
                      {link.has_access_code ? ' · code protected' : ''}
                      {link.expires_at ? ` · expires ${new Date(link.expires_at).toLocaleString()}` : ' · no expiration'}
                    </p>
                    <button disabled={busy} onClick={() => void revokeLink(link.id)} className="shrink-0 text-xs text-red-600 hover:underline disabled:opacity-50">
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {inheritsAccess !== null && (
            <section className="border-t pt-5">
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={!inheritsAccess}
                  disabled={busy}
                  onChange={event => void setInheritance(!event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-medium">Restricted access</span>
                  <span className="mt-0.5 block text-xs text-gray-500">
                    Stop inheriting permissions from parent folders. Direct shares remain active.
                  </span>
                </span>
              </label>
            </section>
          )}

          <p className="text-xs text-gray-400">“Restricted access” disables inherited folder access; public or unlisted visibility is controlled separately. Adding a person or group does not remove existing access. Ownership transfer is a separate action.</p>
        </div>
      </div>
    </div>
  )
}
