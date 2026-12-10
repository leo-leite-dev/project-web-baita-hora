import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { NewAppointmentModal } from '../NewAppointmentModal'
import type { AvailableSlot, BookingService, ServiceProfessional } from '../../../lib/appointments'
import type { EstablishmentClient } from '../../../lib/clients'

const appointmentsMock = vi.hoisted(() => ({
  listBookingServices: vi.fn(),
  listServiceProfessionals: vi.fn(),
  listAvailableSlots: vi.fn(),
  createAppointment: vi.fn(),
}))

const clientsMock = vi.hoisted(() => ({
  listAppointmentClientOptions: vi.fn(),
  createEstablishmentClient: vi.fn(),
  updateEstablishmentClient: vi.fn(),
}))

vi.mock('../../../lib/appointments', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listBookingServices: appointmentsMock.listBookingServices,
  listServiceProfessionals: appointmentsMock.listServiceProfessionals,
  listAvailableSlots: appointmentsMock.listAvailableSlots,
  createAppointment: appointmentsMock.createAppointment,
}))

vi.mock('../../../lib/clients', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listAppointmentClientOptions: clientsMock.listAppointmentClientOptions,
  createEstablishmentClient: clientsMock.createEstablishmentClient,
  updateEstablishmentClient: clientsMock.updateEstablishmentClient,
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: {},
}))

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

function serviceFixture(overrides: Partial<BookingService> = {}): BookingService {
  return {
    id: 'svc-1',
    name: 'Corte Masculino',
    description: null,
    category: 'cabelo',
    duration_minutes: 30,
    price_cents: 5000,
    ...overrides,
  }
}

function professionalFixture(
  overrides: Partial<ServiceProfessional> = {},
): ServiceProfessional {
  return {
    professional_id: 'pro-1',
    member_id: 'mem-1',
    full_name: 'Carlos Silva',
    ...overrides,
  }
}

function slotFixture(overrides: Partial<AvailableSlot> = {}): AvailableSlot {
  return {
    professional_id: 'pro-1',
    member_id: 'mem-1',
    professional_name: 'Carlos Silva',
    starts_at: '2026-03-02T12:00:00Z',
    ends_at: '2026-03-02T12:30:00Z',
    ...overrides,
  }
}

function renderModal(overrides: Partial<Parameters<typeof NewAppointmentModal>[0]> = {}) {
  const onClose = vi.fn()
  const onCreated = vi.fn()

  render(
    <NewAppointmentModal
      isOpen
      establishmentId="est-1"
      timezone="America/Sao_Paulo"
      nowAt={null}
      initialDate="2026-03-02"
      onClose={onClose}
      onCreated={onCreated}
      {...overrides}
    />,
  )

  return { onClose, onCreated }
}

async function selectClientAndService() {
  await screen.findByRole('option', { name: /Maria Souza/ })
  fireEvent.change(screen.getByLabelText('Cliente'), { target: { value: 'client-1' } })
  fireEvent.change(screen.getByLabelText('Serviço'), { target: { value: 'svc-1' } })
}

