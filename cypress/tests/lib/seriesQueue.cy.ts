import { buildSeriesQueueItems } from '@/lib/compilationPlayback'
import { UserMediaProgress } from '@/lib/mediaProgress'
import { MAX_PLAYER_QUEUE_ITEMS } from '@/lib/playerQueue'
import type { BookMetadataSeriesField, LibraryItem, MediaProgress, Series } from '@/types/api'

const SERIES_ID = 'series-1'

const emptyUserMediaProgress = new UserMediaProgress()

function makeProgress(libraryItemId: string, isFinished: boolean): MediaProgress {
  return {
    id: `progress-${libraryItemId}`,
    libraryItemId,
    displayTitle: `Book ${libraryItemId}`,
    duration: 3600,
    progress: isFinished ? 1 : 0.5,
    currentTime: isFinished ? 3600 : 1800,
    isFinished,
    ebookProgress: 0,
    lastUpdate: 0
  }
}

/** Expanded item shape: metadata.series is a Series array with bookSeries.sequence. */
function expandedSeries(sequence?: string | null, seriesId: string = SERIES_ID): BookMetadataSeriesField {
  const entry: Series = { id: seriesId, name: 'Series' }
  if (sequence != null) entry.bookSeries = { sequence }
  return [entry]
}

/** Series-filtered list row shape: metadata.series is a single PersonalizedSeriesRef. */
function seriesRef(sequence?: string | null, seriesId: string = SERIES_ID): BookMetadataSeriesField {
  return { id: seriesId, name: 'Series', sequence: sequence ?? null }
}

function makeBook(params: {
  id: string
  title?: string
  series?: BookMetadataSeriesField
  addedAt?: number
  isMissing?: boolean
  isInvalid?: boolean
  numTracks?: number
}): LibraryItem {
  const { id, title, series = expandedSeries(), addedAt = 0, isMissing = false, isInvalid = false, numTracks = 1 } = params
  return {
    id,
    libraryId: 'lib-1',
    addedAt,
    isMissing,
    isInvalid,
    mediaType: 'book',
    media: {
      id: `media-${id}`,
      metadata: {
        title: title ?? `Title ${id}`,
        authors: [{ id: 'author-1', name: 'Author One' }],
        narrators: [],
        series,
        genres: [],
        explicit: false
      },
      numTracks,
      duration: 3600
    }
  } as unknown as LibraryItem
}

function queueIds(queue: ReturnType<typeof buildSeriesQueueItems>): string[] {
  return queue.map((item) => item.libraryItemId)
}

