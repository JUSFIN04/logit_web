import { redirect } from 'next/navigation'

export default function TagStudioPage() {
  redirect('/dashboard?tab=tags')
}