describe('NewAppointmentModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clientsMock.listAppointmentClientOptions.mockResolvedValue([clientFixture()])
    clientsMock.updateEstablishmentClient.mockResolvedValue(clientFixture())
    appointmentsMock.listBookingServices.mockResolvedValue([serviceFixture()])
    appointmentsMock.listServiceProfessionals.mockResolvedValue([professionalFixture()])
    appointmentsMock.listAvailableSlots.mockResolvedValue([slotFixture()])
    appointmentsMock.createAppointment.mockResolvedValue({ id: 'appt-new' })
  })

  it('cria o atendimento com cliente existente, serviço e horário livre', async () => {
    const { onCreated } = renderModal()

    await selectClientAndService()

    fireEvent.click(await screen.findByRole('button', { name: /09:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    await waitFor(() => {
      expect(appointmentsMock.createAppointment).toHaveBeenCalledWith('est-1', {
        clientId: 'client-1',
        serviceId: 'svc-1',
        professionalId: 'pro-1',
        startsAt: '2026-03-02T12:00:00Z',
        notes: '',
      })
    })

    expect(onCreated).toHaveBeenCalledWith('Atendimento criado com sucesso.')
    expect(clientsMock.createEstablishmentClient).not.toHaveBeenCalled()
  })

  it('cadastra um cliente fictício e usa o id retornado', async () => {
    clientsMock.listAppointmentClientOptions.mockResolvedValue([])
    clientsMock.createEstablishmentClient.mockResolvedValue(
      clientFixture({ id: 'client-new', full_name: 'João Lima' }),
    )

    const { onCreated } = renderModal()

    const nameInput = await screen.findByLabelText(/Nome do cliente/)
    fireEvent.change(nameInput, { target: { value: 'João Lima' } })
    fireEvent.change(screen.getByLabelText(/Telefone/), { target: { value: '11988887777' } })
    fireEvent.change(screen.getByLabelText('Serviço'), { target: { value: 'svc-1' } })

    fireEvent.click(await screen.findByRole('button', { name: /09:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    await waitFor(() => {
      expect(clientsMock.createEstablishmentClient).toHaveBeenCalledWith('est-1', {
        fullName: 'João Lima',
        phone: '11988887777',
        whatsapp: false,
        notes: '',
      })
    })

    expect(appointmentsMock.createAppointment).toHaveBeenCalledWith(
      'est-1',
      expect.objectContaining({ clientId: 'client-new' }),
    )
    expect(onCreated).toHaveBeenCalled()
  })

  it('não duplica o cliente novo quando a criação do atendimento é repetida', async () => {
    clientsMock.listAppointmentClientOptions.mockResolvedValue([])
    clientsMock.createEstablishmentClient.mockResolvedValue(
      clientFixture({
        id: 'client-new',
        full_name: 'João Lima',
        phone: '11988887777',
        whatsapp: false,
      }),
    )
    appointmentsMock.createAppointment
      .mockRejectedValueOnce(new Error('Horario indisponivel para o profissional selecionado'))
      .mockResolvedValueOnce({ id: 'appt-new' })

    const { onCreated } = renderModal()

    fireEvent.change(await screen.findByLabelText(/Nome do cliente/), {
      target: { value: 'João Lima' },
    })
    fireEvent.change(screen.getByLabelText(/Telefone/), { target: { value: '11988887777' } })
    fireEvent.change(screen.getByLabelText('Serviço'), { target: { value: 'svc-1' } })

    fireEvent.click(await screen.findByRole('button', { name: /09:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    expect(await screen.findByText(/escolha outro horário/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(clientsMock.createEstablishmentClient).toHaveBeenCalledTimes(1)
    expect(clientsMock.updateEstablishmentClient).not.toHaveBeenCalled()
    expect(appointmentsMock.createAppointment).toHaveBeenCalledTimes(2)
  })

  it('atualiza o cliente salvo quando os dados mudam antes da nova tentativa', async () => {
    clientsMock.listAppointmentClientOptions.mockResolvedValue([])
    clientsMock.createEstablishmentClient.mockResolvedValue(
      clientFixture({ id: 'client-new', full_name: 'João Lima', phone: '11988887777' }),
    )
    clientsMock.updateEstablishmentClient.mockResolvedValue(
      clientFixture({ id: 'client-new', full_name: 'João Lima Silva', phone: '11999990000' }),
    )
    appointmentsMock.createAppointment
      .mockRejectedValueOnce(new Error('Horario indisponivel para o profissional selecionado'))
      .mockResolvedValueOnce({ id: 'appt-new' })

    const { onCreated } = renderModal()

    fireEvent.change(await screen.findByLabelText(/Nome do cliente/), {
      target: { value: 'João Lima' },
    })
    fireEvent.change(screen.getByLabelText(/Telefone/), { target: { value: '11988887777' } })
    fireEvent.change(screen.getByLabelText('Serviço'), { target: { value: 'svc-1' } })

    fireEvent.click(await screen.findByRole('button', { name: /09:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    expect(await screen.findByText(/escolha outro horário/i)).toBeInTheDocument()
    expect(await screen.findByText(/Cliente já salvo/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Nome do cliente/), {
      target: { value: 'João Lima Silva' },
    })
    fireEvent.change(screen.getByLabelText(/Telefone/), { target: { value: '11999990000' } })

    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    await waitFor(() => {
      expect(clientsMock.updateEstablishmentClient).toHaveBeenCalledWith('client-new', {
        fullName: 'João Lima Silva',
        phone: '11999990000',
        whatsapp: false,
        notes: '',
      })
    })

    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(clientsMock.createEstablishmentClient).toHaveBeenCalledTimes(1)
    expect(appointmentsMock.createAppointment).toHaveBeenLastCalledWith(
      'est-1',
      expect.objectContaining({ clientId: 'client-new' }),
    )
  })

  it('valida cliente, serviço e horário antes de enviar', async () => {
    renderModal()

    await screen.findByRole('option', { name: /Maria Souza/ })
    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    expect(await screen.findByText('Selecione um cliente.')).toBeInTheDocument()
    expect(screen.getByText('Selecione um serviço.')).toBeInTheDocument()
    expect(screen.getByText('Selecione um horário disponível.')).toBeInTheDocument()
    expect(appointmentsMock.createAppointment).not.toHaveBeenCalled()
  })

  it('mostra o erro do banco quando a criação falha', async () => {
    appointmentsMock.createAppointment.mockRejectedValue({
      message: 'Horario indisponivel para o profissional selecionado',
      details: 'Detalhe interno fictício',
    })

    renderModal()

    await selectClientAndService()
    fireEvent.click(await screen.findByRole('button', { name: /09:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar atendimento' }))

    expect(
      await screen.findByText(/escolha outro horário/i),
    ).toBeInTheDocument()
    expect(screen.queryByText('Detalhe interno fictício')).not.toBeInTheDocument()
  })

  it('mostra estado vazio quando não há horários livres', async () => {
    appointmentsMock.listAvailableSlots.mockResolvedValue([])

    renderModal()

    await selectClientAndService()

    expect(
      await screen.findByText(/Nenhum horário livre nesta data/i),
    ).toBeInTheDocument()
  })

  it('esconde horários que já passaram usando o relógio do servidor', async () => {
    appointmentsMock.listAvailableSlots.mockResolvedValue([
      slotFixture({ starts_at: '2026-03-02T12:00:00Z', ends_at: '2026-03-02T12:30:00Z' }),
      slotFixture({ starts_at: '2026-03-02T13:00:00Z', ends_at: '2026-03-02T13:30:00Z' }),
    ])

    renderModal({ nowAt: '2026-03-02T12:15:00Z' })

    await selectClientAndService()

    expect(await screen.findByRole('button', { name: /10:00/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /09:00/ })).not.toBeInTheDocument()
  })

  it('avisa quando o catálogo de serviços não carrega', async () => {
    appointmentsMock.listBookingServices.mockRejectedValue(new Error('falha'))

    renderModal()

    expect(
      await screen.findByText(/Não foi possível carregar os serviços disponíveis/i),
    ).toBeInTheDocument()
  })
})
