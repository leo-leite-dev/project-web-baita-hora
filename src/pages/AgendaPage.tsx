import { useEffect, useMemo, useRef, useState } from 'react'

import { DashboardLayout } from '../components/dashboard/DashboardLayout'
import { CalendarIcon, ClockIcon, SparkIcon } from '../components/dashboard/icons'
import { NewAppointmentModal } from '../components/agenda/NewAppointmentModal'
import { CancelAppointmentModal } from '../components/agenda/CancelAppointmentModal'
import { RescheduleAppointmentModal } from '../components/agenda/RescheduleAppointmentModal'
import { useActiveEstablishment } from '../hooks/useActiveEstablishment'
import {
  appointmentStatusLabel,
  formatAgendaDate,
  formatAppointmentRange,
  formatAppointmentTime,
  isActiveAppointmentStatus,
  isAgendaPermissionError,
  isAgendaUnavailableError,
  listAgendaAppointments,
  shiftDate,
  todayLocalDate,
  type AgendaAppointment,
} from '../lib/appointments'
import {
  listEstablishmentProfessionals,
  type EstablishmentProfessional,
} from '../lib/professionals'
import { fetchEstablishmentClock, type EstablishmentClock } from '../lib/schedules'
import { formatBRL } from '../lib/services'

const LOAD_ERROR_MESSAGE = 'Não foi possível carregar a agenda. Tente novamente.'
const UNAVAILABLE_MESSAGE =
  'A agenda não está disponível neste ambiente: a estrutura de agendamentos ainda não foi aplicada ao banco.'
const PERMISSION_MESSAGE =
  'Seu vínculo não tem permissão para consultar a agenda deste estabelecimento.'

/** Status 'scheduled'/'confirmed' ocupam o horário; os demais são histórico. */
function statusTone(status: string): string {
  return isActiveAppointmentStatus(status)
    ? 'service-item__status--active'
    : 'service-item__status--inactive'
}

