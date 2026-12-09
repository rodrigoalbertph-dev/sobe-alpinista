import http from 'node:http';
import { readFileSync } from 'node:fs';
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const USUARIO = (process.env.TIKTOK_USER || '').replace('@', '').trim(); // seu @, sem senha
const jogo = readFileSync(new URL('./index.html', import.meta.url));
const telas = new Set();
let status = USUARIO ? 'Conectando à live...' : 'Falta configurar TIKTOK_USER';

const enviar = (msg) => telas.forEach((r) => r.write(`data: ${JSON.stringify(msg)}\n\n`));
const avisar = (t) => { status = t; console.log(t); enviar({ tipo: 'status', texto: t }); };
const nome = (d) => d.user?.nickname || d.user?.uniqueId || 'Alguém';

http.createServer((req, res) => {
  if (req.url.startsWith('/eventos')) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(`data: ${JSON.stringify({ tipo: 'status', texto: status })}\n\n`);
    telas.add(res);
    req.on('close', () => telas.delete(res));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(jogo);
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
    .then(() => avisar(`Conectado à live de @${USUARIO}`))
    .catch((e) => tentarDepois(`Sem conexão com @${USUARIO}: ${e?.name || ''} ${e?.message || e?.info || ''} ${e?.exception?.message || ''}`.slice(0, 220)));

  live.on(WebcastEvent.CHAT, (d) => enviar({ tipo: 'comentario', nome: nome(d), texto: d.comment }));
  live.on(WebcastEvent.LIKE, (d) => enviar({ tipo: 'curtida', nome: nome(d), qtd: d.likeCount || 1 }));
  live.on(WebcastEvent.GIFT, (d) => {
    const g = d.giftDetails || {};
    if (g.giftType === 1 && !d.repeatEnd) return; // espera terminar a sequência
    console.log('Presente:', g.giftName, g.diamondCount);
    enviar({ tipo: 'presente', nome: nome(d), presente: g.giftName || '', valor: g.diamondCount || 0, qtd: d.repeatCount || 1 });
  });
  live.on('disconnected', () => tentarDepois('A live desconectou'));
  live.on('error', (e) => console.log('Erro:', e?.info || e?.message || e));
  conectar();
}
