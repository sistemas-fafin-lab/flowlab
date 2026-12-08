/*
  Situação de Guias: destino escolhido da tarefa do apLIS.

  A tarefa de Não recebido/Devolvido vai, por padrão, para quem admitiu a requisição (login do
  apLIS gravado na guia); sem esse registro, para o setor 2 (Admissão). Quem confere pode
  mandá-la ao setor 2 (Admissão), ao setor 24 (Atendimento) ou a outra pessoa. O setor 37
  (Protocolo/Recebimento de Requisições Autorizadas) deixou de ser destino em 08/12/2026.
  O destino pedido fica no rastro, para o "Tentar de novo" repetir o mesmo:
    {"codSetor": 2, "nome": "..."} | {"idDestinatario": 251, "nome": "..."} | {"loginAplis": "x", "nome": "..."}
  NULL (linhas antigas) ou setor 37 = o padrão da guia.
*/

ALTER TABLE public.guia_tarefas_aplis ADD COLUMN IF NOT EXISTS destino jsonb;

COMMENT ON COLUMN public.guia_tarefas_aplis.destino IS
  'Destino pedido da tarefa (criar): codSetor, idDestinatario ou loginAplis, com nome. NULL ou setor 37 = padrão da guia (quem admitiu; sem login, setor Admissão).';
