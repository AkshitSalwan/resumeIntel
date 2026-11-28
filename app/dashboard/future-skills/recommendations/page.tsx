import { redirect } from 'next/navigation'
import { FutureSkillRecommendations } from '@/components/future-skill-recommendations'
import { getAuthenticatedUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function FutureSkillRecommendationsPage() {
  const auth = await getAuthenticatedUser()
  if (!auth.user) redirect('/auth/signin?next=/dashboard/future-skills/recommendations')
  return <FutureSkillRecommendations />
}
