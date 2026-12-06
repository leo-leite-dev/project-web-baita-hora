import type { EstablishmentProfessional } from './professionals'
import {
  isWithinWindow,
  minutesFromTime,
  weekdayOfDate,
  type AttendanceException,
  type AttendanceExceptionType,
  type EstablishmentClock,
  type WorkSchedule,
} from './schedules'
import { supabase } from './supabase'

export type AvailabilityStatusKey =
  | 'clock_unavailable'
  | 'not_enabled'
  | 'inactive'
  | 'paused'
  | 'schedule_not_configured'
  | 'outside_hours'
  | 'on_break'
  | 'absent'
  | 'no_services'
  | 'available'
  | 'in_service'

export const AVAILABILITY_STATUS_LABELS: Record<AvailabilityStatusKey, string> = {
  clock_unavailable: 'Horário do servidor indisponível',
  not_enabled: 'Não habilitado como profissional',
  inactive: 'Vínculo inativo',
  paused: 'Recebimento pausado manualmente',
  schedule_not_configured: 'Escala não configurada',
  outside_hours: 'Fora do expediente',
  on_break: 'Em intervalo',
  absent: 'Ausente/Folga',
  no_services: 'Sem serviços associados',
  available: 'Disponível',
  in_service: 'Em atendimento',
}

const ACTIVE_STATUS_KEYS: AvailabilityStatusKey[] = ['available', 'in_service']

export interface AvailabilityStatus {
  key: AvailabilityStatusKey
  label: string
  active: boolean
  schedule: WorkSchedule | null
  exceptionType: AttendanceExceptionType | null
}

export interface ActiveScheduleInfo {
  schedule: WorkSchedule | null
  active: boolean
  onBreak: boolean
  isDayOff: boolean
  originDate: string | null
}

const BLOCKING_EXCEPTION_TYPES: AttendanceExceptionType[] = [
  'vacation',
  'exceptional_day_off',
  'absence',
]

export function isBlockingAttendanceException(
  exception: AttendanceException,
): boolean {
  return BLOCKING_EXCEPTION_TYPES.includes(exception.exception_type)
}

