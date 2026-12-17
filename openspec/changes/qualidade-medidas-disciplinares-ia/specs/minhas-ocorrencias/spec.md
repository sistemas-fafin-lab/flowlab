## MODIFIED Requirements

### Requirement: Seção Para minha ciência
A seção SHALL listar os registros do colaborador liberados para ciência. Na pendência, o colaborador SHALL seguir Ler, Manifestar-se (opcional) e Gerar termo e assinar, que abre o documento no Autentique. Na leitura, o colaborador SHALL ver a classificação e a medida disciplinar aplicadas a ele, antes de gerar o termo. A tela MUST NOT mostrar a sugestão da IA, a justificativa de divergência nem a classificação ou a medida de outros envolvidos. A tela SHALL explicar que assinar comprova ciência e não concordância. Registros já cumpridos SHALL aparecer no histórico com o status e o termo assinado para baixar. Registros importados MUST NOT aparecer nesta seção, porque não passam por ciência.

#### Scenario: Ler e dar ciência
- **WHEN** Fernanda abre a pendência, escreve a manifestação e clica em Gerar termo e assinar
- **THEN** o termo é gerado e o link de assinatura do Autentique é aberto

#### Scenario: Ver a própria medida
- **WHEN** Sophia abre a pendência de um registro em que recebeu Advertência escrita e Cristina recebeu Orientação verbal
- **THEN** Sophia vê "Advertência escrita" e a sua classificação, e não vê nada sobre Cristina nem a sugestão da IA
