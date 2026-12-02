# 01: Limpar exames duplicados (mesmo código + TUSS) em custo_exames

**Status:** needs-info

**Aguardando:** o usuário vai confirmar com quem usa o Controle de Custos (custos divergentes e nomes diferentes, ver "Decisões pendentes").

## Contexto

A importação de exames passou a atualizar o exame existente quando código e TUSS são iguais (commit `2b52bf52`). Se o sistema já tem 2+ exames com o mesmo código + TUSS, a linha da planilha é **ignorada** com aviso, para não atualizar a cópia errada. Enquanto os duplicados abaixo existirem, essas linhas sempre aparecem como "ignoradas" na importação.

Levantamento de 2026-12-02 (consulta só de leitura no Supabase): **27 grupos, 57 exames, 28 a mais** (CMVM tem 3 cópias e os outros 26 grupos têm 2).

**Origem:** todas as 57 linhas têm o mesmo `created_at` (`2026-09-03 18:49:56`), da carga inicial do Controle de Custos. Elas **não** foram criadas pelo bug antigo da importação. Já vieram duplicadas na planilha de origem.

## Restrições do banco

- `custo_fontes_pagadoras.exame_id` → `ON DELETE RESTRICT`: o banco bloqueia o delete de um exame que tem linha de fonte pagadora. É preciso repontar a linha antes de apagar.
- `custo_fontes_pagadoras_valores_exame` e `custo_fontes_pagadoras_exclusoes` → `ON DELETE CASCADE`, PK `(payor_id, exame_id)`: apagar o exame **perde** o valor personalizado ou a exclusão sem aviso. É preciso repontar antes, e dá conflito de PK se as duas cópias tiverem registro para o mesmo `payor_id`.
- Linha de fonte com `exame_id` = "linha de exame" (precedência sobre a linha geral do TUSS). Ver migration `20261001150000_custo_fontes_pagadoras_linha_por_exame.sql`.

## Grupos

Legenda das ligações: `lf` = linhas de fonte pagadora com `exame_id`, `vp` = valores personalizados, `ex` = exclusões.

### A. Fáceis: 11 grupos, 12 exames a apagar

O custo é igual e o nome é igual (só muda espaço ou maiúscula). A cópia apagada não tem nenhuma ligação.

| Código | Fica | Apagar |
|---|---|---|
| C4 | f9188302-6c43-4cd5-86eb-58becb3560c0 (lf 1) | c81fd38f-5f89-4c3d-8f38-4e2792752ca7 |
| CMVM | d6228d7a-0c74-4097-a8be-20dfd3530cfd (lf 1) | f97325cf-fc83-449b-86d9-f17e4d3a8311, ef619169-d513-47fc-bc18-0d2e663d5642 |
| FAN4 | 86dabba2-e0fb-4bb4-8acf-83c4c5bf6e29 (lf 1) | e53983c4-619d-4411-9fa5-c54268989a06 |
| FTA | bae65b90-8a26-4e21-949f-534adba24faf (lf 1) | f0350db0-4348-464b-a4f2-6720f9cc4614 |
| FTAM | d546d37a-c60c-4707-92d5-d671a3207300 (lf 1) | 9b9dde68-1584-4f7c-96eb-10ffccf4fbb0 |
| PVB19 | 7119fe13-e1b7-4dbd-adf3-783c7cc37a12 | 04bfaa5d-0725-4b9b-a98f-7b8235bcca6b |
| RUBEG | 5a92184e-c249-4e27-9039-26fbc2b8e61d (lf 1) | 75268365-8f9f-4d7d-80a2-27b8af5a4cd7 |
| RUBEM | a9a2fa70-b81a-4696-9dac-f816cfebe373 (lf 1) | ce950d71-eeb6-4905-8b5c-f9404840bcd7 |
| SHIST | 3c8b2589-f11c-4c91-bf9a-3f5b42b21a1c | 234783d7-8bdb-4fc3-9c15-88930d21fa78 |
| TOXOG | 9f7a9d19-3ae1-47b7-a9c6-7ca2638e99fc (lf 1) | 8c66223e-bb76-4575-ac20-27f4ea537ef4 |
| TRANS | 4eaa66ba-385c-45ee-ab50-7d5814021a5d | 0ff26069-9f11-437d-8754-aa95b9cee1c3 |

### B. Só uma cópia tem ligações, mas há outra diferença: 3 grupos

| Código | Cópia com ligações | Cópia sem ligações | Diferença |
|---|---|---|---|
| ACINS | 3a43e081-a0ae-449b-bfeb-4167a1a99883, R$ 48,36 (vp 1) | 706461ea-5f7f-4704-8583-f6d34a4ae203, R$ 31,31 | custo |
| HBCT | f5b4dc4d-1285-4dff-8721-12ac073f5157 "HEPATITE B – ANTI-HBC TOTAL (ANTICORPOS IGG + IGM)", R$ 19,03 (lf 2) | 86b9545e-458c-4deb-a727-f31cfed6fccc "HEPATITE B: ANTI-HBC TOTAL (ANTICORPOS IGG+IGM)", R$ 8,53 | custo e nome |
| HVAM | fe92dd82-e7aa-49d2-92d8-a08c73a34bba "HEPATITE A - HAV - IGM - PESQUISA E/OU DOSAGEM" (lf 1) | 39d9d787-22f0-4b8e-978c-56f7d929a40c "HEPATITE A - ANTI-HVA IGM" | nome |

