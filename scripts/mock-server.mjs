// Local stand-in for the two public Supabase RPCs, for manual testing of the
// participant page without a database. Usage:
//   npx vite-node scripts/dump-template.ts > /tmp/form.json
//   node scripts/mock-server.mjs /tmp/form.json
import http from 'node:http';
import { readFileSync } from 'node:fs';

const FORM_ID = '00000000-0000-4000-8000-000000000001';
const tpl = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const responses = new Map();
let failNext = 0;

const send = (res, code, body) => {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

http
  .createServer((req, res) => {
    if (req.method === 'OPTIONS') return send(res, 204);
    if (req.url === '/debug/responses') return send(res, 200, [...responses.values()]);
    if (req.url?.startsWith('/debug/fail/')) {
      failNext = Number(req.url.split('/').pop());
      return send(res, 200, { failNext });
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const b = raw ? JSON.parse(raw) : {};
      if (req.url === '/rest/v1/rpc/get_public_form') {
        return send(res, 200, b.p_id === FORM_ID ? { id: FORM_ID, title: tpl.title, content: tpl.content } : null);
      }
      if (req.url === '/rest/v1/rpc/save_response') {
        if (failNext > 0) {
          failNext--;
          return send(res, 503, { message: 'unavailable' });
        }
        const prev = responses.get(b.p_id);
        if (prev && prev.status !== 'in_progress') return send(res, 200, 'already_final');
        if (prev && prev.seq >= b.p_seq) return send(res, 200, 'stale');
        responses.set(b.p_id, {
          id: b.p_id, status: b.p_status, seq: b.p_seq, last_page: b.p_last_page,
          code: b.p_code, answers: b.p_answers, timings: b.p_timings, meta: b.p_meta,
        });
        return send(res, 200, prev ? 'updated' : 'inserted');
      }
      send(res, 404, { message: 'not found' });
    });
  })
  .listen(54321, () => console.log('mock on http://localhost:54321'));
