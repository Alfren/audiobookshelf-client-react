import { useCallback, useEffect, useRef, useState } from 'react'

export interface PlayerSettings {
  /** Track shows chapter instead of full duration */
  useChapterTrack: boolean
  /** Seconds to jump forward */
  jumpForwardAmount: number
  /** Seconds to jump backward */
  jumpBackwardAmount: number
  /** Current playback rate (e.g., 1.0, 1.5, 2.0) */
  playbackRate: number
  /** Increment/decrement amount for playback rate changes (0.1 or 0.05) */
  playbackRateIncrementDecrement: 0.1 | 0.05
  /** Current volume level (0-1) */
  volume: number
}

/**
 * Player settings that follow the library of the loaded item. Mirrors the per-library
 * browse settings of LibraryContext: the global blob holds the default values, while
 * `absPlayerSettings_${libraryId}` holds each library's overrides. Everything else
 * (volume, jump amounts, rate increment size) stays global.
 */
export type PerLibraryPlayerSettings = Pick<PlayerSettings, 'playbackRate' | 'useChapterTrack'>

export interface UsePlayerSettingsReturn {
  settings: PlayerSettings
  setUseChapterTrack: (value: boolean) => void
  setJumpForwardAmount: (value: number) => void
  setJumpBackwardAmount: (value: number) => void
  setPlaybackRate: (value: number) => void
  setPlaybackRateIncrementDecrement: (value: 0.1 | 0.05) => void
  /** Update multiple settings at once */
  updateSettings: (updates: Partial<PlayerSettings>) => void
  /** Increment playback rate by the configured increment amount */
  incrementPlaybackRate: () => number
  /** Decrement playback rate by the configured decrement amount */
  decrementPlaybackRate: () => number
  /** Set volume level (0-1) */
  setVolume: (value: number) => void
  /** Toggle mute on/off. Returns the new volume. */
  toggleMute: () => number
}

// ============================================================================
// Constants
// ============================================================================

const STORAGE_KEY = 'absPlayerSettings'

/**
 * Keys stored per library in `absPlayerSettings_${libraryId}`, like LibraryContext's
 * PER_LIBRARY_KEYS. Changing them while a library is loaded writes only to that library's
 * override; the global blob stays the default for libraries and contexts without one.
 */
const PER_LIBRARY_KEYS = new Set<string>(['playbackRate', 'useChapterTrack'])

const DEFAULT_SETTINGS: PlayerSettings = {
  useChapterTrack: false,
  jumpForwardAmount: 10,
  jumpBackwardAmount: 10,
  playbackRate: 1.0,
  playbackRateIncrementDecrement: 0.1,
  volume: 1
}

// Playback rate bounds
const MIN_PLAYBACK_RATE = 0.5
const MAX_PLAYBACK_RATE = 10.0

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Clamp playback rate to valid bounds and round to avoid floating point issues
 */
function clampPlaybackRate(rate: number): number {
  const clamped = Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, rate))
  // Round to 2 decimal places to avoid floating point issues
  return Math.round(clamped * 100) / 100
}

/** Per-library overrides live next to the global blob, keyed by library id (see LibraryContext) */
function getLibraryStorageKey(libraryId: string): string {
  return `${STORAGE_KEY}_${libraryId}`
}

function loadSettingsFromStorage(): PlayerSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_SETTINGS
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) {
      return DEFAULT_SETTINGS
    }

    const parsed = JSON.parse(stored) as Partial<PlayerSettings>

    // Merge with defaults to ensure all fields exist
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      // Ensure playbackRateIncrementDecrement is valid
      playbackRateIncrementDecrement:
        parsed.playbackRateIncrementDecrement === 0.05 || parsed.playbackRateIncrementDecrement === 0.1
          ? parsed.playbackRateIncrementDecrement
          : DEFAULT_SETTINGS.playbackRateIncrementDecrement
    }
  } catch (error) {
    console.error('[usePlayerSettings] Failed to load settings from localStorage:', error)
    return DEFAULT_SETTINGS
  }
}

