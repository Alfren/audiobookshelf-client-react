'use client'

import { deleteMediaProgressAction, updateMediaFinishedDateAction } from '@/app/actions/mediaActions'
import ButtonBase from '@/components/ui/ButtonBase'
import IconBtn from '@/components/ui/IconBtn'
import TextInput from '@/components/ui/TextInput'
import ConfirmDialog from '@/components/widgets/ConfirmDialog'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { formatJsDate, timestampToDatetimeLocal } from '@/lib/datefns'
import { formatDuration } from '@/lib/formatDuration'
import { computeProgress } from '@/lib/mediaProgress'
import type { BookLibraryItem, MediaProgress } from '@/types/api'
import { useCallback, useMemo, useRef, useState } from 'react'

interface LibraryItemProgressPanelProps {
  libraryItem: BookLibraryItem
  mediaProgress: MediaProgress
  dateFormat: string
}

export default function LibraryItemProgressPanel({ libraryItem, mediaProgress, dateFormat }: LibraryItemProgressPanelProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const [isEditingFinishedDate, setIsEditingFinishedDate] = useState(false)
  const [finishedDateInput, setFinishedDateInput] = useState('')
  const [isSavingFinishedDate, setIsSavingFinishedDate] = useState(false)
  const finishedDateInputRef = useRef<HTMLInputElement>(null)

  const { percent, isFinished, startedAt, finishedAt } = useMemo(() => computeProgress({ progress: mediaProgress, useSeriesProgress: false }), [mediaProgress])

  const useEbookProgress = !mediaProgress.progress && mediaProgress.ebookProgress > 0

  const timeRemainingLabel = useMemo(() => {
    if (percent >= 1 || useEbookProgress) return null
    const duration = mediaProgress.duration || libraryItem.media.duration || 0
    const remaining = Math.max(0, duration - mediaProgress.currentTime)
    return t('LabelTimeRemaining', { 0: formatDuration(remaining, t) })
  }, [percent, useEbookProgress, mediaProgress.duration, mediaProgress.currentTime, libraryItem.media.duration, t])

  const handleConfirmReset = useCallback(async () => {
    setIsConfirmOpen(false)
    try {
      await deleteMediaProgressAction(mediaProgress.id)
    } catch (error) {
      console.error('Progress reset failed', error)
      showToast(t('ToastFailedToUpdate'), { type: 'error' })
    }
  }, [mediaProgress.id, showToast, t])

  const startEditingFinishedDate = useCallback(() => {
    setFinishedDateInput(timestampToDatetimeLocal(finishedAt ?? undefined))
    setIsEditingFinishedDate(true)
  }, [finishedAt])

  const handleCancelEditFinishedDate = useCallback(() => {
    setIsEditingFinishedDate(false)
    setFinishedDateInput('')
  }, [])

  const handleSaveFinishedDate = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      const input = finishedDateInputRef.current
      const invalidDate = !finishedDateInput || Boolean(input?.validity?.badInput) || isNaN(new Date(finishedDateInput).getTime())
      if (invalidDate) {
        showToast(t('ToastDateTimeInvalidOrIncomplete'), { type: 'error' })
        return
      }
      const date = new Date(finishedDateInput)
      try {
        setIsSavingFinishedDate(true)
        await updateMediaFinishedDateAction(libraryItem.id, date.toISOString())
        setIsEditingFinishedDate(false)
        setFinishedDateInput('')
      } catch (error) {
        console.error('Failed to update finished date', error)
        showToast(t('ToastFailedToUpdate'), { type: 'error' })
      } finally {
        setIsSavingFinishedDate(false)
      }
    },
    [finishedDateInput, libraryItem.id, showToast, t]
  )

  if (percent <= 0) {
    return null
  }

  return (
    <>
      <div
        role="region"
        aria-label={t('LabelYourProgress')}
        className="bg-primary border-border text-foreground relative mt-4 max-w-max rounded-md border px-4 py-2 text-sm font-semibold"
      >
        {percent < 1 ? (
          <p className="leading-6">{t('LabelYourProgressWithPercent', { 0: Math.round(percent * 100) })}</p>
        ) : isFinished && isEditingFinishedDate ? (
          <form className="flex items-center gap-1" onSubmit={handleSaveFinishedDate}>
            <TextInput
              ref={finishedDateInputRef}
              type="datetime-local"
              size="small"
              className="w-60"
              value={finishedDateInput}
              onChange={setFinishedDateInput}
              disabled={isSavingFinishedDate}
              ariaLabel={t('ButtonEditFinishedDate')}
            />
            <IconBtn type="submit" size="custom" borderless loading={isSavingFinishedDate} iconClass="text-sm" ariaLabel={t('ButtonSave')}>
              check
            </IconBtn>
            <IconBtn
              type="button"
              size="custom"
              borderless
              iconClass="text-sm"
              ariaLabel={t('ButtonCancel')}
              disabled={isSavingFinishedDate}
              onClick={handleCancelEditFinishedDate}
            >
              close
            </IconBtn>
          </form>
        ) : (
          <div className="flex items-center gap-1">
            <p className="text-xs">{t('LabelFinishedDate', { 0: finishedAt ? formatJsDate(new Date(finishedAt), dateFormat) : '' })}</p>
            {isFinished ? (
              <IconBtn type="button" size="custom" borderless iconClass="text-sm" ariaLabel={t('ButtonEditFinishedDate')} onClick={startEditingFinishedDate}>
                edit
              </IconBtn>
            ) : null}
          </div>
        )}
        {timeRemainingLabel ? <p className="text-foreground-muted text-xs">{timeRemainingLabel}</p> : null}
        {startedAt ? (
          <p className="text-foreground-subdued pt-1 text-xs">{t('LabelStartedDate', { 0: formatJsDate(new Date(startedAt), dateFormat) })}</p>
        ) : null}

        {!isEditingFinishedDate ? (
          <ButtonBase
            borderless
            size="custom"
            ariaLabel={t('ButtonResetProgress')}
            className="group absolute top-1 right-1 z-10 size-9 shrink-0 translate-x-1/2 -translate-y-1/2"
            onClick={() => setIsConfirmOpen(true)}
          >
            <span className="bg-bg border-primary group-hover:bg-error flex size-5 items-center justify-center rounded-full border p-1">
              <span className="material-symbols text-sm" aria-hidden>
                close
              </span>
            </span>
          </ButtonBase>
        ) : null}
      </div>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        title={t('ButtonReset')}
        message={t('MessageConfirmResetProgress')}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={handleConfirmReset}
      />
    </>
  )
}
