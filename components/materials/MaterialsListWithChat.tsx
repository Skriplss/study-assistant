'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useAuth } from '@/lib/auth/session'
import { fetchWithAuth } from '@/lib/api/fetch-with-auth'
import type { SearchResult, StudyMaterial } from '@/lib/types'
import MaterialCard from './MaterialCard'
import MaterialUploader from './MaterialUploader'
import { Modal } from '@/components/ui/Modal'
import { Skeleton } from '@/components/ui/Skeleton'
import { cn } from '@/lib/utils/cn'

type FilterStatus = 'all' | 'completed' | 'pending' | 'failed'
type FilterFileType =
  | 'all'
  | 'pdf'
  | 'txt'
  | 'pptx'
  | 'image'
  | 'youtube'
  | 'url'
type GroupBy = 'none' | 'category' | 'fileType' | 'date'

// Which parsingStatus values each filter accepts ('all' has no entry — it skips the check).
const STATUS_MATCH: Record<Exclude<FilterStatus, 'all'>, string[]> = {
  completed: ['completed'],
  pending: ['pending', 'processing'],
  failed: ['failed'],
}

/**
 * SearchService drops query terms of 2 characters or fewer (the trigram index
 * needs 3), so a short query would come back empty rather than unfiltered.
 * Those stay on the local title match; anything longer goes to the server,
 * which also reaches parsed content and tags.
 */
const hasServerSearchableTerm = (query: string) =>
  query
    .trim()
    .split(/\s+/)
    .some((term) => term.length > 2)

