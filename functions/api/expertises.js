import { authenticated, sameOrigin } from '../_lib/todo-access.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});
const schema = `CREATE TABLE IF NOT EXISTS expertise_appointments (
  id TEXT PRIMARY KEY NOT NULL,
  appointment_date TEXT NOT NULL,
  appointment_time TEXT NOT NULL,
  vehicle_info TEXT NOT NULL,
  plate TEXT NOT NULL DEFAULT '',
  expert TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','done','cancelled')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
)`;
const fields = 'id, appointment_date, appointment_time, vehicle_info, plate, expert, notes, status, revision';
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T12:00:00Z')) && new Date(value+'T12:00:00Z').toISOString().slice(0,10) === value;
const validId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
function validated(body) {
  if (!body || !validDate(body.appointment_date)) throw new Error('Choisis une date valide.');
  if (typeof body.appointment_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.appointment_time)) throw new Error('Choisis une heure valide.');
  const clean = (key, max, required = false) => {
    const value = body[key] ?? '';
    if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new Error('Vérifie les champs du rendez-vous.');
    return value.trim();
  };
  const status = body.status ?? 'planned';
  if (!['planned','done','cancelled'].includes(status)) throw new Error('Statut invalide.');
  return [body.appointment_date, body.appointment_time, clean('vehicle_info',180,true), clean('plate',30).toUpperCase(), clean('expert',120), clean('notes',1000), status];
}
export async function onRequest({request, env}) {
  try {
    if (!await authenticated(request, env)) return json({error:'Accès privé requis.'},401);
    if (!['GET','POST','PUT','DELETE'].includes(request.method)) return json({error:'Méthode non autorisée.'},405);
    if (request.method !== 'GET' && !sameOrigin(request)) return json({error:'Origine non autorisée.'},403);
    if (!env.DB) return json({error:'Base du planning indisponible.'},503);
    // Création additive uniquement, sans toucher ni aux créneaux ni aux VR.
    await env.DB.prepare(schema).run();
    if (request.method === 'GET') {
      const {results = []} = await env.DB.prepare(`SELECT ${fields} FROM expertise_appointments ORDER BY appointment_date, appointment_time, id`).all();
      return json(results);
    }
    let body;
    try { body = await request.json(); } catch { return json({error:'Saisie invalide.'},400); }
    if (!body || typeof body !== 'object') return json({error:'Saisie invalide.'},400);
    if (request.method !== 'POST' && (!validId(body.id) || !Number.isSafeInteger(body.revision) || body.revision < 1)) return json({error:'Identifiant ou version invalide.'},400);
    if (request.method === 'DELETE') {
      const result = await env.DB.prepare('DELETE FROM expertise_appointments WHERE id=? AND revision=?').bind(body.id,body.revision).run();
      return result.meta.changes ? json({ok:true}) : json({error:'Le rendez-vous a changé. Actualise la liste.'},409);
    }
    let values;
    try { values = validated(body); } catch(error) { return json({error:error.message},400); }
    if (request.method === 'POST') {
      const id = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO expertise_appointments (id,appointment_date,appointment_time,vehicle_info,plate,expert,notes,status) VALUES (?,?,?,?,?,?,?,?)').bind(id,...values).run();
      return json({ok:true,id},201);
    }
    const result = await env.DB.prepare("UPDATE expertise_appointments SET appointment_date=?,appointment_time=?,vehicle_info=?,plate=?,expert=?,notes=?,status=?,revision=revision+1,updated_at=datetime('now') WHERE id=? AND revision=?").bind(...values,body.id,body.revision).run();
    return result.meta.changes ? json({ok:true,id:body.id}) : json({error:'Le rendez-vous a changé. Actualise la liste.'},409);
  } catch(error) {
    console.error('Erreur RDV expertises', error);
    return json({error:'Les rendez-vous expertises sont momentanément indisponibles.'},503);
  }
}