function loadLibraryOverridesFromStorage(libraryId: string | null | undefined): Partial<PerLibraryPlayerSettings> {
  if (!libraryId || typeof window === 'undefined') {
    return {}
  }

  try {
    const stored = localStorage.getItem(getLibraryStorageKey(libraryId))
    if (!stored) {
      return {}
    }

    const parsed = JSON.parse(stored) as Partial<PerLibraryPlayerSettings>

    // Only trust the per-library keys, and keep playbackRate within bounds
    const overrides: Partial<PerLibraryPlayerSettings> = {}
    if (typeof parsed.playbackRate === 'number' && Number.isFinite(parsed.playbackRate)) {
      overrides.playbackRate = clampPlaybackRate(parsed.playbackRate)
    }
    if (typeof parsed.useChapterTrack === 'boolean') {
      overrides.useChapterTrack = parsed.useChapterTrack
    }
    return overrides
  } catch (error) {
    console.error(`[usePlayerSettings] Failed to load settings for library ${libraryId}:`, error)
    return {}
  }
}

/**
 * Effective settings: library overrides on top of the global blob.
 * Resolution priority is item → library → global; item-level overrides do not exist yet
 * (they are the server-side slice of #1173), so this resolves library → global for now.
 */
function resolveSettings(libraryId: string | null | undefined): PlayerSettings {
  return {
    ...loadSettingsFromStorage(),
    ...loadLibraryOverridesFromStorage(libraryId)
  }
}

/**
 * Persists a settings update. PER_LIBRARY_KEYS go to the current library's override when a
 * library is loaded; every other key goes to the global blob. Like LibraryContext's
 * updateSetting, the writes merge into the stored JSON instead of replacing it.
 */
function persistSettingsUpdate(updates: Partial<PlayerSettings>, libraryId: string | null | undefined): void {
  if (typeof window === 'undefined') {
    return
  }

  try {
    const globalUpdates: Record<string, unknown> = {}
    const libraryUpdates: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined) continue
      if (libraryId && PER_LIBRARY_KEYS.has(key)) {
        libraryUpdates[key] = value
      } else {
        globalUpdates[key] = value
      }
    }

    if (Object.keys(globalUpdates).length > 0) {
      const stored = localStorage.getItem(STORAGE_KEY)
      const parsed = stored ? JSON.parse(stored) : {}
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...parsed, ...globalUpdates }))
    }

    if (libraryId && Object.keys(libraryUpdates).length > 0) {
      const stored = localStorage.getItem(getLibraryStorageKey(libraryId))
      const parsed = stored ? JSON.parse(stored) : {}
      localStorage.setItem(getLibraryStorageKey(libraryId), JSON.stringify({ ...parsed, ...libraryUpdates }))
    }
  } catch (error) {
    console.error('[usePlayerSettings] Failed to save settings to localStorage:', error)
  }
}

// ============================================================================
// Hook
// ============================================================================

/**
 * Hook that manages player settings persisted in local storage.
 * Settings include playback rate, jump amounts, chapter track mode, etc.
 *
 * When a `libraryId` is given, `playbackRate` and `useChapterTrack` are scoped to that
 * library: they resolve from its `absPlayerSettings_${libraryId}` override over the global
 * blob, and writes to them stay in that override (the global blob remains the default for
 * new libraries and non-library contexts like SharePlayer).
 */
