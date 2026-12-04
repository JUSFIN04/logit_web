'use client'

import { useState } from 'react'
import Link from 'next/link'

type Calendar = {
  id: string
  name: string
  color: string | null
  visibility: string
}

type CalendarEvent = {
  id: string
  calendar_id: string
  title: string
  starts_at: string
  ends_at: string | null
  is_all_day: boolean
  status: string
  description: string | null
  location: string | null
}

type Props = {
  calendars: Calendar[]
  events: CalendarEvent[]
}

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate()
}

function getFirstDayOfMonth(year: number, month: number) {
  return new Date(year, month, 1).getDay()
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function CalendarOverview({ calendars, events }: Props) {
  const today = new Date()
  const [year, setYear] = useState(today.getFullYear())
  const [month, setMonth] = useState(today.getMonth())
  const [selectedCalendarId, setSelectedCalendarId] = useState('all')
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  const daysInMonth = getDaysInMonth(year, month)
  const firstDayOfMonth = getFirstDayOfMonth(year, month)
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

  const calendarMap = new Map(calendars.map(calendar => [calendar.id, calendar]))
  const visibleEvents = selectedCalendarId === 'all'
    ? events
    : events.filter(event => event.calendar_id === selectedCalendarId)

  function prevMonth() {
    if (month === 0) {
      setYear(y => y - 1)
      setMonth(11)
    } else {
      setMonth(m => m - 1)
    }
  }

  function nextMonth() {
    if (month === 11) {
      setYear(y => y + 1)
      setMonth(0)
    } else {
      setMonth(m => m + 1)
    }
  }

  function eventsOnDay(day: number) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    return visibleEvents.filter(event => event.starts_at.startsWith(dateStr))
  }

  function selectDay(day: number) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    setSelectedDate(dateStr)
  }

  const selectedDayEvents = selectedDate
    ? visibleEvents.filter(event => event.starts_at.startsWith(selectedDate))
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    : []

  const selectedCalendar = selectedCalendarId === 'all'
    ? null
    : calendarMap.get(selectedCalendarId) ?? null

  const cells: (number | null)[] = [
    ...Array(firstDayOfMonth).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ]

  while (cells.length % 7 !== 0) cells.push(null)

  return (
    <div className="space-y-4">
      <div className="bg-white border rounded-2xl p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">
            Calendar overview
          </h2>
          <p className="text-sm text-gray-500">
            Default view shows all calendar events together.
          </p>
        </div>

        <div className="flex flex-col gap-2 md:items-end">
          <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">
            Calendar filter
          </label>
          <select
            value={selectedCalendarId}
            onChange={e => {
              setSelectedCalendarId(e.target.value)
              setSelectedDate(null)
            }}
            className="min-w-56 border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All calendars</option>
            {calendars.map(calendar => (
              <option key={calendar.id} value={calendar.id}>
                {calendar.name}
              </option>
            ))}
          </select>

          {selectedCalendar && (
            <Link
              href={`/calendar/${selectedCalendar.id}`}
              className="text-xs text-blue-600 hover:text-blue-700 font-medium transition-colors"
            >
              Open {selectedCalendar.name}
            </Link>
          )}
        </div>
      </div>

      <div className="flex gap-6 flex-col xl:flex-row">
        <div className="flex-1">
          <div className="flex items-center justify-between mb-4">
            <button
              onClick={prevMonth}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors text-gray-600"
            >
              ←
            </button>
            <h3 className="text-lg font-semibold text-gray-900">
              {MONTHS[month]} {year}
            </h3>
            <button
              onClick={nextMonth}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors text-gray-600"
            >
              →
            </button>
          </div>

          <div className="grid grid-cols-7 mb-2">
            {DAYS.map(day => (
              <div key={day} className="text-xs font-medium text-gray-400 text-center py-2">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-px bg-gray-200 rounded-lg overflow-hidden border border-gray-200">
            {cells.map((day, index) => {
              if (!day) {
                return <div key={`empty-${index}`} className="bg-gray-50 min-h-25" />
              }

              const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
              const isToday = dateStr === todayStr
              const isSelected = dateStr === selectedDate
              const dayEvents = eventsOnDay(day)

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={
                    `bg-white min-h-25 p-1.5 text-left hover:bg-blue-50 transition-colors ${isSelected ? 'ring-2 ring-inset ring-blue-500' : ''}`
                  }
                >
                  <div className={
                    `w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium mb-1 mx-auto ${isToday ? 'bg-blue-600 text-white' : 'text-gray-700'}`
                  }>
                    {day}
                  </div>

                  <div className="space-y-0.5">
                    {dayEvents.slice(0, 3).map(event => {
                      const calendar = calendarMap.get(event.calendar_id)
                      const color = calendar?.color ?? '#3b82f6'
                      const label = selectedCalendarId === 'all'
                        ? `${event.title} · ${calendar?.name ?? 'Calendar'}`
                        : event.title

                      return (
                        <div
                          key={event.id}
                          className="text-xs px-1.5 py-0.5 rounded truncate text-white font-medium"
                          style={{ backgroundColor: color }}
                        >
                          {label}
                        </div>
                      )
                    })}
                    {dayEvents.length > 3 && (
                      <div className="text-xs text-gray-400 pl-1">
                        +{dayEvents.length - 3} more
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="w-full xl:w-80 shrink-0">
          <div className="bg-white border rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-900">
                {selectedDate ?? 'Select a day'}
              </h3>
              {selectedDate && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(null)}
                  className="text-xs text-gray-400 hover:text-gray-600 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>

            {!selectedDate ? (
              <p className="text-sm text-gray-400">
                Click a day to see the events scheduled there.
              </p>
            ) : selectedDayEvents.length === 0 ? (
              <p className="text-sm text-gray-400">
                No events on this day.
              </p>
            ) : (
              <div className="space-y-2">
                {selectedDayEvents.map(event => {
                  const calendar = calendarMap.get(event.calendar_id)
                  return (
                    <div key={event.id} className="border rounded-lg p-3">
                      <div className="flex items-start gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full mt-1 shrink-0"
                          style={{ backgroundColor: calendar?.color ?? '#3b82f6' }}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-gray-900 truncate">
                            {event.title}
                          </p>
                          <p className="text-xs text-gray-500">
                            {calendar?.name ?? 'Calendar'}
                          </p>
                          <p className="text-xs text-gray-400 mt-1">
                            {new Date(event.starts_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {event.ends_at && ` - ${new Date(event.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                          </p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}