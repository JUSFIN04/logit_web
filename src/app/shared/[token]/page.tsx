import type { Metadata } from 'next'
import ShareLinkViewer from '@/components/documents/ShareLinkViewer'

export const metadata: Metadata = {
  title: 'Shared with you | Logit',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function SharedPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  return <ShareLinkViewer key={token} token={token} />
}