export function usePlayerSettings(libraryId?: string | null): UsePlayerSettingsReturn {
  const [settings, setSettings] = useState<PlayerSettings>(DEFAULT_SETTINGS)

  // Track volume before mute (for toggling mute to keep the same volume)
  const lastVolumeBeforeMuteRef = useRef<number | null>(null)

  // The currently loaded library, kept in a ref so persistence callbacks read the latest scope
  const libraryIdRef = useRef(libraryId)
  libraryIdRef.current = libraryId

  // Load settings from localStorage on mount and whenever the library scope changes (client-side only).
  // Without a scope (SharePlayer, before the first item loads) the global blob is used as-is.
  useEffect(() => {
    setSettings(resolveSettings(libraryId))
  }, [libraryId])

  const updateSettings = useCallback((updates: Partial<PlayerSettings>) => {
    setSettings((prev) => {
      persistSettingsUpdate(updates, libraryIdRef.current)
      return { ...prev, ...updates }
    })
  }, [])

  const setUseChapterTrack = useCallback((value: boolean) => {
    setSettings((prev) => {
      persistSettingsUpdate({ useChapterTrack: value }, libraryIdRef.current)
      return { ...prev, useChapterTrack: value }
    })
  }, [])

  const setJumpForwardAmount = useCallback((value: number) => {
    setSettings((prev) => {
      persistSettingsUpdate({ jumpForwardAmount: value }, libraryIdRef.current)
      return { ...prev, jumpForwardAmount: value }
    })
  }, [])

  const setJumpBackwardAmount = useCallback((value: number) => {
    setSettings((prev) => {
      persistSettingsUpdate({ jumpBackwardAmount: value }, libraryIdRef.current)
      return { ...prev, jumpBackwardAmount: value }
    })
  }, [])

  const setPlaybackRate = useCallback((value: number) => {
    const rate = clampPlaybackRate(value)
    setSettings((prev) => {
      persistSettingsUpdate({ playbackRate: rate }, libraryIdRef.current)
      return { ...prev, playbackRate: rate }
    })
  }, [])

  const setPlaybackRateIncrementDecrement = useCallback((value: 0.1 | 0.05) => {
    setSettings((prev) => {
      persistSettingsUpdate({ playbackRateIncrementDecrement: value }, libraryIdRef.current)
      return { ...prev, playbackRateIncrementDecrement: value }
    })
  }, [])

  const incrementPlaybackRate = useCallback((): number => {
    let newRate: number = settings.playbackRate
    setSettings((prev) => {
      newRate = clampPlaybackRate(prev.playbackRate + prev.playbackRateIncrementDecrement)
      persistSettingsUpdate({ playbackRate: newRate }, libraryIdRef.current)
      return { ...prev, playbackRate: newRate }
    })
    return newRate
  }, [settings.playbackRate])

  const decrementPlaybackRate = useCallback((): number => {
    let newRate: number = settings.playbackRate
    setSettings((prev) => {
      newRate = clampPlaybackRate(prev.playbackRate - prev.playbackRateIncrementDecrement)
      persistSettingsUpdate({ playbackRate: newRate }, libraryIdRef.current)
      return { ...prev, playbackRate: newRate }
    })
    return newRate
  }, [settings.playbackRate])

  const setVolume = useCallback((value: number) => {
    const clampedVolume = Math.max(0, Math.min(1, value))
    setSettings((prev) => {
      persistSettingsUpdate({ volume: clampedVolume }, libraryIdRef.current)
      return { ...prev, volume: clampedVolume }
    })
  }, [])

  const toggleMute = useCallback((): number => {
    const currentVolume = settings.volume
    if (currentVolume > 0) {
      // Muting: set to 0
      lastVolumeBeforeMuteRef.current = currentVolume
      persistSettingsUpdate({ volume: 0 }, libraryIdRef.current)
      setSettings((prev) => ({ ...prev, volume: 0 }))
      return 0
    } else {
      // Unmuting: restore previous volume or default to 0.5
      const restoredVolume = lastVolumeBeforeMuteRef.current ?? 0.5
      lastVolumeBeforeMuteRef.current = null
      persistSettingsUpdate({ volume: restoredVolume }, libraryIdRef.current)
      setSettings((prev) => ({ ...prev, volume: restoredVolume }))
      return restoredVolume
    }
  }, [settings.volume])

  return {
    settings,
    setUseChapterTrack,
    setJumpForwardAmount,
    setJumpBackwardAmount,
    setPlaybackRate,
    setPlaybackRateIncrementDecrement,
    updateSettings,
    incrementPlaybackRate,
    decrementPlaybackRate,
    setVolume,
    toggleMute
  }
}
