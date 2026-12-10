import http from 'node:http';
import { readFileSync } from 'node:fs';
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const USUARIO_FIXO = 'mente_m1lhao'; // @ do TikTok (com o número 1), sem senha. Tem prioridade sobre o Render.
const USUARIO = (USUARIO_FIXO || process.env.TIKTOK_USER || '').replace('@', '').trim();
const telas = new Set();
const ultimos = [];
const contagem = { comentario: 0, curtida: 0, presente: 0 };
let status = USUARIO ? 'Conectando à live...' : 'Falta configurar TIKTOK_USER';
let conectado = false;

// Se o TikTok não informar as moedas, usamos este valor estimado pelo nome do presente.
const TABELA = { rose: 1, rosa: 1, tiktok: 1, 'heart me': 1, 'finger heart': 5, doughnut: 30, donut: 30, 'hand heart': 100, corgi: 299, lion: 29999, universe: 34999 };
function moedas(d) {
  const g = d.giftDetails || {};
  const v = Number(g.diamondCount ?? g.diamond_count ?? d.diamondCount ?? d.gift?.diamondCount);
  if (Number.isFinite(v) && v > 0) return { valor: v, fonte: 'tiktok' };
  const t = TABELA[(g.giftName || '').toLowerCase()];
  return t ? { valor: t, fonte: 'tabela' } : { valor: 0, fonte: 'desconhecido' };
}

const enviar = (msg) => {
  if (msg.tipo !== 'ping') {
    ultimos.unshift({ hora: new Date().toISOString(), ...msg });
    ultimos.length = Math.min(ultimos.length, 15);
    if (contagem[msg.tipo] !== undefined) contagem[msg.tipo]++;
  }
  telas.forEach((r) => r.write(`data: ${JSON.stringify(msg)}\n\n`));
};
const avisar = (t, ok = false) => { status = t; conectado = ok; console.log(t); enviar({ tipo: 'status', texto: t }); };
const nome = (d) => d.user?.nickname || d.user?.uniqueId || 'Alguém';

http.createServer((req, res) => {
  if (req.url.startsWith('/eventos')) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(`data: ${JSON.stringify({ tipo: 'status', texto: status })}\n\n`);
    telas.add(res);
    req.on('close', () => telas.delete(res));
    return;
  }
  if (req.url.startsWith('/status')) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ usuario: USUARIO, conectado, status, recebido: contagem, ultimos }, null, 2));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(readFileSync(new URL('./index.html', import.meta.url)));
}).listen(process.env.PORT || 3000);
setInterval(() => enviar({ tipo: 'ping' }), 20000);

if (USUARIO) {
  const live = new TikTokLiveConnection(USUARIO, process.env.SIGN_API_KEY ? { signApiKey: process.env.SIGN_API_KEY } : {});
  let esperando = false;
  const tentarDepois = (t) => {
    avisar(t);
    if (esperando) return;
    esperando = true;
    setTimeout(() => { esperando = false; conectar(); }, 30000);
  };
  const conectar = () => live.connect()
    .then(() => avisar(`Conectado à live de @${USUARIO}`, true))
    .catch((e) => tentarDepois(`Sem conexão com @${USUARIO}: ${e?.name || ''} ${e?.message || e?.info || ''} ${e?.exception?.message || ''}`.slice(0, 220)));

  let vistoChat = false;
  const textoDe = (d) => {
    const v = d.comment ?? d.content ?? d.text ?? d.message;
    if (typeof v === 'string') return v;
    for (const [k, x] of Object.entries(d)) if (typeof x === 'string' && !/id|url|label|type|name/i.test(k)) return x;
    return '';
  };
  live.on(WebcastEvent.CHAT, (d) => {
    if (!vistoChat) { vistoChat = true; console.log('Comentário bruto:', Object.keys(d).join(','), JSON.stringify(d).slice(0, 300)); }
    enviar({ tipo: 'comentario', nome: nome(d), texto: textoDe(d) });
  });
  live.on(WebcastEvent.LIKE, (d) => enviar({ tipo: 'curtida', nome: nome(d), qtd: d.likeCount || 1 }));
  live.on(WebcastEvent.GIFT, (d) => {
    const g = d.giftDetails || {};
    if (g.giftType === 1 && !d.repeatEnd) return; // espera terminar a sequência
    const { valor, fonte } = moedas(d);
    console.log('Presente:', g.giftName, 'moedas:', valor, `(${fonte})`, JSON.stringify(g).slice(0, 300));
    enviar({ tipo: 'presente', nome: nome(d), presente: g.giftName || '', valor, fonte, qtd: d.repeatCount || 1 });
  });
  live.on('disconnected', () => tentarDepois('A live desconectou'));
  live.on('error', (e) => console.log('Erro:', e?.info || e?.message || e));
  conectar();
}
