import { createClient } from '@/lib/supabase/server'
import LikeButton from './LikeButton'
import FollowButton from './FollowButton'

export default async function EngagementBar({
  entityId,
  entityKind,
}: {
  entityId:   string
  entityKind: string
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // get engagement counts
  const { data: engagement } = await supabase
    .from('entity_engagement')
    .select('total_likes, follower_count, ranking_score')
    .eq('entity_id', entityId)
    .single()

  // get current user's like and follow state
  let userReaction: string | null = null
  let userFollowing = false

  if (user) {
    const [likeResult, followResult] = await Promise.all([
      supabase
        .from('likes')
        .select('reaction')
        .eq('entity_id', entityId)
        .eq('profile_id', user.id)
        .single(),
      supabase
        .from('follows')
        .select('id')
        .eq('entity_id', entityId)
        .eq('profile_id', user.id)
        .single(),
    ])

    userReaction  = likeResult.data?.reaction ?? null
    userFollowing = !!followResult.data
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {user && (
        <>
          <LikeButton
            entityId={entityId}
            entityKind={entityKind}
            initialCount={engagement?.total_likes ?? 0}
            initialReaction={userReaction}
          />
          <FollowButton
            entityId={entityId}
            entityKind={entityKind}
            initialFollowing={userFollowing}
            initialCount={engagement?.follower_count ?? 0}
          />
        </>
      )}

      {/* vote score badge */}
      {(engagement?.ranking_score ?? 0) > 0 && (
        <span className="text-xs text-gray-400 border border-gray-200
                         rounded px-2 py-1">
          ↑ {engagement?.ranking_score.toFixed(2)}
        </span>
      )}
    </div>
  )
}