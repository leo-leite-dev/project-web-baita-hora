import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

import { AuthContext, type AuthContextValue, type UserEstablishment } from '../../contexts/AuthContext'
import { AgendaPage } from '../AgendaPage'
import type { AgendaAppointment, AvailableSlot, BookingService, ServiceProfessional } from '../../lib/appointments'
import type { EstablishmentClient } from '../../lib/clients'
import type { EstablishmentProfessional } from '../../lib/professionals'
import type { EstablishmentClock } from '../../lib/schedules'

const appointmentsMock = vi.hoisted(() => ({
  listAgendaAppointments: vi.fn(),
  listBookingServices: vi.fn(),
  listServiceProfessionals: vi.fn(),
  listAvailableSlots: vi.fn(),
  createAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
  rescheduleAppointment: vi.fn(),
}))

const clientsMock = vi.hoisted(() => ({
  listAppointmentClientOptions: vi.fn(),
  createEstablishmentClient: vi.fn(),
}))

const professionalsMock = vi.hoisted(() => ({
  listEstablishmentProfessionals: vi.fn(),
}))

const schedulesMock = vi.hoisted(() => ({
  fetchEstablishmentClock: vi.fn(),
}))

vi.mock('../../lib/appointments', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listAgendaAppointments: appointmentsMock.listAgendaAppointments,
  listBookingServices: appointmentsMock.listBookingServices,
  listServiceProfessionals: appointmentsMock.listServiceProfessionals,
  listAvailableSlots: appointmentsMock.listAvailableSlots,
  createAppointment: appointmentsMock.createAppointment,
  cancelAppointment: appointmentsMock.cancelAppointment,
  rescheduleAppointment: appointmentsMock.rescheduleAppointment,
}))

vi.mock('../../lib/clients', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listAppointmentClientOptions: clientsMock.listAppointmentClientOptions,
  createEstablishmentClient: clientsMock.createEstablishmentClient,
}))

vi.mock('../../lib/professionals', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listEstablishmentProfessionals: professionalsMock.listEstablishmentProfessionals,
}))

vi.mock('../../lib/schedules', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchEstablishmentClock: schedulesMock.fetchEstablishmentClock,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {},
}))

function establishmentFixture(overrides: Partial<UserEstablishment> = {}): UserEstablishment {
  return {
    id: 'est-1',
    owner_id: 'user-1',
    name: 'Barbearia Alpha',
    slug: 'barbearia-alpha',
    type: 'barbershop',
    document: null,
    phone: null,
    email: null,
    address: null,
    is_active: true,
    created_at: '2026-01-15T10:00:00Z',
    updated_at: '2026-01-15T10:00:00Z',
    role: 'owner',
    ...overrides,
  }
}

function clockFixture(overrides: Partial<EstablishmentClock> = {}): EstablishmentClock {
  return {
    now_at: '2026-03-02T12:00:00Z',
    timezone: 'America/Sao_Paulo',
    local_date: '2026-03-02',
    local_time: '09:00:00',
    ...overrides,
  }
}

function professionalFixture(
  overrides: Partial<EstablishmentProfessional> = {},
): EstablishmentProfessional {
  return {
    id: 'pro-1',
    member_id: 'mem-1',
    user_id: 'user-2',
    role: 'professional',
    is_active: true,
    accepts_appointments: true,
    created_at: '2026-02-01T10:00:00Z',
    full_name: 'Carlos Silva',
    avatar_url: null,
    services: [],
    ...overrides,
  }
}

function appointmentFixture(overrides: Partial<AgendaAppointment> = {}): AgendaAppointment {
  return {
    id: 'appt-1',
    client_id: 'client-1',
    client_name: 'Maria Souza',
    client_phone: '+5511999990000',
    service_id: 'svc-1',
    service_name: 'Corte Feminino',
    professional_id: 'pro-1',
    professional_name: 'Carlos Silva',
    starts_at: '2026-03-02T12:00:00Z',
    ends_at: '2026-03-02T12:30:00Z',
    status: 'confirmed',
    origin: 'panel',
    duration_minutes: 30,
    price_cents: 5000,
    created_at: '2026-02-20T10:00:00Z',
    ...overrides,
  }
}