### C. As duas cópias têm ligações: 13 grupos

Juntar exige repontar `lf`, `vp` e `ex` da cópia apagada. Antes, é preciso olhar o detalhe de cada ligação (fonte, tabela, valor) para achar conflito no mesmo `payor_id` ou duas "linhas de exame" na mesma fonte + tabela.

| Código | Cópia 1 | Cópia 2 | Observação |
|---|---|---|---|
| AGA | 28a062cb-937e-4312-9a6e-304ffe8e53d9 (lf 1) | f6b4b19e-a7a4-44b6-8ab2-c8672d55b537 (vp 1) | |
| CHAGA | ccc2de9a-939b-42ad-882d-93ac516bfbff "… CHAGAS - IGG" (lf 1) | 657c9970-6e3a-4424-9572-b1b5a698a436 "… CHAGAS" (vp 1) | nome |
| CMV | 2c59d0a1-cd95-4895-91d3-fe4d6e30ea18 (lf 1) | 5f81ac02-5893-4187-86ff-7281b17bbb11 (vp 1) | |
| DNA | eece8093-51f8-4841-bb6c-c719ba7f1e57 (lf 1) | 5ad87b61-e9a1-43b3-8090-7ce7df0b241f (vp 1) | |
| HVAG | 08fbc991-0252-42c0-b0c7-b23b624acf5e "HEPATITE A (HAV) - ANTICORPOS IGG", R$ 15,54 (lf 1) | b7f2999f-b2cc-4f5a-aae2-59341b67f470 "HEPATITE A - HAV - IGG - PESQUISA E/OU DOSAGEM", R$ 13,56 (lf 1) | custo e nome |
| IGA | e5d2ba67-92ca-4ba1-998c-4428818c547d "IMUNOGLOBULINAS IgA" (lf 1) | a9dcc297-533f-43b1-9d80-2c90c99448af "IMUNOGLOBULINA A (IGA)" (lf 1) | nome |
| INSUL | b23fc740-0d32-4680-bbbf-345f646d310e "INSULINA" (lf 1) | 08b651a8-334f-405f-9188-0aec438a22db "INSULINA BASAL" (lf 2) | nome: são o mesmo exame? |
| MIO | 39a93289-c368-445b-a042-9662c765f076 "MIOGLOBINA" (vp 1) | 9e2d99c0-2d5c-4976-9c59-d911e73a9219 "MIOGLOBINA, SORO" (ex 1) | nome; vp numa cópia e ex na outra |
| PCHA | ee12628c-a175-4e44-949e-b2ef00fdf890, R$ 1.320,55 (lf 1) | 918586dd-441c-48a2-942f-f32b8481fd0a, R$ 2.299,00 (lf 1, vp 1) | custo |
| PCR | 4616ca38-0706-4c74-8837-d39d32d0fc02 (lf 1) | 00eddc8a-9efd-45fc-9044-6e83d26755d1 (lf 1, ex 1) | |
| RENIN | 18d97157-4c86-4950-a231-725a2f0b5251 (lf 1) | 4b099b5c-69cd-4f62-8772-2eb9d6225278 (lf 1, vp 1, ex 1) | |
| SODIO | 8f314556-1dc9-4b32-b5d7-52547fe57fd9 (lf 1, ex 1) | 4a73ec35-6d93-4137-b4a1-389c5f6d0438 (lf 1) | |
| VDRL | a294ccaf-a32b-462e-817a-23d6aed64efb (lf 1) | a4b54d37-b1ce-4820-9b5d-c5f5222ead24 (lf 1, ex 1) | |

## Decisões pendentes (com o usuário do Controle de Custos)

1. Custo que fica em ACINS (48,36 × 31,31), HBCT (8,53 × 19,03), HVAG (15,54 × 13,56) e PCHA (1.320,55 × 2.299,00).
2. Se as cópias de nome diferente são o mesmo exame e devem virar um só: CHAGA, HBCT, HVAG, HVAM, IGA, INSUL ("INSULINA" × "INSULINA BASAL"), MIO.
3. Qual nome fica nos grupos que forem unidos.

## Plano proposto

1. **Etapa 1:** migration que apaga só as 12 cópias do grupo A, por id e dentro de uma transação. Não precisa de decisão; dá para fazer já.
2. **Etapa 2:** consulta de leitura com o detalhe de cada ligação dos grupos B e C. Revisar exame por exame com o usuário e depois fazer a migration que reponta `lf`/`vp`/`ex` e apaga as cópias.
3. **Etapa 3:** índice único em `(upper(trim(codigo)), trim(tuss))` onde os dois estão preenchidos, para que nem a importação nem o cadastro manual criem duplicados de novo. Só pode ser criado depois das etapas 1 e 2. O "TUSS compartilhado" (vários exames no mesmo TUSS com **códigos diferentes**) continua permitido.

- [ ] Decisões pendentes respondidas
- [ ] Etapa 1: apagar as 12 cópias sem ligação
- [ ] Etapa 2: juntar os 16 grupos restantes
- [ ] Etapa 3: índice único código + TUSS

## Comments