export function AgendaPage() {
  const establishment = useActiveEstablishment()

  // Profissional enxerga apenas os próprios atendimentos (escopo aplicado
  // pela RPC). Para os demais cargos o filtro por profissional faz sentido.
  const canFilterByProfessional = establishment?.role !== 'professional'

  const [selectedDate, setSelectedDate] = useState(todayLocalDate)
  const [professionalFilter, setProfessionalFilter] = useState('')
  const [appointments, setAppointments] = useState<AgendaAppointment[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isUnavailable, setIsUnavailable] = useState(false)
  const [isPermissionDenied, setIsPermissionDenied] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  const [isNewAppointmentOpen, setIsNewAppointmentOpen] = useState(false)
  const [reschedulingAppointment, setReschedulingAppointment] =
    useState<AgendaAppointment | null>(null)
  const [cancellingAppointment, setCancellingAppointment] =
    useState<AgendaAppointment | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [professionals, setProfessionals] = useState<EstablishmentProfessional[]>([])
  const [professionalsError, setProfessionalsError] = useState<string | null>(null)

  const [clock, setClock] = useState<EstablishmentClock | null>(null)
  const [clockError, setClockError] = useState(false)
  const [isClockResolved, setIsClockResolved] = useState(false)

  // Uma data escolhida pelo usuário não é sobrescrita quando o relógio do
  // servidor responde atrasado.
  const hasPickedDate = useRef(false)

  useEffect(() => {
    if (!establishment) return

    let isMounted = true
    hasPickedDate.current = false
    setClock(null)
    setClockError(false)
    setIsClockResolved(false)

    void fetchEstablishmentClock(establishment.id)
      .then((value) => {
        if (!isMounted) return
        setClock(value)
        if (!hasPickedDate.current) setSelectedDate(value.local_date)
      })
      .catch(() => {
        if (isMounted) setClockError(true)
      })
      .finally(() => {
        if (isMounted) setIsClockResolved(true)
      })

    return () => {
      isMounted = false
    }
  }, [establishment])

  useEffect(() => {
    if (!establishment) return

    let isMounted = true
    setProfessionalFilter('')
    setProfessionalsError(null)

    void listEstablishmentProfessionals(establishment.id)
      .then((data) => {
        if (isMounted) setProfessionals(data)
      })
      .catch(() => {
        if (!isMounted) return
        setProfessionals([])
        setProfessionalsError(
          'Não foi possível carregar os profissionais para o filtro. A agenda continua disponível.',
        )
      })

    return () => {
      isMounted = false
    }
  }, [establishment])

  useEffect(() => {
    if (!establishment || !isClockResolved) return

    let isMounted = true
    setIsLoading(true)
    setLoadError(null)
    setIsUnavailable(false)
    setIsPermissionDenied(false)

    void listAgendaAppointments(establishment.id, {
      from: selectedDate,
      to: selectedDate,
      professionalId: professionalFilter || null,
    })
      .then((data) => {
        if (isMounted) setAppointments(data)
      })
      .catch((error) => {
        if (!isMounted) return
        setAppointments([])
        if (isAgendaUnavailableError(error)) {
          setIsUnavailable(true)
          setLoadError(UNAVAILABLE_MESSAGE)
        } else if (isAgendaPermissionError(error)) {
          setIsPermissionDenied(true)
          setLoadError(PERMISSION_MESSAGE)
        } else {
          setLoadError(LOAD_ERROR_MESSAGE)
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [establishment, isClockResolved, selectedDate, professionalFilter, reloadToken])

  const activeCount = useMemo(
    () => appointments.filter((appointment) => isActiveAppointmentStatus(appointment.status)).length,
    [appointments],
  )

  const selectedProfessionalName = useMemo(() => {
    if (!professionalFilter) return null
    return (
      professionals.find((professional) => professional.id === professionalFilter)?.full_name ??
      null
    )
  }, [professionalFilter, professionals])

  const pickDate = (date: string) => {
    hasPickedDate.current = true
    setSelectedDate(date)
  }

  const goToToday = () => {
    pickDate(clock?.local_date ?? todayLocalDate())
  }

  return (
    <DashboardLayout>
      <section className="dash-welcome">
        <p className="dash-welcome__eyebrow">
          <SparkIcon className="dash-welcome__eyebrow-icon" />
          {establishment?.name ?? 'Estabelecimento'}
        </p>
        <h1 className="dash-welcome__title">Agenda</h1>
        <p className="dash-welcome__subtitle">
          Visão diária dos atendimentos, com filtro por profissional. Nesta etapa a agenda é
          somente de consulta.
        </p>
      </section>

      {professionalsError && (
        <div className="dash-alert dash-alert--error" role="alert">
          {professionalsError}
        </div>
      )}

      {clockError && (
        <div className="dash-alert dash-alert--info" role="status">
          Horário do servidor indisponível; a data inicial usa o relógio do navegador.
        </div>
      )}

      {feedback && (
        <div className="dash-alert dash-alert--success" role="status">
          {feedback}
          <button
            type="button"
            className="dash-alert__dismiss"
            onClick={() => setFeedback(null)}
            aria-label="Dispensar mensagem"
          >
            Fechar
          </button>
        </div>
      )}

      <section className="dash-card dash-toolbar" aria-label="Filtros da agenda">
        <div className="dash-toolbar__filters">
          <div className="dash-toolbar__field">
            <label htmlFor="agenda-date">Data</label>
            <input
              id="agenda-date"
              type="date"
              value={selectedDate}
              onChange={(event) => {
                if (!event.target.value) return
                pickDate(event.target.value)
              }}
            />
          </div>

          {canFilterByProfessional && (
            <div className="dash-toolbar__field">
              <label htmlFor="agenda-professional">Profissional</label>
              <select
                id="agenda-professional"
                value={professionalFilter}
                onChange={(event) => setProfessionalFilter(event.target.value)}
              >
                <option value="">Todos os profissionais</option>
                {professionals.map((professional) => (
                  <option key={professional.id} value={professional.id}>
                    {professional.full_name ?? 'Profissional'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="agenda-toolbar__actions">
          <div className="agenda-day-nav" role="group" aria-label="Navegação do dia">
            <button
              type="button"
              className="button button--secondary"
              onClick={() => pickDate(shiftDate(selectedDate, -1))}
            >
              Dia anterior
            </button>
            <button type="button" className="button button--secondary" onClick={goToToday}>
              Hoje
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => pickDate(shiftDate(selectedDate, 1))}
            >
              Próximo dia
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setReloadToken((value) => value + 1)}
              disabled={isLoading}
            >
              Atualizar
            </button>
          </div>

          <button
            type="button"
            className="button button--primary"
            onClick={() => {
              setFeedback(null)
              setIsNewAppointmentOpen(true)
            }}
            disabled={!establishment}
          >
            Novo atendimento
          </button>
        </div>
      </section>

      <section className="dash-card" aria-label="Atendimentos do dia">
        <header className="dash-list-head">
          <p className="dash-list-head__summary">
            {isLoading
              ? 'Carregando atendimentos...'
              : loadError
                ? 'Não foi possível listar os atendimentos.'
                : appointments.length === 0
                  ? 'Nenhum atendimento neste dia.'
                  : `${appointments.length} atendimento(s) • ${activeCount} ativo(s)`}
          </p>
          <p className="dash-card__subtitle">
            {formatAgendaDate(selectedDate)}
            {clock ? ` • fuso ${clock.timezone}` : ''}
          </p>
        </header>

        {isLoading ? (
          <div className="dash-list-state" role="status">
            <div className="auth-card__spinner" aria-label="Carregando" />
            <p>Carregando a agenda do dia...</p>
          </div>
        ) : loadError ? (
          <div className="dash-list-state" role="alert">
            <p>{loadError}</p>
            {!isUnavailable && !isPermissionDenied && (
              <button
                type="button"
                className="button button--secondary"
                onClick={() => setReloadToken((value) => value + 1)}
              >
                Tentar novamente
              </button>
            )}
          </div>
        ) : appointments.length === 0 ? (
          <div className="dash-list-state">
            <CalendarIcon width={28} height={28} />
            <p>
              {professionalFilter
                ? selectedProfessionalName
                  ? `Nenhum atendimento de ${selectedProfessionalName} em ${formatAgendaDate(selectedDate)}.`
                  : `Nenhum atendimento para os filtros selecionados em ${formatAgendaDate(selectedDate)}.`
                : `Nenhum atendimento em ${formatAgendaDate(selectedDate)}.`}
            </p>
            <p>Os atendimentos aparecerão aqui quando forem agendados.</p>
          </div>
        ) : (
          <ul className="service-list">
            {appointments.map((appointment) => (
              <li className="service-item agenda-item" key={appointment.id}>
                <time className="agenda-item__time" dateTime={appointment.starts_at}>
                  {formatAppointmentTime(appointment.starts_at, clock?.timezone)}
                </time>

                <div className="service-item__main">
                  <div className="service-item__title-row">
                    <h2 className="service-item__name">{appointment.client_name}</h2>
                    <span className={`service-item__status ${statusTone(appointment.status)}`}>
                      {appointmentStatusLabel(appointment.status)}
                    </span>
                  </div>

                  <div className="service-item__meta">
                    <span className="service-item__badge">{appointment.service_name}</span>
                    <span className="service-item__meta-item">
                      {appointment.professional_name}
                    </span>
                    <span className="service-item__meta-item">
                      <ClockIcon width={14} height={14} />
                      {formatAppointmentRange(
                        appointment.starts_at,
                        appointment.ends_at,
                        clock?.timezone,
                      )}{' '}
                      • {appointment.duration_minutes} min
                    </span>
                  </div>
                </div>

                <div className="service-item__side">
                  <span className="service-item__price">
                    {formatBRL(appointment.price_cents)}
                  </span>

                  {isActiveAppointmentStatus(appointment.status) && (
                    <div className="service-item__actions">
                      <button
                        type="button"
                        className="button button--secondary service-item__action"
                        onClick={() => {
                          setFeedback(null)
                          setReschedulingAppointment(appointment)
                        }}
                      >
                        Reagendar
                      </button>
                      <button
                        type="button"
                        className="button button--secondary service-item__action"
                        onClick={() => {
                          setFeedback(null)
                          setCancellingAppointment(appointment)
                        }}
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {establishment && (
        <NewAppointmentModal
          key={`${selectedDate}-${isNewAppointmentOpen ? 'open' : 'closed'}`}
          isOpen={isNewAppointmentOpen}
          establishmentId={establishment.id}
          timezone={clock?.timezone ?? null}
          nowAt={clock?.now_at ?? null}
          initialDate={selectedDate}
          onClose={() => setIsNewAppointmentOpen(false)}
          onCreated={(message) => {
            setIsNewAppointmentOpen(false)
            setFeedback(message)
            setReloadToken((value) => value + 1)
          }}
        />
      )}

      {establishment && cancellingAppointment && (
        <CancelAppointmentModal
          appointment={cancellingAppointment}
          timezone={clock?.timezone ?? null}
          onClose={() => setCancellingAppointment(null)}
          onCancelled={(message) => {
            setCancellingAppointment(null)
            setFeedback(message)
            setReloadToken((value) => value + 1)
          }}
        />
      )}

      {establishment && reschedulingAppointment && (
        <RescheduleAppointmentModal
          appointment={reschedulingAppointment}
          establishmentId={establishment.id}
          timezone={clock?.timezone ?? null}
          nowAt={clock?.now_at ?? null}
          onClose={() => setReschedulingAppointment(null)}
          onRescheduled={(message) => {
            setReschedulingAppointment(null)
            setFeedback(message)
            setReloadToken((value) => value + 1)
          }}
        />
      )}
    </DashboardLayout>
  )
}