export default function MaterialsListWithChat() {
  const { session } = useAuth()
  const [materials, setMaterials] = useState<StudyMaterial[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)

  // Filter states
  const [searchQuery, setSearchQuery] = useState('')
  const [groupBy, setGroupBy] = useState<GroupBy>('none')
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all')
  const [fileTypeFilter, setFileTypeFilter] = useState<FilterFileType>('all')

  // Material IDs from the server, most relevant first. null = not searching.
  const [searchRanking, setSearchRanking] = useState<string[] | null>(null)
  const [searching, setSearching] = useState(false)

  const loadMaterials = useCallback(async () => {
    if (!session) return

    setLoading(true)
    setError('')

    try {
      const response = await fetchWithAuth(session, '/api/materials')
      const data = await response.json()

      if (!response.ok) {
        setError(data.error || 'Failed to load materials')
        return
      }

      setMaterials(data.materials ?? [])
    } catch {
      setError('Failed to load materials')
    } finally {
      setLoading(false)
    }
  }, [session])

  useEffect(() => {
    loadMaterials()
  }, [loadMaterials])

  // Debounced server search. Runs against parsed content and tags, not just the
  // titles already in memory.
  useEffect(() => {
    if (!session) return

    const query = searchQuery.trim()
    if (!hasServerSearchableTerm(query)) {
      setSearchRanking(null)
      setSearching(false)
      return
    }

    let cancelled = false
    setSearching(true)

    const timer = setTimeout(async () => {
      try {
        const response = await fetchWithAuth(
          session,
          `/api/materials/search?q=${encodeURIComponent(query)}`
        )
        if (cancelled) return

        if (!response.ok) {
          setSearchRanking(null)
          return
        }

        const results: SearchResult[] = await response.json()
        if (!cancelled) setSearchRanking(results.map((r) => r.material.id))
      } catch {
        if (!cancelled) setSearchRanking(null)
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [searchQuery, session])

  const handleDelete = useCallback(
    async (id: string) => {
      if (!session) return
      if (!confirm('Delete this material? This cannot be undone.')) return

      try {
        const response = await fetchWithAuth(session, `/api/materials/${id}`, {
          method: 'DELETE',
        })
        if (!response.ok) {
          const data = await response.json()
          setError(data.error || 'Failed to delete material')
          return
        }
        setMaterials((prev) => prev.filter((m) => m.id !== id))
      } catch {
        setError('Failed to delete material')
      }
    },
    [session]
  )

  const handleGenerateQuiz = useCallback((materialId: string) => {
    window.location.href = `/quizzes/generate?materialId=${materialId}`
  }, [])

  const handleEditMaterial = useCallback((updated: StudyMaterial) => {
    setMaterials((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
  }, [])

  const handleUploadComplete = useCallback(() => {
    setUploadOpen(false)
    loadMaterials()
  }, [loadMaterials])

  // Apply filters — recomputed only when materials or a filter changes,
  // not on every keystroke-driven re-render.
  const filteredMaterials = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    let matched = materials

    if (searchRanking) {
      // Keep the server's relevance order; it ranks title, content and tag hits.
      const rank = new Map(searchRanking.map((id, index) => [id, index]))
      matched = matched
        .filter((m) => rank.has(m.id))
        .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
    } else if (query) {
      matched = matched.filter((m) => m.title.toLowerCase().includes(query))
    }

    return matched.filter((m) => {
      if (
        statusFilter !== 'all' &&
        !STATUS_MATCH[statusFilter].includes(m.parsingStatus)
      ) {
        return false
      }

      if (fileTypeFilter !== 'all') {
        if (fileTypeFilter === 'image') {
          if (!['png', 'jpg', 'jpeg'].includes(m.fileType)) return false
        } else if (m.fileType !== fileTypeFilter) {
          return false
        }
      }

      return true
    })
  }, [materials, searchQuery, searchRanking, statusFilter, fileTypeFilter])

  // Group materials
  const groupedMaterials = useMemo(() => {
    if (groupBy === 'none') {
      // No key at all when empty — a permanent 'Ungrouped' key made the
      // "No materials found" empty state unreachable in the default view.
      return filteredMaterials.length ? { Ungrouped: filteredMaterials } : {}
    }

    const groups: Record<string, StudyMaterial[]> = {}

    filteredMaterials.forEach((m) => {
      let key = 'Other'

      if (groupBy === 'category') {
        key = m.category || 'Uncategorized'
      } else if (groupBy === 'fileType') {
        key = m.fileType.toUpperCase()
      } else if (groupBy === 'date') {
        const date = new Date(m.createdAt)
        key = date.toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'long',
        })
      }

      if (!groups[key]) groups[key] = []
      groups[key].push(m)
    })

    return groups
  }, [filteredMaterials, groupBy])

  // Get active filters for display
  const getActiveFilters = (): string[] => {
    const filters: string[] = []
    if (statusFilter !== 'all') filters.push(`Status: ${statusFilter}`)
    if (fileTypeFilter !== 'all') filters.push(`Type: ${fileTypeFilter}`)
    if (searchQuery) filters.push(`Search: "${searchQuery}"`)
    return filters
  }

  const clearFilter = (filter: string) => {
    if (filter.startsWith('Status:')) setStatusFilter('all')
    if (filter.startsWith('Type:')) setFileTypeFilter('all')
    if (filter.startsWith('Search:')) setSearchQuery('')
  }

  const activeFilters = getActiveFilters()

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col bg-background md:h-[calc(100vh-144px)] md:flex-row md:overflow-hidden">
      {/* Mobile filter toggle */}
      <button
        type="button"
        onClick={() => setFiltersOpen((o) => !o)}
        aria-expanded={filtersOpen}
        className="flex items-center justify-between border-b border-border bg-card px-4 py-3 text-sm font-medium md:hidden"
      >
        <span>
          Filter &amp; Group
          {activeFilters.length > 0 && ` (${activeFilters.length})`}
        </span>
        <span className="text-muted-foreground">{filtersOpen ? '▲' : '▼'}</span>
      </button>

      {/* Left Panel - Filters */}
      <div
        className={cn(
          'overflow-y-auto border-b border-border bg-card p-4 md:w-[220px] md:flex-shrink-0 md:border-b-0 md:border-r',
          filtersOpen ? 'block' : 'hidden md:block'
        )}
      >
        <h2 className="mb-4 hidden text-lg font-bold md:block">
          Filter & Group
        </h2>

        {/* Search */}
        <div className="mb-4">
          <label className="mb-2 block text-sm font-medium">
            Search
            {searching && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                searching…
              </span>
            )}
          </label>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search titles & contents..."
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          />
        </div>

        {/* Group By */}
        <div className="mb-4">
          <label className="mb-2 block text-sm font-medium">Group by</label>
          <select
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as GroupBy)}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="none">None</option>
            <option value="category">Category</option>
            <option value="fileType">File Type</option>
            <option value="date">Date</option>
          </select>
        </div>

        {/* Status Filter */}
        <div className="mb-4">
          <label className="mb-2 block text-sm font-medium">Status</label>
          <div className="space-y-1">
            {(['all', 'completed', 'pending', 'failed'] as FilterStatus[]).map(
              (status) => (
                <button
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  className={`w-full rounded-md px-3 py-1.5 text-left text-xs transition-colors ${
                    statusFilter === status
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary hover:bg-secondary/80'
                  }`}
                >
                  {status.charAt(0).toUpperCase() + status.slice(1)}
                </button>
              )
            )}
          </div>
        </div>

        {/* File Type Filter */}
        <div className="mb-4">
          <label className="mb-2 block text-sm font-medium">File Type</label>
          <div className="space-y-1">
            {(
              [
                'all',
                'pdf',
                'txt',
                'pptx',
                'image',
                'youtube',
                'url',
              ] as FilterFileType[]
            ).map((type) => (
              <button
                key={type}
                onClick={() => setFileTypeFilter(type)}
                className={`w-full rounded-md px-3 py-1.5 text-left text-xs transition-colors ${
                  fileTypeFilter === type
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary hover:bg-secondary/80'
                }`}
              >
                {type.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Active Filters */}
        {activeFilters.length > 0 && (
          <div className="mt-4 border-t border-border pt-4">
            <label className="mb-2 block text-sm font-medium">
              Active Filters
            </label>
            <div className="space-y-1">
              {activeFilters.map((filter) => (
                <div
                  key={filter}
                  className="flex items-center justify-between rounded bg-primary/10 px-2 py-1 text-xs"
                >
                  <span className="truncate">{filter}</span>
                  <button
                    onClick={() => clearFilter(filter)}
                    className="ml-1 text-primary hover:text-primary/80"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Center Panel - Materials List */}
      <div className="flex-1 p-4 sm:p-6 md:overflow-y-auto">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold">Study materials</h1>
            <button
              onClick={() => setUploadOpen(true)}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              + Upload
            </button>
          </div>

          {error && (
            <p className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }, (_, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-border bg-card p-4"
                >
                  <Skeleton className="mb-3 h-5 w-1/3" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              ))}
            </div>
          ) : Object.keys(groupedMaterials).length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-16 text-center">
              <p className="mb-4 text-muted-foreground">No materials found.</p>
              <button
                onClick={() => setUploadOpen(true)}
                className="font-medium text-primary hover:underline"
              >
                Upload your first file
              </button>
            </div>
          ) : (
            <div className="space-y-8">
              {Object.entries(groupedMaterials).map(
                ([groupName, groupMaterials]) => (
                  <div key={groupName}>
                    {groupBy !== 'none' && (
                      <h2 className="mb-3 text-lg font-semibold text-foreground">
                        {groupName} ({groupMaterials.length})
                      </h2>
                    )}
                    <div className="space-y-3">
                      {groupMaterials.map((material) => (
                        <div key={material.id} className="relative">
                          <MaterialCard
                            material={material}
                            onDelete={handleDelete}
                            onEdit={handleEditMaterial}
                            onGenerateQuiz={handleGenerateQuiz}
                            linkTitle
                          />
                          {material.parsingStatus === 'completed' && (
                            <Link
                              href={`/chat?material=${material.id}`}
                              className="absolute right-2 top-2 rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                            >
                              Chat
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </div>

      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload material"
      >
        <MaterialUploader onUploadComplete={handleUploadComplete} />
      </Modal>
    </div>
  )
}