function clientFixture(overrides: Partial<EstablishmentClient> = {}): EstablishmentClient {
  return {
    id: 'client-1',
    establishment_id: 'est-1',
    full_name: 'Maria Souza',
    phone: '(11) 99999-0000',
    phone_normalized: '5511999990000',
    whatsapp: true,
    notes: null,
    created_by: 'user-1',
    created_at: '2026-02-01T10:00:00Z',
    updated_at: '2026-02-01T10:00:00Z',
    ...overrides,
  }
}

function bookingServiceFixture(overrides: Partial<BookingService> = {}): BookingService {
  return {
    id: 'svc-1',
    name: 'Corte Feminino',
    description: null,
    category: 'cabelo',
    duration_minutes: 30,
    price_cents: 5000,
    ...overrides,
  }
}

function serviceProfessionalFixture(
  overrides: Partial<ServiceProfessional> = {},
): ServiceProfessional {
  return {
    professional_id: 'pro-1',
    member_id: 'mem-1',
    full_name: 'Carlos Silva',
    ...overrides,
  }
}

function availableSlotFixture(overrides: Partial<AvailableSlot> = {}): AvailableSlot {
  return {
    professional_id: 'pro-1',
    member_id: 'mem-1',
    professional_name: 'Carlos Silva',
    starts_at: '2026-03-02T13:00:00Z',
    ends_at: '2026-03-02T13:30:00Z',
    ...overrides,
  }
}

function baseValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  const establishment = establishmentFixture()

  return {
    user: { id: 'user-1', email: 'owner@alpha.test' } as AuthContextValue['user'],
    isLoading: false,
    isAuthenticated: true,
    establishments: [establishment],
    currentEstablishment: establishment,
    isLoadingEstablishments: false,
    signInWithGoogle: async () => {},
    signInWithEmail: async () => {},
    signUpWithEmail: async () => ({}) as never,
    signOut: async () => {},
    refreshEstablishments: async () => {},
    selectEstablishment: () => {},
    createEstablishment: async () => 'id',
    error: null,
    clearError: () => {},
    ...overrides,
  }
}

function renderAgenda(value: AuthContextValue = baseValue()) {
  return render(
    <MemoryRouter initialEntries={['/dashboard/agenda']}>
      <AuthContext.Provider value={value}>
        <Routes>
          <Route path="/dashboard/agenda" element={<AgendaPage />} />
          <Route path="/dashboard" element={<div>VISAO GERAL</div>} />
          <Route path="/login" element={<div>LOGIN</div>} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  )
}

