// A pretend web app for trying the page: node product/tests/mock-server.js robotics 8079
const http = require('http'), { world } = require('./fake-google'), events = require('./events');
const g = world({ loud: true }); g.event(events[process.argv[2] || 'robotics']);
if (process.argv[4]) g.set('Test mode', 'TRUE');
http.createServer((q, s) => { g.t = Date.now(); const send = o => { s.writeHead(200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
  if (q.url === '/rows') return send(g.R); if (q.url.startsWith('/sms')) { const u = new URL(q.url, 'http://x').searchParams; return send(g.sms(u.get('from'), u.get('amt'), u.get('trx'))); }
  if (q.method === 'GET') return send(g.get()); let b = ''; q.on('data', c => b += c); q.on('end', () => send(g.ctx.doPost({ postData: { contents: b }, parameter: {} }))); }).listen(+process.argv[3] || 8079);
