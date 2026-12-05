import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  listInProgressProfessionalIds,
  resolveProfessionalAvailability,
  type AvailabilityStatus,
} from '../lib/availability'
import type { EstablishmentProfessional } from '../lib/professionals'
import {
  fetchEstablishmentClock,
  listAttendanceExceptions,
  listEstablishmentSchedules,
  type AttendanceException,
  type EstablishmentClock,
  type WorkSchedule,
} from '../lib/schedules'

interface AvailabilityData {
  schedules: WorkSchedule[]
  exceptions: AttendanceException[]
  clock: EstablishmentClock | null
  inProgressProfessionalIds: Set<string>
}

const EMPTY_DATA: AvailabilityData = {
  schedules: [],
  exceptions: [],
  clock: null,
  inProgressProfessionalIds: new Set(),
}

interface UseProfessionalAvailabilityInput {
  establishmentId: string | null
  professionals: EstablishmentProfessional[]
  active: boolean
}

interface UseProfessionalAvailabilityResult {
  statuses: Map<string, AvailabilityStatus>
  clock: EstablishmentClock | null
  isLoading: boolean
  hasError: boolean
  reload: () => Promise<void>
}

export function useProfessionalAvailability({
  establishmentId,
  professionals,
  active,
}: UseProfessionalAvailabilityInput): UseProfessionalAvailabilityResult {
  const [data, setData] = useState<AvailabilityData>(EMPTY_DATA)
  const [isLoading, setIsLoading] = useState(false)
  const [hasError, setHasError] = useState(false)

  const load = useCallback(async () => {
    if (!establishmentId || !active) return

    setHasError(false)

    try {
      const [schedules, exceptions, clock] = await Promise.all([
        listEstablishmentSchedules(establishmentId),
        listAttendanceExceptions(establishmentId, { limit: 120 }),
        fetchEstablishmentClock(establishmentId),
      ])
      const inProgressProfessionalIds = await listInProgressProfessionalIds(
        establishmentId,
        clock.now_at,
      )

      setData({ schedules, exceptions, clock, inProgressProfessionalIds })
    } catch {
      setData(EMPTY_DATA)
      setHasError(true)
    } finally {
      setIsLoading(false)
    }
  }, [active, establishmentId])

  useEffect(() => {
    if (!active) {
      setData(EMPTY_DATA)
      setIsLoading(false)
      setHasError(false)
      return
    }

    setIsLoading(true)
    void load()

    const interval = window.setInterval(() => {
      void load()
    }, 60_000)

    return () => window.clearInterval(interval)
  }, [active, load])

  const statuses = useMemo(
    () =>
      new Map(
        professionals.map((professional) => [
          professional.id,
          resolveProfessionalAvailability({
            professional,
            schedules: data.schedules,
            exceptions: data.exceptions,
            clock: data.clock,
            inProgress: data.inProgressProfessionalIds.has(professional.id),
          }),
        ]),
      ),
    [data, professionals],
  )

  return {
    statuses,
    clock: data.clock,
    isLoading,
    hasError,
    reload: load,
  }
}
