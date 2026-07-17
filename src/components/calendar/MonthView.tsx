'use client'

import { useState } from 'react'

type CalendarEvent = {
  id:          string
  title:       string
  starts_at:   string
  ends_at:     string | null
  is_all_day:  boolean
  status:      string
  description: string | null
  location:    string | null
}

type Props = {
  calendarId:    string
  calendarColor: string
  initialEvents: CalendarEvent[]
}

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate()
}

function getFirstDayOfMonth(year: number, month: number) {
  return new Date(year, month, 1).getDay()
}

const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
]
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']

export default function MonthView({
  calendarId,
  calendarColor,
  initialEvents,
}: Props) {
  const today      = new Date()
  const [year,  setYear]   = useState(today.getFullYear())
  const [month, setMonth]  = useState(today.getMonth())
  const [events, setEvents] = useState<CalendarEvent[]>(initialEvents)
  const [selected, setSelected] = useState<string | null>(null)
  const [showForm,  setShowForm]  = useState(false)
  const [newEvent,  setNewEvent]  = useState({
    title:      '',
    starts_at:  '',
    ends_at:    '',
    is_all_day: false,
    description:'',
    location:   '',
  })
  const [creating, setCreating] = useState(false)
  const [error,    setError]    = useState<string | null>(null)

  const daysInMonth  = getDaysInMonth(year, month)
  const firstDayOfMonth = getFirstDayOfMonth(year, month)

  function prevMonth() {
    if (month === 0) { setYear(y => y - 1); setMonth(11) }
    else setMonth(m => m - 1)
  }

  function nextMonth() {
    if (month === 11) { setYear(y => y + 1); setMonth(0) }
    else setMonth(m => m + 1)
  }

  function eventsOnDay(day: number) {
    const dateStr = `${year}-${String(month + 1).padStart(2,'0')}-${String(day).padStart(2,'0')}`
    return events.filter(e => e.starts_at.startsWith(dateStr))
  }

  function handleDayClick(day: number) {
    const dateStr = `${year}-${String(month + 1).padStart(2,'0')}-${String(day).padStart(2,'0')}`
    setSelected(dateStr)
    setNewEvent(p => ({
      ...p,
      starts_at: `${dateStr}T09:00`,
      ends_at:   `${dateStr}T10:00`,
    }))
    setShowForm(true)
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault()
    setCreating(true)
    setError(null)

    const res = await fetch(`/api/calendars/${calendarId}/events`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newEvent,
        starts_at: new Date(newEvent.starts_at).toISOString(),
        ends_at:   newEvent.ends_at
          ? new Date(newEvent.ends_at).toISOString()
          : undefined,
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to create event')
      setCreating(false)
      return
    }

    setEvents(prev => [...prev, data])
    setShowForm(false)
    setNewEvent({
      title: '', starts_at: '', ends_at: '',
      is_all_day: false, description: '', location: '',
    })
    setCreating(false)
  }

  // build grid: leading empty cells + day cells
  const cells: (number | null)[] = [
    ...Array(firstDayOfMonth).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]

  // pad to complete last row
  while (cells.length % 7 !== 0) cells.push(null)

  const todayStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`

  return (
    <div className="flex gap-6">

      {/* calendar grid */}
      <div className="flex-1">
        {/* header */}
        <div className="flex items-center justify-between mb-4">
          <button
            onClick={prevMonth}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors
                       text-gray-600"
          >
            ←
          </button>
          <h2 className="text-lg font-semibold text-gray-900">
            {MONTHS[month]} {year}
          </h2>
          <button
            onClick={nextMonth}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors
                       text-gray-600"
          >
            →
          </button>
        </div>

        {/* day headers */}
        <div className="grid grid-cols-7 mb-2">
          {DAYS.map(d => (
            <div key={d}
                 className="text-xs font-medium text-gray-400
                            text-center py-2">
              {d}
            </div>
          ))}
        </div>

        {/* day cells */}
        <div className="grid grid-cols-7 gap-px bg-gray-200 rounded-lg
                        overflow-hidden border border-gray-200">
          {cells.map((day, i) => {
            if (!day) {
              return (
                <div key={`empty-${i}`}
                     className="bg-gray-50 min-h-[80px]" />
              )
            }

            const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`
            const isToday    = dateStr === todayStr
            const isSelected = dateStr === selected
            const dayEvents  = eventsOnDay(day)

            return (
              <div
                key={dateStr}
                onClick={() => handleDayClick(day)}
                className={`
                  bg-white min-h-[80px] p-1.5 cursor-pointer
                  hover:bg-blue-50 transition-colors
                  ${isSelected ? 'ring-2 ring-inset ring-blue-500' : ''}
                `}
              >
                <div className={`
                  w-6 h-6 rounded-full flex items-center justify-center
                  text-xs font-medium mb-1 mx-auto
                  ${isToday
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-700'}
                `}>
                  {day}
                </div>

                <div className="space-y-0.5">
                  {dayEvents.slice(0, 3).map(ev => (
                    <div
                      key={ev.id}
                      className="text-xs px-1 py-0.5 rounded truncate
                                 text-white font-medium"
                      style={{ backgroundColor: calendarColor }}
                      onClick={e => e.stopPropagation()}
                    >
                      {ev.title}
                    </div>
                  ))}
                  {dayEvents.length > 3 && (
                    <div className="text-xs text-gray-400 pl-1">
                      +{dayEvents.length - 3} more
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* side panel: event form or day events */}
      <div className="w-72 shrink-0">
        {showForm && selected ? (
          <div className="bg-white border rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-900">
                New event
              </h3>
              <button
                onClick={() => { setShowForm(false); setSelected(null) }}
                className="text-gray-400 hover:text-gray-600 transition-colors"
              >
                ✕
              </button>
            </div>

            {error && (
              <p className="text-red-600 text-sm mb-3">{error}</p>
            )}

            <form onSubmit={handleCreateEvent} className="space-y-3">
              <div>
                <label className="block text-xs font-medium
                                  text-gray-600 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={newEvent.title}
                  onChange={e => setNewEvent(p => ({
                    ...p, title: e.target.value
                  }))}
                  placeholder="Event title"
                  required
                  autoFocus
                  className="w-full border border-gray-300 rounded
                             px-3 py-2 text-sm focus:outline-none
                             focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="all-day"
                  checked={newEvent.is_all_day}
                  onChange={e => setNewEvent(p => ({
                    ...p, is_all_day: e.target.checked
                  }))}
                  className="rounded"
                />
                <label htmlFor="all-day"
                       className="text-xs text-gray-600">
                  All day
                </label>
              </div>

              {!newEvent.is_all_day && (
                <>
                  <div>
                    <label className="block text-xs font-medium
                                      text-gray-600 mb-1">
                      Starts
                    </label>
                    <input
                      type="datetime-local"
                      value={newEvent.starts_at}
                      onChange={e => setNewEvent(p => ({
                        ...p, starts_at: e.target.value
                      }))}
                      required
                      className="w-full border border-gray-300 rounded
                                 px-3 py-2 text-sm focus:outline-none
                                 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium
                                      text-gray-600 mb-1">
                      Ends
                    </label>
                    <input
                      type="datetime-local"
                      value={newEvent.ends_at}
                      onChange={e => setNewEvent(p => ({
                        ...p, ends_at: e.target.value
                      }))}
                      className="w-full border border-gray-300 rounded
                                 px-3 py-2 text-sm focus:outline-none
                                 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium
                                  text-gray-600 mb-1">
                  Location
                </label>
                <input
                  type="text"
                  value={newEvent.location}
                  onChange={e => setNewEvent(p => ({
                    ...p, location: e.target.value
                  }))}
                  placeholder="Optional location"
                  className="w-full border border-gray-300 rounded
                             px-3 py-2 text-sm focus:outline-none
                             focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium
                                  text-gray-600 mb-1">
                  Description
                </label>
                <textarea
                  value={newEvent.description}
                  onChange={e => setNewEvent(p => ({
                    ...p, description: e.target.value
                  }))}
                  placeholder="Optional description"
                  rows={2}
                  className="w-full border border-gray-300 rounded
                             px-3 py-2 text-sm focus:outline-none
                             focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={creating || !newEvent.title.trim()}
                className="w-full bg-blue-600 text-white py-2 rounded
                           text-sm font-medium hover:bg-blue-700
                           disabled:opacity-50 transition-colors"
              >
                {creating ? 'Creating...' : 'Create event'}
              </button>
            </form>
          </div>
        ) : selected ? (
          <div className="bg-white border rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-900">
                {selected}
              </h3>
              <button
                onClick={() => setSelected(null)}
                className="text-gray-400 hover:text-gray-600"
              >
                ✕
              </button>
            </div>

            {eventsOnDay(parseInt(selected.split('-')[2])).length === 0 ? (
              <p className="text-sm text-gray-400">
                No events. Click a day to add one.
              </p>
            ) : (
              <div className="space-y-2">
                {eventsOnDay(parseInt(selected.split('-')[2])).map(ev => (
                  <div
                    key={ev.id}
                    className="border-l-4 pl-3 py-2"
                    style={{ borderColor: calendarColor }}
                  >
                    <p className="text-sm font-medium text-gray-900">
                      {ev.title}
                    </p>
                    {!ev.is_all_day && (
                      <p className="text-xs text-gray-400 mt-0.5">
                        {new Date(ev.starts_at).toLocaleTimeString([], {
                          hour: '2-digit', minute: '2-digit'
                        })}
                        {ev.ends_at && ` → ${
                          new Date(ev.ends_at).toLocaleTimeString([], {
                            hour: '2-digit', minute: '2-digit'
                          })
                        }`}
                      </p>
                    )}
                    {ev.location && (
                      <p className="text-xs text-gray-400">
                        📍 {ev.location}
                      </p>
                    )}
                    {ev.description && (
                      <p className="text-xs text-gray-500 mt-1">
                        {ev.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <button
              onClick={() => setShowForm(true)}
              className="mt-3 w-full border border-blue-300 text-blue-600
                         py-1.5 rounded text-sm font-medium
                         hover:bg-blue-50 transition-colors"
            >
              + Add event
            </button>
          </div>
        ) : (
          <div className="bg-white border rounded-lg p-4 text-center">
            <p className="text-sm text-gray-400">
              Click a day to view or add events
            </p>
          </div>
        )}

        {/* upcoming events */}
        <div className="mt-4 bg-white border rounded-lg p-4">
          <h3 className="text-xs font-semibold text-gray-500 uppercase
                         tracking-wide mb-3">
            Upcoming
          </h3>
          {events
            .filter(e => new Date(e.starts_at) >= new Date())
            .sort((a, b) =>
              new Date(a.starts_at).getTime() -
              new Date(b.starts_at).getTime()
            )
            .slice(0, 5)
            .map(ev => (
              <div key={ev.id}
                   className="flex gap-3 py-2 border-b last:border-0">
                <div
                  className="w-1 rounded-full shrink-0 self-stretch"
                  style={{ backgroundColor: calendarColor }}
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-gray-900 truncate">
                    {ev.title}
                  </p>
                  <p className="text-xs text-gray-400">
                    {new Date(ev.starts_at).toLocaleDateString([], {
                      month: 'short', day: 'numeric'
                    })}
                    {!ev.is_all_day && (
                      ` · ${new Date(ev.starts_at).toLocaleTimeString([], {
                        hour: '2-digit', minute: '2-digit'
                      })}`
                    )}
                  </p>
                </div>
              </div>
            ))
          }
          {events.filter(e => new Date(e.starts_at) >= new Date()).length === 0 && (
            <p className="text-xs text-gray-400">No upcoming events</p>
          )}
        </div>
      </div>
    </div>
  )
}