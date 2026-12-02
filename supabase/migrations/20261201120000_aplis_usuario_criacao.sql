/*
  # Usuários — rastro da criação de usuário no apLIS pelo "Novo Usuário"

  O modal "Novo Usuário" pode criar também o usuário do apLIS (site do apLIS,
  `usuario-ajax.php?f=salvar`), copiando grupos, funcionalidades, setores e horário
  de um usuário-modelo. O log do apLIS registra o usuário de serviço (APLIS_USUARIO),
  não o operador: esta tabela é o rastro de quem criou o quê, e a TRAVA de "uma
  tentativa por login".

  Uma linha por tentativa. `resultado`:
    PENDENTE       gravada ANTES de falar com o site; sem desfecho = a função caiu no meio
    CRIADO         o site confirmou (id em `id_usuario_aplis`)
    RECUSADO_SITE  o site disse não: nada foi criado
    INCERTO        o pedido saiu e a resposta se perdeu: conferir no apLIS antes de tentar de novo
    NAO_ENVIADO    o login no site falhou antes de enviar: nada saiu

  O índice único parcial abaixo é a trava: enquanto houver uma linha PENDENTE, CRIADO
  ou INCERTO para o login, o INSERT de outra tentativa viola o índice (23505). Vale
  entre instâncias serverless; RECUSADO_SITE e NAO_ENVIADO liberam o login. Um PENDENTE
  órfão bloqueia (lado seguro): quem confere no apLIS acerta a linha à mão.

  A senha inicial NUNCA é gravada. Só o servidor (service role) escreve; lê quem tem
  `canManageUsers`.
*/

CREATE TABLE IF NOT EXISTS public.aplis_usuario_criacao (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  login_aplis text NOT NULL,
  modelo_login text NOT NULL,
  id_modelo integer NOT NULL,
  resultado text NOT NULL CHECK (resultado IN ('PENDENTE', 'CRIADO', 'RECUSADO_SITE', 'INCERTO', 'NAO_ENVIADO')),
  id_usuario_aplis integer,
  grupos integer NOT NULL DEFAULT 0,
  funcionalidades integer NOT NULL DEFAULT 0,
  setores integer NOT NULL DEFAULT 0,
  mensagem text
);

CREATE UNIQUE INDEX IF NOT EXISTS aplis_usuario_criacao_login_ativo_uidx
  ON public.aplis_usuario_criacao (login_aplis)
  WHERE resultado IN ('PENDENTE', 'CRIADO', 'INCERTO');

CREATE INDEX IF NOT EXISTS aplis_usuario_criacao_created_at_idx
  ON public.aplis_usuario_criacao (created_at DESC);

ALTER TABLE public.aplis_usuario_criacao ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Ler criacao de usuario no apLIS" ON public.aplis_usuario_criacao;
CREATE POLICY "Ler criacao de usuario no apLIS"
  ON public.aplis_usuario_criacao
  FOR SELECT TO authenticated
  USING (public.current_user_has_permission('canManageUsers'));
