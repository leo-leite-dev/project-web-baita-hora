import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AVAILABILITY_STATUS_LABELS,
  findActiveSchedule,
  listInProgressProfessionalIds,
  resolveProfessionalAvailability,
} from '../availability'
import type { EstablishmentProfessional } from '../professionals'
import type {
  AttendanceException,
  EstablishmentClock,
  WorkSchedule,
} from '../schedules'

const fromMock = vi.hoisted(() => vi.fn())

vi.mock('../supabase', () => ({
  supabase: {
    from: (...args: unknown[]) => fromMock(...args),
  },
}))

function thenableBuilder(result: { data: unknown; error: unknown }) {
  const calls = new Map<string, unknown[]>()
  const proxy: unknown = new Proxy(function () {}, {
    get(_target, prop) {
      if (prop === 'then') {
        return (resolve: (value: unknown) => unknown) => resolve(result)
      }
      return (...args: unknown[]) => {
        const existing = calls.get(prop as string) ?? []
        existing.push(args)
        calls.set(prop as string, existing)
        return proxy
      }
    },
    apply() {
      return proxy
    },
  })
  return { proxy, calls }
}

function clock(overrides: Partial<EstablishmentClock> = {}): EstablishmentClock {
  return {
    now_at: '2026-03-02T13:00:00+00:00',
    timezone: 'America/Sao_Paulo',
    local_date: '2026-03-02',
    local_time: '10:00',
    ...overrides,
  }
}

function schedule(overrides: Partial<WorkSchedule> = {}): WorkSchedule {
  return {
    id: 'sch-1',
    establishment_id: 'est-1',
    member_id: 'mem-1',
    weekday: 1,
    is_day_off: false,
    start_time: '09:00:00',
    end_time: '18:00:00',
    break_start: '12:00:00',
    break_end: '13:00:00',
    ...overrides,
  }
}

function professional(
  overrides: Partial<EstablishmentProfessional> = {},
): EstablishmentProfessional {
  return {
    id: 'pro-1',
    member_id: 'mem-1',
    user_id: 'user-1',
    role: 'professional',
    is_active: true,
    accepts_appointments: true,
    created_at: '2026-01-01T10:00:00Z',
    full_name: 'Ana Souza',
    avatar_url: null,
    services: [{ id: 'svc-1', name: 'Corte', category: 'cabelo', is_active: true }],
    ...overrides,
  }
}

function exception(overrides: Partial<AttendanceException> = {}): AttendanceException {
  return {
    id: 'exc-1',
    establishment_id: 'est-1',
    member_id: 'mem-1',
    start_date: '2026-03-02',
    end_date: '2026-03-02',
    exception_type: 'absence',
    reason: null,
    recorded_by: 'owner-1',
    created_at: '2026-03-01T10:00:00Z',
    ...overrides,
  }
}

function resolve(
  overrides: {
    professional?: Partial<EstablishmentProfessional>
    schedules?: WorkSchedule[]
    exceptions?: AttendanceException[]
    clock?: EstablishmentClock | null
    inProgress?: boolean
  } = {},
) {
  return resolveProfessionalAvailability({
    professional: professional(overrides.professional),
    schedules: overrides.schedules ?? [schedule()],
    exceptions: overrides.exceptions ?? [],
    clock: 'clock' in overrides ? overrides.clock ?? null : clock(),
    inProgress: overrides.inProgress ?? false,
  })
}