function previousLocalDate(localDate: string): string {
  const date = new Date(`${localDate}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

function isScheduleWindowActive(
  row: WorkSchedule,
  nowMinutes: number,
): boolean {
  if (row.is_day_off) return false
  const start = minutesFromTime(row.start_time)
  const end = minutesFromTime(row.end_time)
  if (start === null || end === null) return false
  return nowMinutes >= start && isWithinWindow(nowMinutes, start, end)
}

function isScheduleBreak(
  row: WorkSchedule,
  nowMinutes: number,
): boolean {
  const start = minutesFromTime(row.break_start)
  const end = minutesFromTime(row.break_end)
  if (start === null || end === null) return false
  return isWithinWindow(nowMinutes, start, end)
}

/**
 * Localiza a escala vigente no instante do relogio do servidor.
 *
 * Turnos com fim menor que o inicio continuam no dia seguinte. Por isso, antes
 * de concluir que o membro esta fora do expediente, a linha da vespera tambem
 * e avaliada. O intervalo usa a mesma janela half-open do banco.
 */
export function findActiveSchedule(
  schedules: WorkSchedule[],
  clock: EstablishmentClock | null,
): ActiveScheduleInfo {
  const empty: ActiveScheduleInfo = {
    schedule: null,
    active: false,
    onBreak: false,
    isDayOff: false,
    originDate: null,
  }

  if (!clock) return empty

  const nowMinutes = minutesFromTime(`${clock.local_time}:00`.slice(0, 8))
  if (nowMinutes === null) return empty

  const today = clock.local_date
  const yesterday = previousLocalDate(today)
  const todayRow = schedules.find((row) => row.weekday === weekdayOfDate(today))
  const yesterdayRow = schedules.find((row) => row.weekday === weekdayOfDate(yesterday))

  if (todayRow && isScheduleWindowActive(todayRow, nowMinutes)) {
    return {
      schedule: todayRow,
      active: true,
      onBreak: isScheduleBreak(todayRow, nowMinutes),
      isDayOff: false,
      originDate: today,
    }
  }

  if (yesterdayRow && !yesterdayRow.is_day_off) {
    const start = minutesFromTime(yesterdayRow.start_time)
    const end = minutesFromTime(yesterdayRow.end_time)
    const crossesMidnight = start !== null && end !== null && end <= start
    if (crossesMidnight && end !== null && nowMinutes < end) {
      return {
        schedule: yesterdayRow,
        active: true,
        onBreak: isScheduleBreak(yesterdayRow, nowMinutes),
        isDayOff: false,
        originDate: yesterday,
      }
    }
  }

  if (todayRow) {
    return {
      schedule: todayRow,
      active: false,
      onBreak: false,
      isDayOff: todayRow.is_day_off,
      originDate: today,
    }
  }

  return empty
}

function blockingExceptionForDate(
  exceptions: AttendanceException[],
  localDate: string,
): AttendanceException | null {
  return (
    exceptions.find(
      (exception) =>
        exception.start_date <= localDate &&
        localDate <= exception.end_date &&
        isBlockingAttendanceException(exception),
    ) ?? null
  )
}

function hasActiveService(professional: EstablishmentProfessional): boolean {
  return professional.services.some((service) => service.is_active)
}

interface AvailabilityInput {
  professional: EstablishmentProfessional
  schedules: WorkSchedule[]
  exceptions: AttendanceException[]
  clock: EstablishmentClock | null
  inProgress: boolean
}

/**
 * Calcula a disponibilidade OPERACIONAL atual. Habilitação, pausa manual,
 * escala, exceções, serviços e atendimento em andamento são conceitos
 * distintos; a disponibilidade futura continua sendo decidida pela agenda e
 * nao e bloqueada por este estado.
 */
export function resolveProfessionalAvailability({
  professional,
  schedules,
  exceptions,
  clock,
  inProgress,
}: AvailabilityInput): AvailabilityStatus {
  const status = (
    key: AvailabilityStatusKey,
    schedule: WorkSchedule | null = null,
    exceptionType: AttendanceExceptionType | null = null,
  ): AvailabilityStatus => ({
    key,
    label: AVAILABILITY_STATUS_LABELS[key],
    active: ACTIVE_STATUS_KEYS.includes(key),
    schedule,
    exceptionType,
  })

  if (!professional.is_active) return status('inactive')
  if (!professional.accepts_appointments) return status('paused')
  if (!clock) return status('clock_unavailable')
  if (inProgress) return status('in_service')

  const todayException = blockingExceptionForDate(exceptions, clock.local_date)
  if (todayException) return status('absent', null, todayException.exception_type)

  const current = findActiveSchedule(schedules, clock)

  if (!current.schedule) return status('schedule_not_configured')
  if (current.isDayOff) return status('absent', current.schedule)

  if (!current.active) return status('outside_hours', current.schedule)

  if (current.originDate && current.originDate !== clock.local_date) {
    const originException = blockingExceptionForDate(exceptions, current.originDate)
    if (originException) {
      return status('absent', current.schedule, originException.exception_type)
    }
  }

  if (current.onBreak) return status('on_break', current.schedule)
  if (!hasActiveService(professional)) return status('no_services', current.schedule)

  return status('available', current.schedule)
}

interface SupabaseErrorLike {
  code?: string | null
  message?: string | null
}

function isMissingAppointmentsTable(error: SupabaseErrorLike): boolean {
  if (error.code === '42P01' || error.code === 'PGRST205') return true
  const message = error.message ?? ''
  return (
    /could not find the table 'public\.appointments'/i.test(message) ||
    /relation "public\.appointments" does not exist/i.test(message)
  )
}

/**
 * Profissionais com atendimento em andamento no instante oficial.
 *
 * A tabela appointments pertence a migration 00012, que pode ainda nao estar
 * aplicada em um ambiente. Nesse caso a consulta e degradada para "nenhum
 * atendimento", sem impedir a leitura de escalas e presenca.
 */
export async function listInProgressProfessionalIds(
  establishmentId: string,
  at: string,
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('appointments')
    .select('professional_id')
    .eq('establishment_id', establishmentId)
    .in('status', ['scheduled', 'confirmed'])
    .lte('starts_at', at)
    .gt('ends_at', at)

  if (error) {
    if (isMissingAppointmentsTable(error as SupabaseErrorLike)) return new Set()
    throw error
  }

  return new Set(
    ((data ?? []) as Array<{ professional_id: string }>).map(
      (appointment) => appointment.professional_id,
    ),
  )
}
