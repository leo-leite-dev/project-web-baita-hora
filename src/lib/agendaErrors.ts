// As RPCs da agenda usam mensagens de domínio com o mesmo SQLSTATE (P0001).
// Só uma correspondência exata pode substituir a mensagem genérica da tela.
const messages = new Map([
  ['Horario indisponivel para o profissional selecionado', 'Esse horário não está mais disponível. Escolha outro horário.'],
  ['Horario do agendamento ja passou', 'Esse horário já passou. Escolha outro horário.'],
  ['Servico indisponivel para este estabelecimento', 'O serviço está indisponível neste estabelecimento.'],
  ['Profissional indisponivel para este servico', 'O profissional está indisponível para este serviço.'],
  ['Ja existe um cliente com este telefone neste estabelecimento', 'Já existe um cliente com esse telefone. Selecione o cadastro existente.'],
  ['Telefone invalido: informe DDD e numero ou DDI com +', 'Informe o telefone com DDD ou o número internacional com +.'],
  ['Nome do cliente invalido', 'Informe um nome de 2 a 120 caracteres.'],
  ['Observacoes do cliente excedem o limite', 'Use até 1.000 caracteres nas observações do cliente.'],
  ['Observacoes do agendamento excedem o limite', 'Use até 1.000 caracteres nas observações do atendimento.'],
  ['Motivo do cancelamento excede o limite', 'Use até 500 caracteres no motivo do cancelamento.'],
  ['Somente agendamentos ativos podem ser cancelados', 'Somente agendamentos ativos podem ser cancelados.'],
  ['Somente agendamentos ativos podem ser reagendados', 'Somente agendamentos ativos podem ser reagendados.'],
  ['Sem permissao para gerenciar agendamentos', 'Seu vínculo não permite gerenciar atendimentos.'],
  ['Sem permissao para gerenciar clientes', 'Seu vínculo não permite gerenciar clientes.'],
])

export function agendaErrorMessage(error: unknown, fallback: string): string {
  if (typeof error !== 'object' || error === null || !('message' in error)) return fallback
  return typeof error.message === 'string' ? messages.get(error.message) ?? fallback : fallback
}
