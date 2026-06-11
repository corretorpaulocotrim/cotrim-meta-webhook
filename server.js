/**
 * Cotrim Meta Webhook Server
 * Recebe leads do Meta Lead Ads e disponibiliza para o CRM
 * Deploy grátis: render.com
 */

const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const path    = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Segurança ──────────────────────────────────────────────────────────────
// Defina estas variáveis no painel do Render.com → Environment
const VERIFY_TOKEN = process.env.META_VERIFY_TOKEN || 'cotrim2026';
const SECRET       = process.env.META_APP_SECRET   || '';
const API_KEY      = process.env.API_KEY            || 'cotrim-crm-key-2026';

// ── Arquivo de leads (banco simples em JSON) ───────────────────────────────
const LEADS_FILE = path.join(__dirname, 'leads.json');
function loadLeads()  { try { return JSON.parse(fs.readFileSync(LEADS_FILE,'utf8')); } catch(e){ return []; } }
function saveLeads(l) { fs.writeFileSync(LEADS_FILE, JSON.stringify(l, null, 2)); }

app.use(cors({ origin: '*' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Health check ───────────────────────────────────────────────────────────
app.get('/', (req, res) => res.json({
  status: 'ok',
  service: 'Cotrim Meta Webhook',
  leads: loadLeads().length
}));

// ── Verificação do webhook Meta (GET) ─────────────────────────────────────
app.get('/webhook', (req, res) => {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('✅ Webhook Meta verificado');
    res.status(200).send(challenge);
  } else {
    console.log('❌ Token inválido:', token);
    res.sendStatus(403);
  }
});

// ── Receber leads do Meta (POST) ───────────────────────────────────────────
app.post('/webhook', (req, res) => {
  const body = req.body;
  if (body.object !== 'page' && body.object !== 'leadgen') {
    return res.sendStatus(404);
  }

  const leads = loadLeads();

  (body.entry || []).forEach(entry => {
    (entry.changes || []).forEach(change => {
      if (change.field !== 'leadgen') return;
      const v = change.value || {};

      // Campos padrão do formulário Meta Lead Ads
      const campos = {};
      (v.field_data || []).forEach(f => {
        campos[f.name] = (f.values || [])[0] || '';
      });

      const lead = {
        id:        Date.now() + Math.random(),
        meta_id:   v.leadgen_id || '',
        nome:      campos['full_name']   || campos['nome']     || 'Lead Meta',
        tel:       (campos['phone_number'] || campos['telefone'] || '').replace(/\D/g,''),
        email:     campos['email']        || '',
        local:     campos['city']         || campos['cidade']   || '',
        renda:     campos['renda_familiar']|| '',
        fgts:      campos['fgts']         || '',
        emp:       campos['empreendimento']|| '',
        origem:    'Meta Ads',
        canal:     'meta_ads',
        campanha:  v.ad_name || entry.id || '',
        stage:     'novo',
        criado:    new Date().toISOString(),
        sincronizado: false
      };

      // Evitar duplicata
      const dup = leads.find(x => x.meta_id && x.meta_id === lead.meta_id);
      if (!dup) {
        leads.push(lead);
        console.log(`✅ Lead Meta: ${lead.nome} (${lead.tel})`);
      }
    });
  });

  saveLeads(leads);
  res.sendStatus(200);
});

// ── API: buscar leads novos para o CRM ────────────────────────────────────
// GET /api/leads?key=cotrim-crm-key-2026&desde=2024-01-01
app.get('/api/leads', (req, res) => {
  if (req.query.key !== API_KEY) return res.status(401).json({ error: 'Unauthorized' });

  let leads = loadLeads();

  // Filtro por data
  const desde = req.query.desde;
  if (desde) leads = leads.filter(l => l.criado >= desde);

  // Marcar como sincronizados
  const novos = leads.filter(l => !l.sincronizado);
  if (req.query.marcar === '1') {
    leads.forEach(l => { l.sincronizado = true; });
    saveLeads(leads);
  }

  res.json({ total: leads.length, novos: novos.length, leads });
});

// ── API: receber lead manual (da página cotrim-captacao.html) ──────────────
app.post('/api/lead', (req, res) => {
  if (req.query.key !== API_KEY && req.headers['x-api-key'] !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const leads = loadLeads();
  const lead = { ...req.body, id: Date.now(), criado: new Date().toISOString(), sincronizado: false };
  const dup = leads.find(x => x.tel && x.tel === lead.tel);
  if (!dup) { leads.push(lead); saveLeads(leads); }
  res.json({ ok: true, id: lead.id });
});

// ── Iniciar ────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🚀 Cotrim Webhook rodando na porta ${PORT}`);
  console.log(`   Verify token: ${VERIFY_TOKEN}`);
  console.log(`   API key: ${API_KEY}`);
});
