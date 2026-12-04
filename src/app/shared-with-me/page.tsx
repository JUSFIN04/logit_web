import { redirect } from 'next/navigation'

export default function SharedWithMePage() {
  redirect('/dashboard?tab=shared')
}
