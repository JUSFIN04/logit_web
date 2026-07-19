'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

type Standing = {
  entity_id:               string
  entity_kind:             string
  active_flag_count:       number
  highest_flag_severity:   number
  active_recognition_count: number
  reputation_score:        number | null
  behavior_score:          number | null
  reputation_tier:         string | null
  behavior_tier:           string | null
  last_computed_at:        string
}

type Flag = {
  id:             string
  flag_definition_id: string
  support_count:  number
  created_at:     string
  entity_flag_definitions: {
    code:    string
    label:   string
    color:   string | null
    severity: number | null
  }
}

type Recognition = {
  id:        string
  tag_code:  string
  created_at: string
}

type Rule = {
  rule_id:    string
  rule_title: string
  dimension:  string
  base_score: number
  authority:  string
  is_platform: boolean
}

export default function EntityStandingPanel({
  entityId,
  entityKind,
}: {
  entityId:   string
  entityKind: string
}) {
  const [standing,     setStanding]     = useState<Standing | null>(null)
  const [flags,        setFlags]        = useState<Flag[]>([])
  const [recognition,  setRecognition]  = useState<Recognition[]>([])
  const [rules,        setRules]        = useState<Rule[]>([])
  const [loading,      setLoading]      = useState(true)
  const [expanded,     setExpanded]     = useState(false)
  const supabase = createClient()

  useEffect(() => {
    async function load() {
      setLoading(true)

      // get standing
      const { data: s } = await supabase
        .rpc('get_entity_standing', { p_entity_id: entityId })
      setStanding(s)

      // get active flags with definitions
      const { data: f } = await supabase
        .from('entity_flags')
        .select(`
          id, flag_definition_id, support_count, created_at,
          entity_flag_definitions (
            code, label, color, severity
          )
        `)
        .eq('entity_id', entityId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
      setFlags(
        (f ?? []).map((flag) => ({
          ...flag,
          entity_flag_definitions: Array.isArray(flag.entity_flag_definitions)
            ? flag.entity_flag_definitions[0]
            : flag.entity_flag_definitions,
        })) as Flag[]
      )

      // get recognition tags
      const { data: r } = await supabase
        .from('entity_recognition_tags')
        .select('id, tag_code, created_at')
        .eq('entity_id', entityId)
        .eq('status', 'active')
      setRecognition(r ?? [])

      // get applicable rules
      const { data: rl } = await supabase
        .rpc('get_entity_rules_index', {
          p_entity_id:   entityId,
          p_entity_kind: entityKind,
        })
      setRules(rl ?? [])

      setLoading(false)
    }

    load()
  }, [entityId, entityKind])

  if (loading) {
    return (
      <div className="bg-white border rounded-lg p-4">
        <div className="animate-pulse space-y-2">
          <div className="h-4 bg-gray-100 rounded w-24" />
          <div className="h-3 bg-gray-100 rounded w-full" />
        </div>
      </div>
    )
  }

  const hasConcerns = (standing?.active_flag_count ?? 0) > 0
  const hasRecognition = (standing?.active_recognition_count ?? 0) > 0

  return (
    <div className="bg-white border rounded-lg overflow-hidden">

      {/* summary bar */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-3 flex items-center justify-between
                   hover:bg-gray-50 transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-gray-700">
            Standing
          </span>

          {/* tier badge */}
          {standing?.reputation_tier && (
            <span className="text-xs bg-blue-50 text-blue-700
                             border border-blue-200 px-2 py-0.5 rounded-full">
              {standing.reputation_tier}
            </span>
          )}

          {/* concern indicator */}
          {hasConcerns && (
            <span className="text-xs bg-amber-50 text-amber-700
                             border border-amber-200 px-2 py-0.5 rounded-full">
              {standing?.active_flag_count} flag{standing?.active_flag_count !== 1 ? 's' : ''}
            </span>
          )}

          {/* recognition indicator */}
          {hasRecognition && (
            <span className="text-xs bg-green-50 text-green-700
                             border border-green-200 px-2 py-0.5 rounded-full">
              ✓ {standing?.active_recognition_count} recognition
            </span>
          )}
        </div>

        <span className="text-gray-400 text-xs">
          {expanded ? '▲' : '▼'}
        </span>
      </button>

      {expanded && (
        <div className="border-t divide-y">

          {/* scores */}
          {(standing?.reputation_score != null ||
            standing?.behavior_score != null) && (
            <div className="px-4 py-3">
              <p className="text-xs font-medium text-gray-500 mb-2">
                Scores
              </p>
              <div className="grid grid-cols-2 gap-3">
                {standing?.reputation_score != null && (
                  <div>
                    <div className="flex items-center justify-between
                                    mb-1">
                      <span className="text-xs text-gray-500">
                        Reputation
                      </span>
                      <span className="text-xs font-medium text-gray-900">
                        {standing.reputation_score.toFixed(1)}
                      </span>
                    </div>
                    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 rounded-full"
                        style={{
                          width: `${Math.max(0,
                            (standing.reputation_score + 100) / 2
                          )}%`
                        }}
                      />
                    </div>
                  </div>
                )}
                {standing?.behavior_score != null && (
                  <div>
                    <div className="flex items-center justify-between
                                    mb-1">
                      <span className="text-xs text-gray-500">
                        Behavior
                      </span>
                      <span className="text-xs font-medium text-gray-900">
                        {standing.behavior_score.toFixed(1)}
                      </span>
                    </div>
                    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          standing.behavior_score >= 0
                            ? 'bg-green-500'
                            : 'bg-red-400'
                        }`}
                        style={{
                          width: `${Math.max(0,
                            (standing.behavior_score + 100) / 2
                          )}%`
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* active flags */}
          {flags.length > 0 && (
            <div className="px-4 py-3">
              <p className="text-xs font-medium text-gray-500 mb-2">
                Active Flags
              </p>
              <div className="space-y-1.5">
                {flags.map(flag => (
                  <div
                    key={flag.id}
                    className="flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <div
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor:
                            flag.entity_flag_definitions?.color ?? '#6b7280'
                        }}
                      />
                      <span className="text-xs text-gray-700">
                        {flag.entity_flag_definitions?.label}
                      </span>
                    </div>
                    {flag.support_count > 1 && (
                      <span className="text-xs text-gray-400">
                        {flag.support_count} agree
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* recognition */}
          {recognition.length > 0 && (
            <div className="px-4 py-3">
              <p className="text-xs font-medium text-gray-500 mb-2">
                Recognition
              </p>
              <div className="flex flex-wrap gap-1.5">
                {recognition.map(r => (
                  <span
                    key={r.id}
                    className="text-xs bg-green-50 text-green-700
                               border border-green-200 px-2 py-0.5
                               rounded-full"
                  >
                    {r.tag_code.replace(/-/g, ' ')}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* applicable rules */}
          {rules.length > 0 && (
            <div className="px-4 py-3">
              <p className="text-xs font-medium text-gray-500 mb-2">
                Applicable Rules
              </p>
              <div className="space-y-1.5">
                {rules.map(rule => (
                  <div
                    key={rule.rule_id}
                    className="flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {rule.is_platform && (
                        <span className="text-xs bg-gray-100
                                         text-gray-500 px-1.5 py-0.5
                                         rounded shrink-0">
                          platform
                        </span>
                      )}
                      <span className="text-xs text-gray-700 truncate">
                        {rule.rule_title}
                      </span>
                    </div>
                    <span className={`
                      text-xs shrink-0 ml-2 font-medium
                      ${rule.base_score > 0
                        ? 'text-green-600'
                        : 'text-red-500'}
                    `}>
                      {rule.base_score > 0 ? '+' : ''}{rule.base_score}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* empty state */}
          {flags.length === 0 &&
           recognition.length === 0 &&
           rules.length === 0 && (
            <div className="px-4 py-3">
              <p className="text-xs text-gray-400">
                No flags, recognition, or applicable rules.
              </p>
            </div>
          )}

          <div className="px-4 py-2 bg-gray-50">
            <p className="text-xs text-gray-400">
              Last computed{' '}
              {standing?.last_computed_at
                ? new Date(standing.last_computed_at)
                    .toLocaleString()
                : 'never'}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}