describe('buildSeriesQueueItems', () => {
  it('orders books by numeric sequence, handling "1.5" and "2a" values', () => {
    const books = [
      makeBook({ id: 'b-10', title: 'Ten', series: expandedSeries('10') }),
      makeBook({ id: 'b-2a', title: 'Two A', series: expandedSeries('2a') }),
      makeBook({ id: 'b-15', title: 'One Point Five', series: expandedSeries('1.5') }),
      makeBook({ id: 'b-2', title: 'Two', series: expandedSeries('2') })
    ]

    const queue = buildSeriesQueueItems(books, emptyUserMediaProgress, SERIES_ID)

    // "2" and "2a" both parse to 2; the tie breaks on title ("Two" before "Two A")
    expect(queueIds(queue)).to.deep.eq(['b-15', 'b-2', 'b-2a', 'b-10'])
  })

  it('reads the sequence from series-filtered rows (PersonalizedSeriesRef)', () => {
    const books = [makeBook({ id: 'b-2', title: 'Two', series: seriesRef('2') }), makeBook({ id: 'b-1', title: 'One', series: seriesRef('1') })]

    const queue = buildSeriesQueueItems(books, emptyUserMediaProgress, SERIES_ID)

    expect(queueIds(queue)).to.deep.eq(['b-1', 'b-2'])
  })

  it("uses the played series' sequence for books that belong to multiple series", () => {
    const books = [
      makeBook({
        id: 'b-1',
        title: 'One',
        series: [
          { id: 'other-series', name: 'Other', bookSeries: { sequence: '1' } },
          { id: SERIES_ID, name: 'Series', bookSeries: { sequence: '5' } }
        ]
      }),
      makeBook({ id: 'b-2', title: 'Two', series: expandedSeries('2') })
    ]

    // b-1 counts as sequence 5 (not 1 from the other series), so it queues after b-2
    const queue = buildSeriesQueueItems(books, emptyUserMediaProgress, SERIES_ID)

    expect(queueIds(queue)).to.deep.eq(['b-2', 'b-1'])
  })

  it('falls back to title, then addedAt, for books without a usable sequence', () => {
    const books = [
      makeBook({ id: 'b-z', title: 'Zebra', series: expandedSeries(null) }),
      makeBook({ id: 'b-a-late', title: 'Apple', series: expandedSeries(null), addedAt: 200 }),
      makeBook({ id: 'b-seq', title: 'Sequenced', series: expandedSeries('1') }),
      makeBook({ id: 'b-a-early', title: 'Apple', series: seriesRef(null), addedAt: 100 }),
      makeBook({ id: 'b-bad', title: 'Bad Sequence', series: expandedSeries('not-a-number') })
    ]

    const queue = buildSeriesQueueItems(books, emptyUserMediaProgress, SERIES_ID)

    // Sequenced books come first; unsequenced books sort by title, then date added
    expect(queueIds(queue)).to.deep.eq(['b-seq', 'b-a-early', 'b-a-late', 'b-bad', 'b-z'])
  })

  it('skips finished books while any book is unfinished', () => {
    const books = [
      makeBook({ id: 'b-1', series: expandedSeries('1') }),
      makeBook({ id: 'b-2', series: expandedSeries('2') }),
      makeBook({ id: 'b-3', series: expandedSeries('3') })
    ]
    const userMediaProgress = new UserMediaProgress([makeProgress('b-1', true)])

    const queue = buildSeriesQueueItems(books, userMediaProgress, SERIES_ID)

    expect(queueIds(queue)).to.deep.eq(['b-2', 'b-3'])
  })

  it('queues the full series for replay when every book is finished', () => {
    const books = [
      makeBook({ id: 'b-1', series: expandedSeries('1') }),
      makeBook({ id: 'b-2', series: expandedSeries('2') }),
      makeBook({ id: 'b-3', series: expandedSeries('3') })
    ]
    const userMediaProgress = new UserMediaProgress([makeProgress('b-1', true), makeProgress('b-2', true), makeProgress('b-3', true)])

    const queue = buildSeriesQueueItems(books, userMediaProgress, SERIES_ID)

    expect(queueIds(queue)).to.deep.eq(['b-1', 'b-2', 'b-3'])
  })

  it('caps the queue at MAX_PLAYER_QUEUE_ITEMS', () => {
    const books = Array.from({ length: 150 }, (_, index) => makeBook({ id: `b-${index}`, series: expandedSeries(String(index)) }))

    const queue = buildSeriesQueueItems(books, emptyUserMediaProgress, SERIES_ID)

    expect(queue).to.have.length(MAX_PLAYER_QUEUE_ITEMS)
    expect(queue[0].libraryItemId).to.eq('b-0')
    expect(queue[MAX_PLAYER_QUEUE_ITEMS - 1].libraryItemId).to.eq('b-99')
  })

  it('excludes missing, invalid, and ebook-only books', () => {
    const books = [
      makeBook({ id: 'b-missing', isMissing: true, series: expandedSeries('1') }),
      makeBook({ id: 'b-invalid', isInvalid: true, series: expandedSeries('2') }),
      makeBook({ id: 'b-ebook', numTracks: 0, series: expandedSeries('3') }),
      makeBook({ id: 'b-audio', series: expandedSeries('4') })
    ]

    const queue = buildSeriesQueueItems(books, emptyUserMediaProgress, SERIES_ID)

    expect(queueIds(queue)).to.deep.eq(['b-audio'])
  })

  it('returns an empty queue when the series has no playable books', () => {
    const queue = buildSeriesQueueItems([], emptyUserMediaProgress, SERIES_ID)

    expect(queue).to.have.length(0)
  })
})
