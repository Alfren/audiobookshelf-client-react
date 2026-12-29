import type { PlayerQueueItem } from '@/contexts/MediaContext'
import { isPlayableBook } from '@/lib/book'
import { isPlayableEpisode } from '@/lib/episode'
import { MAX_PLAYER_QUEUE_ITEMS, buildBookQueueItem, buildEpisodeQueueItem } from '@/lib/playerQueue'
import type { UserMediaProgress } from '@/lib/mediaProgress'
import type { LibraryItem, PlaylistItem, PodcastEpisode } from '@/types/api'
import { isBookMedia, isBookMetadata, isPodcastMedia, isPersonalizedSeriesRef } from '@/types/api'

type CompilationPlaybackEntry = {
  libraryItemId: string
  libraryItem: LibraryItem
  episode?: PodcastEpisode
  episodeId?: string | null
}

function isPlayableEntry(entry: CompilationPlaybackEntry): boolean {
  if (entry.episode) {
    return isPlayableEpisode(entry.libraryItem, entry.episode)
  }
  return isPlayableBook(entry.libraryItem)
}

function toPlaylistEntry(item: PlaylistItem): CompilationPlaybackEntry {
  return {
    libraryItemId: item.libraryItemId,
    libraryItem: item.libraryItem,
    episode: item.episode,
    episodeId: item.episodeId ?? item.episode?.id ?? null
  }
}

function toCollectionEntry(book: LibraryItem): CompilationPlaybackEntry {
  return {
    libraryItemId: book.id,
    libraryItem: book,
    episodeId: null
  }
}

function buildQueueItemFromEntry(entry: CompilationPlaybackEntry): PlayerQueueItem | null {
  const libraryItem = entry.libraryItem
  const media = libraryItem.media

  if (entry.episode) {
    return buildEpisodeQueueItem({
      libraryItem,
      episode: entry.episode,
      podcastTitle: media.metadata?.title ?? '',
      coverPath: isPodcastMedia(media) ? (media.coverPath ?? null) : null
    })
  }

  return buildBookQueueItem(libraryItem)
}

function buildCompilationQueueItems(entries: CompilationPlaybackEntry[], userMediaProgress: UserMediaProgress): PlayerQueueItem[] {
  const playableEntries = entries.filter(isPlayableEntry)
  if (playableEntries.length === 0) return []

  const entriesWithProgress = playableEntries.map((entry) => {
    return {
      ...entry,
      progress: userMediaProgress.getForLibraryItem(entry.libraryItemId, entry.episodeId ?? undefined)
    }
  })

  const hasUnfinishedItems = entriesWithProgress.some((entry) => !entry.progress || !entry.progress.isFinished)

  // Finished items are skipped while any item is unfinished, so queue[0] is the first
  // unfinished item. When everything is finished the full list is queued for replay.
  const queueItems: PlayerQueueItem[] = []
  for (const entry of entriesWithProgress) {
    if (!hasUnfinishedItems || !entry.progress || !entry.progress.isFinished) {
      const queueItem = buildQueueItemFromEntry(entry)
      if (queueItem) queueItems.push(queueItem)
    }
  }

  return queueItems
}

export function getPlayablePlaylistItems(items: PlaylistItem[]): PlaylistItem[] {
  return items.filter((item) => isPlayableEntry(toPlaylistEntry(item)))
}

export function getPlayableCollectionBooks(books: LibraryItem[]): LibraryItem[] {
  return books.filter((book) => isPlayableEntry(toCollectionEntry(book)))
}

export function buildPlaylistQueueItems(items: PlaylistItem[], userMediaProgress: UserMediaProgress): PlayerQueueItem[] {
  return buildCompilationQueueItems(items.map(toPlaylistEntry), userMediaProgress)
}

export function buildCollectionQueueItems(books: LibraryItem[], userMediaProgress: UserMediaProgress): PlayerQueueItem[] {
  return buildCompilationQueueItems(books.map(toCollectionEntry), userMediaProgress)
}

/** Parse a series sequence value such as "1.5" or "2a" into a comparable number; null when missing or unparseable. */
function parseSeriesSequence(sequence?: string | null): number | null {
  if (sequence == null) return null
  const value = Number.parseFloat(sequence.trim())
  return Number.isFinite(value) ? value : null
}

/**
 * The sequence a book holds for the given series, handling both `media.metadata.series` shapes:
 * a single PersonalizedSeriesRef (series-filtered list rows) or an expanded Series array.
 */
function getBookSeriesSequenceValue(libraryItem: LibraryItem, seriesId: string): number | null {
  const media = libraryItem.media
  if (!isBookMedia(media) || !isBookMetadata(media.metadata)) return null

  const series = media.metadata.series
  if (isPersonalizedSeriesRef(series)) {
    if (series.id !== seriesId) return null
    return parseSeriesSequence(series.sequence)
  }

  const entry = series.find((bookSeries) => bookSeries.id === seriesId)
  if (!entry) return null
  return parseSeriesSequence(entry.bookSeries?.sequence ?? entry.sequence)
}

/**
 * Order a series' books by numeric sequence ("1.5" sorts between "1" and "2"; "2a" counts as 2
 * and ties break on title). Books without a usable sequence fall back to title, then date added.
 */
function orderBooksBySeriesSequence(books: LibraryItem[], seriesId: string): LibraryItem[] {
  const entries = books.map((book) => {
    const media = book.media
    const metadata = isBookMedia(media) && isBookMetadata(media.metadata) ? media.metadata : null
    return {
      book,
      sequence: getBookSeriesSequenceValue(book, seriesId),
      title: metadata?.titleIgnorePrefix ?? metadata?.title ?? '',
      addedAt: book.addedAt
    }
  })

  entries.sort((a, b) => {
    if (a.sequence != null && b.sequence != null && a.sequence !== b.sequence) return a.sequence - b.sequence
    if (a.sequence != null && b.sequence == null) return -1
    if (a.sequence == null && b.sequence != null) return 1

    const titleCompare = a.title.localeCompare(b.title)
    if (titleCompare !== 0) return titleCompare
    return a.addedAt - b.addedAt
  })

  return entries.map((entry) => entry.book)
}

/**
 * Queue a series' books in sequence order. Mirrors collection/playlist playback: finished books
 * are skipped while any book is unfinished, and when every book is finished the full list is
 * queued for replay. The queue never exceeds MAX_PLAYER_QUEUE_ITEMS.
 */
export function buildSeriesQueueItems(books: LibraryItem[], userMediaProgress: UserMediaProgress, seriesId: string): PlayerQueueItem[] {
  const orderedBooks = orderBooksBySeriesSequence(books, seriesId)
  const queueItems = buildCompilationQueueItems(orderedBooks.map(toCollectionEntry), userMediaProgress)
  return queueItems.slice(0, MAX_PLAYER_QUEUE_ITEMS)
}
