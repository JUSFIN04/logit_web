'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import TagBadge from './TagBadge'

type Tag = {
  id:          string
  code:        string
  label:       string
  category:    string
  color:       string | null
  usage_count: number
}

type Category = {
  code:  string
  label: string
  icon:  string | null
  color: string | null
}

export default function TagCloud({
  tags,
  categories,
}: {
  tags:       Tag[]
  categories: Category[]
}) {
  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const router = useRouter()

  const filtered = tags.filter(t => {
    const matchCat  = !activeCategory || t.category === activeCategory
    const matchSearch = !search || t.label.toLowerCase().includes(search.toLowerCase())
    return matchCat && matchSearch
  })

  return (
    <div>
      {/* search */}
      <div className="mb-4">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Filter tags..."
          className="w-full border border-gray-200 rounded-lg
                     px-4 py-2 text-sm focus:outline-none
                     focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {/* category filter */}
      <div className="flex gap-2 flex-wrap mb-6">
        <button
          onClick={() => setActiveCategory(null)}
          className={`px-3 py-1.5 rounded-full text-xs font-medium
                      border transition-colors
                      ${!activeCategory
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}
        >
          All
        </button>
        {categories.map(cat => (
          <button
            key={cat.code}
            onClick={() => setActiveCategory(
              activeCategory === cat.code ? null : cat.code
            )}
            className={`px-3 py-1.5 rounded-full text-xs font-medium
                        border transition-colors
                        ${activeCategory === cat.code
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}
          >
            {cat.icon} {cat.label}
          </button>
        ))}
      </div>

      {/* tag cloud */}
      <div className="flex flex-wrap gap-2">
        {filtered
          .sort((a, b) => b.usage_count - a.usage_count)
          .map(tag => (
            <button
              key={tag.id}
              onClick={() => router.push(`/tags/${tag.code}`)}
              className="group relative"
            >
              <TagBadge
                tag={tag}
                size={
                  tag.usage_count > 50 ? 'md'
                  : tag.usage_count > 10 ? 'sm'
                  : 'xs'
                }
              />
              {tag.usage_count > 0 && (
                <span className="absolute -top-1 -right-1 text-xs
                                 bg-gray-900 text-white rounded-full
                                 w-4 h-4 flex items-center justify-center
                                 opacity-0 group-hover:opacity-100
                                 transition-opacity text-[10px]">
                  {tag.usage_count}
                </span>
              )}
            </button>
          ))
        }
        {filtered.length === 0 && (
          <p className="text-sm text-gray-400">No tags found.</p>
        )}
      </div>
    </div>
  )
}