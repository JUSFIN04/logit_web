export function isMissingPublishingSchema(error: { code?: string }) {
  return error.code === 'PGRST202' || error.code === 'PGRST205' || error.code === '42P01'
}

export default function DatabaseUpgradeNotice() {
  return (
    <section role="alert" className="border border-amber-300 bg-amber-50 rounded-xl p-4 space-y-2">
      <h1 className="font-semibold">Publishing and guest forms are not enabled on this database yet</h1>
      <p className="text-sm">Apply the pending Supabase migrations through 022, including tags and sharing, then refresh. The existing document feed remains available in Feeds. New threads and guest forms cannot be used until the database is upgraded.</p>
    </section>
  )
}