describe('resolveProfessionalAvailability', () => {
  it('expõe os rótulos operacionais exigidos', () => {
    expect(AVAILABILITY_STATUS_LABELS.schedule_not_configured).toBe('Escala não configurada')
    expect(AVAILABILITY_STATUS_LABELS.outside_hours).toBe('Fora do expediente')
    expect(AVAILABILITY_STATUS_LABELS.on_break).toBe('Em intervalo')
    expect(AVAILABILITY_STATUS_LABELS.absent).toBe('Ausente/Folga')
    expect(AVAILABILITY_STATUS_LABELS.available).toBe('Disponível')
    expect(AVAILABILITY_STATUS_LABELS.in_service).toBe('Em atendimento')
    expect(AVAILABILITY_STATUS_LABELS.paused).toBe('Recebimento pausado manualmente')
  })

  it('indica escala não configurada', () => {
    expect(resolve({ schedules: [] }).key).toBe('schedule_not_configured')
  })

  it('indica fora do expediente antes e depois da janela', () => {
    expect(resolve({ clock: clock({ local_time: '08:59' }) }).key).toBe('outside_hours')
    expect(resolve({ clock: clock({ local_time: '18:00' }) }).key).toBe('outside_hours')
  })

  it('indica disponível dentro do expediente com serviço ativo', () => {
    const status = resolve({ clock: clock({ local_time: '10:00' }) })
    expect(status.key).toBe('available')
    expect(status.active).toBe(true)
  })

  it('indica em intervalo', () => {
    expect(resolve({ clock: clock({ local_time: '12:30' }) }).key).toBe('on_break')
  })

  it('indica ausência/folga por exceção e por folga prevista', () => {
    expect(resolve({ exceptions: [exception()] }).key).toBe('absent')
    expect(
      resolve({
        schedules: [schedule({ is_day_off: true, start_time: null, end_time: null })],
      }).key,
    ).toBe('absent')
  })

  it('indica falta de serviços ativos somente dentro do expediente', () => {
    expect(resolve({ professional: { services: [] } }).key).toBe('no_services')
    expect(
      resolve({
        professional: {
          services: [{ id: 'svc-1', name: 'Corte', category: 'cabelo', is_active: false }],
        },
      }).key,
    ).toBe('no_services')
    expect(
      resolve({
        professional: { services: [] },
        clock: clock({ local_time: '20:00' }),
      }).key,
    ).toBe('outside_hours')
  })

  it('indica pausa manual antes de qualquer heurística de escala', () => {
    expect(resolve({ professional: { accepts_appointments: false } }).key).toBe('paused')
    expect(
      resolve({
        professional: { accepts_appointments: false },
        clock: null,
      }).key,
    ).toBe('paused')
  })

  it('indica vínculo inativo', () => {
    expect(resolve({ professional: { is_active: false } }).key).toBe('inactive')
  })

  it('indica horário do servidor indisponível', () => {
    expect(resolve({ clock: null }).key).toBe('clock_unavailable')
  })

  it('só indica em atendimento com agendamento efetivamente em andamento', () => {
    expect(resolve({ inProgress: true }).key).toBe('in_service')
    expect(resolve({ inProgress: false }).key).toBe('available')
  })

  it('respeita turno noturno na véspera e intervalo que cruza a meia-noite', () => {
    const overnight = schedule({
      weekday: 0,
      start_time: '22:00:00',
      end_time: '02:00:00',
      break_start: '00:30:00',
      break_end: '01:00:00',
    })

    expect(
      findActiveSchedule([overnight], clock({ local_date: '2026-03-01', local_time: '23:30' }))
        .active,
    ).toBe(true)
    expect(
      findActiveSchedule([overnight], clock({ local_date: '2026-03-02', local_time: '00:45' }))
        .onBreak,
    ).toBe(true)
    expect(
      findActiveSchedule([overnight], clock({ local_date: '2026-03-02', local_time: '01:30' }))
        .active,
    ).toBe(true)
    expect(
      findActiveSchedule([overnight], clock({ local_date: '2026-03-02', local_time: '02:00' }))
        .active,
    ).toBe(false)
  })

  it('mantém a escala noturna de hoje inativa na madrugada antes do início', () => {
    const schedules = [schedule({ start_time: '22:00:00', end_time: '02:00:00' })]
    const status = resolve({ schedules, clock: clock({ local_time: '01:00' }) })
    expect(status.key).toBe('outside_hours')
  })

  it('aplica exceção da véspera no turno noturno em continuidade', () => {
    const overnight = schedule({
      weekday: 0,
      start_time: '22:00:00',
      end_time: '02:00:00',
      break_start: null,
      break_end: null,
    })

    const schedules = [overnight, { ...overnight, id: 'sch-2', weekday: 1 }]
    const madrugada = clock({ local_date: '2026-03-02', local_time: '01:00' })
    expect(findActiveSchedule(schedules, madrugada)).toMatchObject({
      active: true,
      schedule: overnight,
      originDate: '2026-03-01',
    })

    const status = resolve({
      schedules,
      clock: madrugada,
      exceptions: [
        exception({ start_date: '2026-03-01', end_date: '2026-03-01' }),
      ],
    })

    expect(status.key).toBe('absent')
    expect(status.exceptionType).toBe('absence')
  })

  it('não converte ausência não confirmada em falta', () => {
    const status = resolve({
      exceptions: [exception({ exception_type: 'justified_delay' })],
    })
    expect(status.key).toBe('available')
  })
})

describe('listInProgressProfessionalIds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('consulta apenas agendamentos ativos que contêm o instante oficial', async () => {
    const builder = thenableBuilder({
      data: [{ professional_id: 'pro-1' }, { professional_id: 'pro-2' }],
      error: null,
    })
    fromMock.mockReturnValue(builder.proxy)

    const result = await listInProgressProfessionalIds('est-1', '2026-03-02T13:00:00+00:00')

    expect(fromMock).toHaveBeenCalledWith('appointments')
    expect(builder.calls.get('select')).toEqual([['professional_id']])
    expect(builder.calls.get('eq')).toEqual([['establishment_id', 'est-1']])
    expect(builder.calls.get('in')).toEqual([
      ['status', ['scheduled', 'confirmed']],
    ])
    expect(builder.calls.get('lte')).toEqual([
      ['starts_at', '2026-03-02T13:00:00+00:00'],
    ])
    expect(builder.calls.get('gt')).toEqual([
      ['ends_at', '2026-03-02T13:00:00+00:00'],
    ])
    expect(result).toEqual(new Set(['pro-1', 'pro-2']))
  })

  it('degrada para nenhum atendimento quando a tabela da 00012 ainda não existe', async () => {
    fromMock.mockReturnValue(
      thenableBuilder({
        data: null,
        error: {
          code: 'PGRST205',
          message: "Could not find the table 'public.appointments' in the schema cache",
        },
      }).proxy,
    )

    await expect(
      listInProgressProfessionalIds('est-1', '2026-03-02T13:00:00+00:00'),
    ).resolves.toEqual(new Set())
  })

  it('propaga erros que não sejam de tabela ausente', async () => {
    fromMock.mockReturnValue(
      thenableBuilder({
        data: null,
        error: { code: '42501', message: 'permission denied' },
      }).proxy,
    )

    await expect(
      listInProgressProfessionalIds('est-1', '2026-03-02T13:00:00+00:00'),
    ).rejects.toEqual({ code: '42501', message: 'permission denied' })
  })
})
