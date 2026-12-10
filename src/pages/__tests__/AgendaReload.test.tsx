import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import App from '../../App'
import * as appointments from '../../lib/appointments'
import * as professionals from '../../lib/professionals'
import * as schedules from '../../lib/schedules'
import * as team from '../../lib/team'

type Session = { user: { id: string } } | null
const auth = vi.hoisted(() => ({
  getCurrentSession: vi.fn<() => Promise<Session>>(),
  onAuthStateChange: vi.fn<(
    listener: (event: string, session: Session) => void,
  ) => { unsubscribe: () => void }>(() => ({ unsubscribe: vi.fn() })),
  ensureProfile: vi.fn(),
  getUserEstablishments: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ ...auth, supabase: {} }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.history.replaceState({}, '', '/dashboard/agenda')
  vi.spyOn(team, 'getMyPendingInvitations').mockResolvedValue([])
  vi.spyOn(professionals, 'listEstablishmentProfessionals').mockResolvedValue([])
  vi.spyOn(schedules, 'fetchEstablishmentClock').mockResolvedValue({
    timezone: 'UTC', local_date: '2026-12-08', local_time: '12:00:00', now_at: '2026-12-08T12:00:00Z',
  })
  vi.spyOn(appointments, 'listAgendaAppointments').mockResolvedValue([])
})

it.each(['owner', 'professional'])('mantém a rota da Agenda na recarga: %s', async (role) => {
  const session = { user: { id: `usuario-${role}` } }
  const initialSession = deferred<Session>()
  const profile = deferred<string>()
  const establishment = { id: `salao-${role}`, name: `Salão ${role}`, role, type: 'salon' }
  const links = deferred<(typeof establishment)[]>()
  auth.getCurrentSession.mockReturnValue(initialSession.promise)
  auth.ensureProfile.mockReturnValue(profile.promise)
  auth.getUserEstablishments.mockReturnValue(links.promise)

  render(<App />)
  const notify = auth.onAuthStateChange.mock.lastCall![0]
  // As duas fontes podem responder em qualquer ordem numa recarga.
  if (role === 'professional') await act(async () => { initialSession.resolve(session) })
  await act(async () => { notify('INITIAL_SESSION', session) })
  expect(window.location.pathname).toBe('/dashboard/agenda')
  expect(screen.getByText('Carregando...')).toBeInTheDocument()
  expect(auth.getUserEstablishments).not.toHaveBeenCalled()

  await act(async () => {
    if (role === 'owner') initialSession.resolve(null)
    profile.resolve(session.user.id)
  })
  expect(auth.getUserEstablishments).toHaveBeenCalledWith(session.user.id)
  expect(auth.ensureProfile).toHaveBeenCalledTimes(1)
  expect(window.location.pathname).toBe('/dashboard/agenda')
  expect(screen.getByText('Carregando...')).toBeInTheDocument()

  await act(async () => { links.resolve([establishment]) })
  expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeInTheDocument()
  expect(window.location.pathname).toBe('/dashboard/agenda')
  expect(appointments.listAgendaAppointments).toHaveBeenCalledWith(establishment.id, expect.anything())
  expect(team.getMyPendingInvitations).not.toHaveBeenCalled()
  expect(Boolean(screen.queryByLabelText('Profissional'))).toBe(role === 'owner')
})

it('mantém a Agenda em caso de falha na leitura e permite repetir a consulta', async () => {
  auth.getCurrentSession.mockResolvedValue({ user: { id: 'usuario-fixture' } })
  auth.ensureProfile.mockResolvedValue('usuario-fixture')
  auth.getUserEstablishments.mockRejectedValueOnce(new Error('Falha fictícia')).mockResolvedValue([
    { id: 'salao-fixture', name: 'Salão fictício', type: 'salon', role: 'professional' },
  ])

  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível consultar')
  expect(window.location.pathname).toBe('/dashboard/agenda')
  expect(team.getMyPendingInvitations).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeInTheDocument()
  expect(auth.getUserEstablishments).toHaveBeenCalledTimes(2)
})

it('abre as boas-vindas após confirmar que não há vínculos nem convites', async () => {
  auth.getCurrentSession.mockResolvedValue({ user: { id: 'sem-vinculos' } })
  auth.ensureProfile.mockResolvedValue('sem-vinculos')
  auth.getUserEstablishments.mockResolvedValue([])

  render(<App />)
  expect(await screen.findByText(/você ainda não possui um estabelecimento vinculado/i)).toBeInTheDocument()
  expect(window.location.pathname).toBe('/welcome')
})

it('uma resposta anterior não conclui a carga de vínculos mais recente', async () => {
  const session = { user: { id: 'usuario-fixture' } }
  const first = deferred<[]>()
  const current = deferred<{ id: string; name: string; role: string; type: string }[]>()
  auth.getCurrentSession.mockResolvedValue(session)
  auth.ensureProfile.mockResolvedValue(session.user.id)
  auth.getUserEstablishments.mockReturnValueOnce(first.promise).mockReturnValueOnce(current.promise)

  render(<App />)
  await waitFor(() => expect(auth.getUserEstablishments).toHaveBeenCalledTimes(1))
  await act(async () => { auth.onAuthStateChange.mock.lastCall![0]('TOKEN_REFRESHED', session) })
  expect(auth.getUserEstablishments).toHaveBeenCalledTimes(2)
  await act(async () => { first.resolve([]) })
  expect(screen.getByText('Carregando...')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/dashboard/agenda')

  await act(async () => {
    current.resolve([{ id: 'salao-fixture', name: 'Salão fictício', type: 'salon', role: 'owner' }])
  })
  expect(await screen.findByRole('heading', { name: 'Agenda' })).toBeInTheDocument()
})