describe('AgendaPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    appointmentsMock.listAgendaAppointments.mockResolvedValue([])
    appointmentsMock.listBookingServices.mockResolvedValue([])
    appointmentsMock.listServiceProfessionals.mockResolvedValue([])
    appointmentsMock.listAvailableSlots.mockResolvedValue([])
    appointmentsMock.createAppointment.mockResolvedValue({ id: 'appt-new' })
    appointmentsMock.cancelAppointment.mockResolvedValue(undefined)
    appointmentsMock.rescheduleAppointment.mockResolvedValue(undefined)
    clientsMock.listAppointmentClientOptions.mockResolvedValue([])
    clientsMock.createEstablishmentClient.mockResolvedValue(clientFixture())
    professionalsMock.listEstablishmentProfessionals.mockResolvedValue([professionalFixture()])
    schedulesMock.fetchEstablishmentClock.mockResolvedValue(clockFixture())
  })

  it('cria um atendimento pelo modal e recarrega a agenda', async () => {
    clientsMock.listAppointmentClientOptions.mockResolvedValue([clientFixture()])
    appointmentsMock.listBookingServices.mockResolvedValue([bookingServiceFixture()])
    appointmentsMock.listServiceProfessionals.mockResolvedValue([serviceProfessionalFixture()])
    appointmentsMock.listAvailableSlots.mockResolvedValue([availableSlotFixture()])

    renderAgenda()

    await screen.findByText(/Nenhum atendimento em/i)
    fireEvent.click(screen.getByRole('button', { name: 'Novo atendimento' }))

    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByRole('option', { name: /Maria Souza/ })
    fireEvent.change(within(dialog).getByLabelText('Cliente'), {
      target: { value: 'client-1' },
    })
    fireEvent.change(within(dialog).getByLabelText('Serviço'), {
      target: { value: 'svc-1' },
    })

    fireEvent.click(await within(dialog).findByRole('button', { name: /10:00/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Criar atendimento' }))

    await waitFor(() => {
      expect(appointmentsMock.createAppointment).toHaveBeenCalledWith('est-1', {
        clientId: 'client-1',
        serviceId: 'svc-1',
        professionalId: 'pro-1',
        startsAt: '2026-03-02T13:00:00Z',
        notes: '',
      })
    })

    expect(await screen.findByText(/Atendimento criado com sucesso/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenCalledTimes(2)
    })
  })

  it('mostra reagendar e cancelar apenas para atendimentos ativos', async () => {
    appointmentsMock.listAgendaAppointments.mockResolvedValue([
      appointmentFixture(),
      appointmentFixture({
        id: 'appt-2',
        client_name: 'João Lima',
        status: 'cancelled',
        starts_at: '2026-03-02T14:00:00Z',
        ends_at: '2026-03-02T14:30:00Z',
      }),
    ])

    renderAgenda()

    expect(await screen.findByText('Maria Souza')).toBeInTheDocument()
    expect(screen.getByText('João Lima')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Reagendar' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Cancelar' })).toHaveLength(1)
  })

  it('cancela o atendimento pelo modal e recarrega a agenda', async () => {
    appointmentsMock.listAgendaAppointments.mockResolvedValue([appointmentFixture()])

    renderAgenda()

    await screen.findByText('Maria Souza')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    const dialog = await screen.findByRole('alertdialog')
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), {
      target: { value: 'Cliente desmarcou' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar cancelamento' }))

    await waitFor(() => {
      expect(appointmentsMock.cancelAppointment).toHaveBeenCalledWith(
        'appt-1',
        'Cliente desmarcou',
      )
    })

    expect(await screen.findByText('Atendimento cancelado.')).toBeInTheDocument()
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenCalledTimes(2)
    })
  })

  it('reagenda o atendimento pelo modal e recarrega a agenda', async () => {
    appointmentsMock.listAgendaAppointments.mockResolvedValue([appointmentFixture()])
    appointmentsMock.listAvailableSlots.mockResolvedValue([
      availableSlotFixture({
        starts_at: '2026-03-03T13:00:00Z',
        ends_at: '2026-03-03T13:30:00Z',
      }),
    ])

    renderAgenda()

    await screen.findByText('Maria Souza')
    fireEvent.click(screen.getByRole('button', { name: 'Reagendar' }))

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(await within(dialog).findByRole('button', { name: /10:00/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar reagendamento' }))

    await waitFor(() => {
      expect(appointmentsMock.rescheduleAppointment).toHaveBeenCalledWith(
        'appt-1',
        '2026-03-03T13:00:00Z',
        'pro-1',
      )
    })

    expect(await screen.findByText('Atendimento reagendado.')).toBeInTheDocument()
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenCalledTimes(2)
    })
  })

  it('lista os atendimentos do dia no fuso do estabelecimento', async () => {
    appointmentsMock.listAgendaAppointments.mockResolvedValue([
      appointmentFixture(),
      appointmentFixture({
        id: 'appt-2',
        client_name: 'João Lima',
        service_name: 'Barba',
        professional_id: 'pro-2',
        professional_name: 'Ana Paula',
        starts_at: '2026-03-02T13:00:00Z',
        ends_at: '2026-03-02T13:20:00Z',
        status: 'cancelled',
        duration_minutes: 20,
        price_cents: 2500,
      }),
    ])

    renderAgenda()

    expect(await screen.findByText('Maria Souza')).toBeInTheDocument()
    expect(screen.getByText('Corte Feminino')).toBeInTheDocument()
    expect(screen.getByText('Confirmado')).toBeInTheDocument()
    expect(screen.getByText('Cancelado')).toBeInTheDocument()
    expect(screen.getByText('09:00')).toBeInTheDocument()
    expect(screen.getByText('10:00')).toBeInTheDocument()
    expect(screen.getByText(/R\$\s*50,00/)).toBeInTheDocument()

    expect(appointmentsMock.listAgendaAppointments).toHaveBeenCalledWith('est-1', {
      from: '2026-03-02',
      to: '2026-03-02',
      professionalId: null,
    })
  })

  it('mostra estado vazio quando não há atendimentos no dia', async () => {
    renderAgenda()

    expect(await screen.findByText(/Nenhum atendimento em/i)).toBeInTheDocument()
  })

  it('mostra estado de erro com botão para tentar novamente', async () => {
    appointmentsMock.listAgendaAppointments
      .mockRejectedValueOnce(new Error('falha'))
      .mockResolvedValueOnce([appointmentFixture()])

    renderAgenda()

    expect(await screen.findByText(/Não foi possível carregar a agenda/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }))

    expect(await screen.findByText('Maria Souza')).toBeInTheDocument()
  })

  it('mostra indisponibilidade honesta quando a estrutura de agendamentos não existe no ambiente', async () => {
    appointmentsMock.listAgendaAppointments.mockRejectedValue({
      code: 'PGRST202',
      message: 'Could not find the function public.list_appointments in the schema cache',
    })

    renderAgenda()

    expect(
      await screen.findByText(/estrutura de agendamentos ainda não foi aplicada/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Tentar novamente/i })).not.toBeInTheDocument()
  })

  it('mostra restrição de permissão sem oferecer retry inútil', async () => {
    appointmentsMock.listAgendaAppointments.mockRejectedValue({
      code: '42501',
      message: 'Sem permissao para consultar agendamentos',
    })

    renderAgenda()

    expect(
      await screen.findByText(/não tem permissão para consultar a agenda/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Tentar novamente/i })).not.toBeInTheDocument()
  })

  it('filtra por profissional e mostra vazio específico do filtro', async () => {
    appointmentsMock.listAgendaAppointments
      .mockResolvedValueOnce([appointmentFixture()])
      .mockResolvedValueOnce([])

    renderAgenda()

    await screen.findByText('Maria Souza')
    fireEvent.change(screen.getByLabelText('Profissional'), { target: { value: 'pro-1' } })

    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenLastCalledWith('est-1', {
        from: '2026-03-02',
        to: '2026-03-02',
        professionalId: 'pro-1',
      })
    })

    expect(await screen.findByText(/Nenhum atendimento de Carlos Silva em/i)).toBeInTheDocument()
  })

  it('navega entre dias e volta para hoje usando o relógio do servidor', async () => {
    renderAgenda()

    await screen.findByText(/Nenhum atendimento em/i)

    fireEvent.click(screen.getByRole('button', { name: 'Próximo dia' }))
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenLastCalledWith('est-1', {
        from: '2026-03-03',
        to: '2026-03-03',
        professionalId: null,
      })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Dia anterior' }))
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenLastCalledWith('est-1', {
        from: '2026-03-02',
        to: '2026-03-02',
        professionalId: null,
      })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Dia anterior' }))
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenLastCalledWith('est-1', {
        from: '2026-03-01',
        to: '2026-03-01',
        professionalId: null,
      })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenLastCalledWith('est-1', {
        from: '2026-03-02',
        to: '2026-03-02',
        professionalId: null,
      })
    })
  })

  it('oculta o filtro por profissional para quem só vê os próprios atendimentos', async () => {
    const professionalEstablishment = establishmentFixture({ role: 'professional' })

    renderAgenda(
      baseValue({
        establishments: [professionalEstablishment],
        currentEstablishment: professionalEstablishment,
      }),
    )

    expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Profissional')).not.toBeInTheDocument()
  })

  it('avisa quando o relógio do servidor falha e mantém a agenda utilizável', async () => {
    schedulesMock.fetchEstablishmentClock.mockRejectedValue(new Error('rpc indisponível'))

    renderAgenda()

    expect(await screen.findByText(/Horário do servidor indisponível/i)).toBeInTheDocument()
    await waitFor(() => {
      expect(appointmentsMock.listAgendaAppointments).toHaveBeenCalled()
    })
  })

  it('avisa quando os profissionais do filtro não carregam, sem bloquear a agenda', async () => {
    professionalsMock.listEstablishmentProfessionals.mockRejectedValue(new Error('falha'))
    appointmentsMock.listAgendaAppointments.mockResolvedValue([appointmentFixture()])

    renderAgenda()

    expect(
      await screen.findByText(/Não foi possível carregar os profissionais para o filtro/i),
    ).toBeInTheDocument()
    expect(await screen.findByText('Maria Souza')).toBeInTheDocument()
  })
})
