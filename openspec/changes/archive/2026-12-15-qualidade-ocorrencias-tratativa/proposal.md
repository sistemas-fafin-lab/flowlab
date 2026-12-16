## Why

A aba Ocorrências da Qualidade só mostra o que o apLIS sincroniza: não há onde registrar a tratativa formal (POP-QL-01), encaminhar ao supervisor do setor, colher a ciência do colaborador, documentar a resolução e fechar com as assinaturas da Qualidade e da Diretoria administrativa. Hoje isso corre fora do sistema (Drive, papel), sem prazo controlado nem prova de quem assinou o quê.

## What Changes

- Novo **registro de ocorrência** com cinco etapas e status próprio, criado pela Qualidade do zero ou a partir de uma linha sincronizada do apLIS (sem copiar o texto bruto do apLIS, que pode ter dados de paciente):
  1. Qualidade registra (fato, setor, envolvidos, motivo, classificação Baixo/Médio/Alto/Crítico com justificativa, evidências) e envia ao supervisor do departamento (responsáveis do RH).
  2. Supervisor trata (análise, conversa, orientação, treinamento) e envia para ciência, ou devolve à Qualidade com justificativa.
  3. Cada colaborador lê, escreve a manifestação (opcional) e gera o seu **Termo de ciência**, assinado no Autentique por ele e depois pelo supervisor. Recusa no Autentique ou impedimento registrado pelo supervisor também cumprem a etapa.
  4. Supervisor registra a resolução e as ações tomadas.
  5. **Registro final** (PDF) assinado no Autentique pelo supervisor, pela Qualidade e pela Diretoria (estas duas em qualquer ordem); a última assinatura conclui.
- Devolução ao supervisor na etapa 5 cancela o Registro final no Autentique e gera outro depois da nova resolução; os termos de ciência continuam valendo. Cancelamento só pela Qualidade, com justificativa, cancelando documentos pendentes no Autentique; nada é excluído.
- **Prazo**: 3 dias úteis a partir do envio da Qualidade para a tratativa, as assinaturas do termo e a resolução concluída (parametrizável em `qa_parametros`, sem feriados). Atraso é marcador, não status.
- **Integração com o Autentique** (todas as assinaturas): geração dos PDFs, envio dos documentos, webhook que avança as etapas, download do PDF assinado para bucket privado.
- Nova tela **Minhas ocorrências** (`/minhas-ocorrencias`), aberta a qualquer usuário logado, com as seções que se aplicam (Do meu setor, Para minha ciência, Aguardando a Diretoria) e contador de pendências no menu.
- Seletor **Sincronizadas do apLIS / Registros** em `/qualidade/ocorrencias` e ação **Abrir registro** na curadoria.
- Nova permissão `canAssinarOcorrenciasDiretoria` (só o cargo Administrador recebe por migração).
- Avisos de cada etapa pela central de notificações do FlowLab.
- Fora desta entrega: e-mail próprio, tarefa diária de prazo, prorrogação, feriados, importação de histórico, análise por IA e indicadores.

## Capabilities

### New Capabilities
- `ocorrencia-registro-fluxo`: registro de ocorrência, etapas e transições, devoluções, recusa, cancelamento, prazos, permissões e visibilidade por papel, linha do tempo e notificações.
- `ocorrencia-assinatura-autentique`: Termo de ciência e Registro final em PDF, envio ao Autentique, webhook de assinatura/recusa, cancelamento de documentos e guarda do PDF assinado.
- `minhas-ocorrencias`: tela aberta a qualquer usuário logado com as pendências de supervisor, colaborador e Diretoria, e o contador no menu.

### Modified Capabilities
<!-- Nenhuma: não há spec da aba Ocorrências da Qualidade em openspec/specs/. -->

## Impact

- **Banco**: migração nova com `qa_ocorrencia_registros`, `qa_ocorrencia_envolvidos`, `qa_ocorrencia_documentos` (Autentique), `qa_ocorrencia_eventos`, `qa_ocorrencia_anexos`, bucket privado, funções `SECURITY DEFINER` de transição, RLS só de leitura, parâmetros de prazo e a permissão nova. `qa_ocorrencias` não muda.
- **API**: rotas novas em `/api/qualidade/` para gerar e enviar documentos ao Autentique e para o webhook. Variáveis de ambiente novas na Vercel (token e segredo do webhook do Autentique).
- **Frontend**: `src/modules/qualidade` (OcorrenciasPage, CuradoriaDrawer, componentes de registro), `src/App.tsx` (rota), `src/components/Layout.tsx` (item e contador), `src/utils/permissions.ts` e o teste de permissões.
- **Dependências**: nenhuma nova (`jspdf` e `@supabase/supabase-js` já estão no projeto; Autentique por GraphQL via `fetch`).
- **Trabalho já feito**: o working tree tem uma primeira versão (migração testada em PGlite, camada de dados e telas) com assinatura nativa por senha + hash; ela será adaptada ao Autentique e ao prazo acordado.
- **Processo**: o POP-QL-01 precisa de revisão pela Qualidade (investigação documentada no FlowLab, não mais no Drive).
