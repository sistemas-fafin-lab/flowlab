// As telas são carregadas sob demanda (App.tsx). Depois de um deploy, uma aba
// aberta antes dele pede o arquivo de uma tela com o nome antigo, que não existe
// mais, e sem tratamento a aplicação inteira some (tela branca). O Vite avisa com
// o evento `vite:preloadError`; recarregar a página traz o index.html novo.

const CHAVE = 'flowlab:recarga-apos-deploy';
/** Dentro deste intervalo uma segunda falha não é de deploy: deixa o erro aparecer. */
const INTERVALO_MINIMO_MS = 10_000;

export function deveRecarregarAposFalhaDeCarga(agora: number, ultimaRecarga: string | null): boolean {
  const ultima = Number(ultimaRecarga);
  if (!ultimaRecarga || !Number.isFinite(ultima)) return true;
  return agora - ultima >= INTERVALO_MINIMO_MS;
}

export function instalarRecargaAposDeploy(): void {
  window.addEventListener('vite:preloadError', (evento) => {
    const agora = Date.now();
    if (!deveRecarregarAposFalhaDeCarga(agora, sessionStorage.getItem(CHAVE))) return;
    sessionStorage.setItem(CHAVE, String(agora));
    evento.preventDefault();
    window.location.reload();
  });
}
