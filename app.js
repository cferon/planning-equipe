// ============================================================================
// 1. CONFIGURATION ET ÉTAT GLOBAL
// Connexion à Supabase, listes de référence et variables utilisées par l’interface.
// ============================================================================
const SUPABASE_URL = 'https://yquckrujyggjhpovbgfi.supabase.co';
const SUPABASE_KEY = 'sb_publishable_8QyDkTgaV303nNwaYqbYTQ_rXyftELQ';
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const VAPID_PUBLIC_KEY = 'BPcVfObFXhTMZmJ8trVi8D3S8vOra8zT8uirrsYLaS7nxVqufuBNemTAkWfUtdhjzUMZXWSB3qfqeZhpD2NvIHk';

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding)
        .replace(/-/g, '+')
        .replace(/_/g, '/');

    const raw = atob(base64);
    return Uint8Array.from(raw, char => char.charCodeAt(0));
}

async function enableCoachPushNotifications() {
    try {
        if (!currentMember?.coach_id) {
            notice('Impossible d’identifier ton compte coach.');
            return;
        }

        if (!('serviceWorker' in navigator) ||
            !('PushManager' in window) ||
            !('Notification' in window)) {
            notice('Les notifications ne sont pas prises en charge par ce navigateur.');
            return;
        }

        if (!VAPID_PUBLIC_KEY ||
            VAPID_PUBLIC_KEY === 'COLLER_ICI_LA_CLE_PUBLIQUE') {
            notice('La clé publique VAPID doit être renseignée.');
            return;
        }

        const permission = await Notification.requestPermission();

        if (permission !== 'granted') {
            notice('Autorisation des notifications non accordée.');
            return;
        }

        const registration = await navigator.serviceWorker.ready;

        let subscription = await registration.pushManager.getSubscription();

        if (!subscription) {
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
            });
        }

        const subscriptionData = subscription.toJSON();

        const { error } = await db
            .from('coach_push_subscriptions')
            .upsert({
                coach_id: currentMember.coach_id,
                endpoint: subscription.endpoint,
                subscription: subscriptionData,
                updated_at: new Date().toISOString()
            }, {
                onConflict: 'endpoint'
            });

        if (error) throw error;

        notice('Notifications activées sur cet appareil !');

    } catch (error) {
        console.error('Erreur activation notifications :', error);
        notice('Activation impossible : ' + (error.message || error));
    }
}

const days = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const colors = { Pretty: '#16865a', Marine: '#3264cf', Manuella: '#8750b5', JC: '#bf6b10', Cyrielle: '#d13e8a', Melvil: '#087e8b', Gwen: '#a23e48' };
let coaches = [], series = [], availability = [], exceptions = [], dayClosures = [], active = '', view = 'all', currentWeek = '', session = null, initBusy = false, currentMember = null, isAdmin = false;
let cleanupMonths = [];
let weekLoadVersion = 0;
const availabilityQueues = new Map();
const $ = id => document.getElementById(id);
// ============================================================================
// 2. OUTILS GÉNÉRAUX : DATES, AFFICHAGE ET NOTIFICATIONS
// ============================================================================
function mondayISO(value) { const d = value ? new Date(value + 'T12:00:00') : new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function plusDays(iso, n) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dayNum(day) { return days.indexOf(day) + 1; }
function cls(s) { return s === 'Disponible' ? 'yes' : s === 'Indisponible' ? 'no' : s === 'À confirmer' ? 'maybe' : 'none'; }
function dateFr(iso) { return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(new Date(iso + 'T12:00:00')); }
function notice(t) { alert(t); }
// ============================================================================
// 3. AUTHENTIFICATION ET ÉVÉNEMENTS DE L’INTERFACE
// Connexion par code à usage unique (OTP), navigation et actions principales.
// ============================================================================
// Étape 1 : Demande d'envoi du code OTP

$('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const email = $('email').value.trim().toLowerCase();
    $('loginMsg').textContent = 'Vérification en cours…';

    try {
        const { error } = await db.auth.signInWithOtp({
            email: email,
            options: { shouldCreateUser: true }
        });

        // Ne jamais révéler si l'adresse est autorisée ou non.
        if (error) {
            console.warn('Demande de connexion non aboutie :', error.message);
        }

        $('loginMsg').textContent =
            'Si cette adresse est autorisée, un code de connexion lui a été envoyé.';

        $('loginForm').classList.add('hidden');
        $('verifyForm').classList.remove('hidden');

        $('loginInstruction').textContent =
            'Si vous avez reçu un code, saisissez-le ci-dessous.';

    }
    catch (err) {
        console.warn('Erreur de connexion :', err);

        $('loginMsg').textContent =
            'Si cette adresse est autorisée, un code de connexion lui a été envoyé.';
    }
});
// Étape 2 : Vérification du code à 6 chiffres
$('verifyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('email').value.trim().toLowerCase();
    const token = $('otpCode').value.trim();
    $('loginMsg').textContent = 'Vérification du code…';
    try {
        const { data, error } = await db.auth.verifyOtp({
            email: email,
            token: token,
            type: 'email'
        });
        if (error) {
            $('loginMsg').textContent = 'Code invalide ou expiré : ' + error.message;
        }
        else {
            $('loginMsg').textContent = 'Connexion réussie !';
            init();
        }
    }
    catch (err) {
        $('loginMsg').textContent = 'Erreur : ' + err.message;
    }
});
$('logout').onclick = async () => { await db.auth.signOut(); location.reload(); };
$('weekDate').onchange = async (e) => { currentWeek = mondayISO(e.target.value); $('weekDate').value = currentWeek; await loadWeek(); render(); };
$('allView').onclick = () => { $('courseManager').classList.add('hidden'); view = 'all'; render(); };
$('manageCoaches').onclick = () => { $('coachManager').classList.toggle('hidden'); renderCoachManager(); };
$('manageCourses').onclick = () => { $('monthlyPanel').classList.add('hidden'); $('courseManager').classList.remove('hidden'); view = 'manage'; render(); };
$('monthlyBtn').onclick = () => {
    const panel = $('monthlyPanel');
    panel.classList.toggle('hidden');
    $('coachManager').classList.add('hidden');
    $('courseManager').classList.add('hidden');
    if (!panel.classList.contains('hidden')) {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth(); // 0 à 11
        // Premier jour du mois en cours (ex: "2026-06-01")
        const first = year + '-' + String(month + 1).padStart(2, '0') + '-01';
        // Dernier jour du mois en cours (en demandant le jour 0 du mois suivant)
        const lastDayObj = new Date(year, month + 1, 0);
        const last = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(lastDayObj.getDate()).padStart(2, '0');
        $('statsStart').value = first;
        $('statsEnd').value = last;
        $('cleanupAdmin').classList.toggle('hidden', !isAdmin);
        calcMonthlyStats();
    }
};
$('calcStats').onclick = calcMonthlyStats;
$('printStats').onclick = () => { if (!$('statsResult').innerHTML.trim())
    return notice('Calculez d’abord le bilan.'); const report = $('printReport'); const marker = document.createComment('emplacement-printReport'); report.parentNode.insertBefore(marker, report); document.body.appendChild(report); const restore = () => { if (marker.parentNode) {
    marker.parentNode.insertBefore(report, marker);
    marker.remove();
} window.removeEventListener('afterprint', restore); }; window.addEventListener('afterprint', restore); window.print(); setTimeout(restore, 1500); };
$('addCleanupMonth').onclick = () => { const m = $('cleanupMonth').value; if (!m)
    return notice('Choisissez un mois.'); if (!cleanupMonths.includes(m))
    cleanupMonths.push(m); cleanupMonths.sort(); renderCleanupMonths(); };
$('deleteMonthData').onclick = deleteSelectedMonths;
$('export').onclick = () => {
    const blob = new Blob([JSON.stringify({ week: currentWeek, coaches, series, availability, exceptions, dayClosures }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'planning-' + currentWeek + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
};
// ============================================================================
// 4. OUTILS HTML, BILAN MENSUEL, EXPORT ET NETTOYAGE
// ============================================================================
function escHtml(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function renderCleanupMonths() { const el = $('cleanupMonths'); el.innerHTML = ''; cleanupMonths.forEach(m => { const b = document.createElement('button'); b.type = 'button'; b.textContent = m + ' ×'; b.title = 'Retirer ce mois'; b.onclick = () => { cleanupMonths = cleanupMonths.filter(x => x !== m); renderCleanupMonths(); }; el.append(b); }); }
async function calcMonthlyStats() {
    const start = $('statsStart').value, end = $('statsEnd').value;
    if (!start || !end || start > end)
        return notice('Choisissez une période valide.');
    $('statsResult').textContent = 'Calcul en cours…';
    const { data: raw, error } = await db.from('course_series').select('*').lte('start_date', end).or('end_date.is.null,end_date.gte.' + start);
    if (error) {
        $('statsResult').textContent = 'Erreur de lecture des cours : ' + error.message;
        return;
    }
    const { data: ex, error: exErr } = await db.from('course_occurrence_exceptions').select('series_id,occurrence_date,is_cancelled,overrides').gte('occurrence_date', start).lte('occurrence_date', end);
    if (exErr) {
        $('statsResult').textContent = 'Erreur de lecture des exceptions : ' + exErr.message;
        return;
    }
    const { data: allCoaches, error: cErr } = await db.from('coaches').select('id,name,active').order('name');
    if (cErr) {
        $('statsResult').textContent = 'Erreur de lecture des coachs : ' + cErr.message;
        return;
    }
    const exMap = new Map((ex || []).map(x => [x.series_id + '|' + x.occurrence_date, x]));
    const counts = new Map();
    let total = 0;
    const onlyId = isAdmin ? null : currentMember?.coach_id;
    for (const s of (raw || [])) {
        if (!s.weekday || s.weekday < 1 || s.weekday > 6)
            continue;
        let d = s.start_date > start ? s.start_date : start;
        while (d <= end) {
            const dow = (new Date(d + 'T12:00:00').getDay() + 6) % 7 + 1;
            if (dow === s.weekday && (!s.end_date || d <= s.end_date)) {
                const e = exMap.get(s.id + '|' + d);
                if (!e?.is_cancelled) {
                    const ids = getAssignedIds(e?.overrides);
                    const selected = ids.filter(id => onlyId === null || id === onlyId);
                    selected.forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
                    total += selected.length;
                }
            }
            d = plusDays(d, 1);
        }
    }
    const list = (allCoaches || []).filter(c => isAdmin || c.id === onlyId).map(c => ({ name: c.name, count: counts.get(c.id) || 0 }));
    const label = escHtml(start) + ' au ' + escHtml(end);
    let html = '<div style="margin:8px 0;color:#64748b">Période : <strong>' + label + '</strong></div><table style="border-collapse:collapse;width:100%;max-width:620px"><thead><tr><th style="text-align:left;border-bottom:1px solid #cbd5e1;padding:8px">Coach</th><th style="text-align:right;border-bottom:1px solid #cbd5e1;padding:8px">Cours attribués</th></tr></thead><tbody>';
    list.forEach(c => { html += '<tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">' + escHtml(c.name) + '</td><td style="padding:8px;text-align:right;border-bottom:1px solid #e2e8f0">' + c.count + '</td></tr>'; });
    html += '</tbody><tfoot><tr><th style="text-align:left;padding:9px">Total général</th><th style="text-align:right;padding:9px">' + total + '</th></tr></tfoot></table>';
    $('statsResult').innerHTML = html;
    $('printReport').innerHTML = '<h1>Bilan des cours</h1><p>Période : ' + label + '</p>' + html;
}
async function deleteSelectedMonths() {
    if (!isAdmin)
        return notice('Cette action est réservée à l’administrateur.');
    if (!cleanupMonths.length)
        return notice('Ajoutez au moins un mois à effacer.');
    const list = cleanupMonths.join(', ');
    if (!confirm('Confirmer l’effacement des disponibilités et affectations pour : ' + list + ' ?\n\nLes définitions des cours et les autres exceptions seront conservées. Cette opération est irréversible.'))
        return;
    for (const m of cleanupMonths) {
        const start = m + '-01', last = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate(), end = m + '-' + String(last).padStart(2, '0');
        const del = await db.from('coach_availability').delete().gte('occurrence_date', start).lte('occurrence_date', end);
        if (del.error)
            return notice('Erreur sur les disponibilités de ' + m + ' : ' + del.error.message);
        const { data: rows, error } = await db.from('course_occurrence_exceptions').select('id,series_id,occurrence_date,is_cancelled,overrides').gte('occurrence_date', start).lte('occurrence_date', end);
        if (error)
            return notice('Erreur de lecture des affectations de ' + m + ' : ' + error.message);
        for (const row of rows || []) {
            const o = { ...(row.overrides || {}) };
            if (!Object.prototype.hasOwnProperty.call(o, 'assigned_coach_id') && !Object.prototype.hasOwnProperty.call(o, 'assigned_coach_ids'))
                continue;
            delete o.assigned_coach_id;
            delete o.assigned_coach_ids;
            const upd = await db.from('course_occurrence_exceptions').update({ overrides: o }).eq('id', row.id);
            if (upd.error)
                return notice('Erreur lors du retrait d’une affectation de ' + m + ' : ' + upd.error.message);
        }
    }
    cleanupMonths = [];
    renderCleanupMonths();
    await loadWeek();
    render();
    await calcMonthlyStats();
    notice('Données supprimées pour les mois sélectionnés. Les cours et les autres exceptions ont été conservés.');
}
// ============================================================================
// 5. INITIALISATION DE L’APPLICATION ET CHARGEMENT DES DONNÉES
// ============================================================================
async function init() { if (initBusy)
    return; initBusy = true; try {
    const { data: { session: s } } = await db.auth.getSession();
    session = s;
    if (!session) {
        $('loginPanel').classList.remove('hidden');
        $('appPanel').classList.add('hidden');
        return;
    }
    const { data: member, error } = await db.from('team_members').select('email,display_name,active,coach_id,role').eq('email', session.user.email.toLowerCase()).eq('active', true).maybeSingle();
    if (error) {
        $('loginPanel').classList.remove('hidden');
        $('appPanel').classList.add('hidden');
        $('loginForm').classList.add('hidden');
        $('retrySession').classList.remove('hidden');
        $('loginMsg').textContent = 'Connexion réseau temporairement indisponible. Votre session est conservée : réessayez sans demander un nouveau lien magique.';
        return;
    }
    if (!member) {
        await db.auth.signOut();
        $('loginPanel').classList.remove('hidden');
        $('appPanel').classList.add('hidden');
        $('loginForm').classList.remove('hidden');
        $('retrySession').classList.add('hidden');
        $('loginMsg').textContent = 'Cette adresse ne figure pas dans la liste des personnes autorisées. Contactez la personne qui gère le planning.';
        return;
    }
    $('loginForm').classList.remove('hidden');
    $('retrySession').classList.add('hidden');
    $('loginMsg').textContent = '';
    currentMember = member;
    isAdmin = member.role === 'admin';
    try {
        const visit = { user_id: session.user.id, email: session.user.email.toLowerCase(), last_seen_at: new Date().toISOString() };
        const { error: visitError } = await db.from('coach_site_visits').upsert(visit, { onConflict: 'user_id' });
        if (visitError)
            console.warn('Visite non enregistrée :', visitError.message);
    }
    catch (visitErr) {
        console.warn('Visite non enregistrée :', visitErr);
    }
    $('loginPanel').classList.add('hidden');
    $('appPanel').classList.remove('hidden');
    $('manageCoaches').classList.toggle('hidden', !isAdmin);
    $('manageCourses').classList.toggle('hidden', !isAdmin);
    $('allView').classList.toggle('hidden', !isAdmin);
    $('export').classList.toggle('hidden', !isAdmin);
    $('monthlyBtn').classList.remove('hidden');
    if (!currentWeek) {
        currentWeek = mondayISO();
        $('weekDate').value = currentWeek;
    }
    await loadBase();
    if (!isAdmin) {
      const own = coaches.find(c => c.id === member.coach_id);
      if (!own) {
          await db.auth.signOut();
          $('appPanel').classList.add('hidden');
          $('loginPanel').classList.remove('hidden');
          $('loginMsg').textContent = 'Votre compte n’est pas associé à un profil coach. Contactez la personne qui gère le planning.';
          return;
      }
      active = own.name;
      view = 'coach';
    }
    await loadWeek();
    render();
}
finally {
    initBusy = false;
} }
function durationForName(name) { const n = String(name || '').toLowerCase(); if (n.includes('core') || n.includes('sprint'))
    return 30; if (n.includes('bodyjam'))
    return 60; if (n.includes('ceremony') || n.includes('pilates') || n.includes('bodyattack') || n.includes('bodypump') || n.includes('rpm') || n.includes('balance'))
    return 45; return 60; }
async function loadBase() {
    let r = await db.from('coaches').select('id,name,active').order('name');
    if (r.error) {
        notice('Erreur de lecture des coachs : ' + r.error.message);
        return;
    }
    coaches = (r.data || []).filter(c => c.active);
    if (!coaches.length) {
        const ins = await db.from('coaches').insert(['Pretty', 'Marine', 'Manuella', 'JC', 'Cyrielle', 'Melvil', 'Gwen'].map(name => ({ name, active: true })));
        if (ins.error) {
            notice('Impossible de créer les coachs : ' + ins.error.message);
            return;
        }
        const rr = await db.from('coaches').select('id,name,active').order('name');
        coaches = (rr.data || []).filter(c => c.active);
    }
    // Récupération directe des cours depuis la base de données
    const { data: existing, error } = await db.from('course_series').select('*').order('created_at');
    if (error) {
        notice('Erreur de lecture des cours : ' + error.message);
        return;
    }
    series = existing || [];
}
function seriesKey(s) { return [String(s.course_name || '').trim().toLocaleLowerCase('fr'), String(s.weekday), String(s.start_time).slice(0, 5), String(s.duration_minutes || ''), String(s.start_date || ''), String(s.end_date || '')].join('|'); }
async function loadWeek() {
    const loadVersion = ++weekLoadVersion;
    const week = currentWeek;
    const end = plusDays(week, 5);

    const { data, error } = await db
        .from('course_series')
        .select('*')
        .eq('active', true)
        .lte('start_date', end)
        .or('end_date.is.null,end_date.gte.' + week);

    if (loadVersion !== weekLoadVersion || week !== currentWeek) return;

    if (error) {
        notice('Erreur de chargement des cours : ' + error.message);
        return;
    }

    let nextSeries = (data || []).filter(
        s => s.weekday >= 1 && s.weekday <= 6
    );

    const ex = await db
        .from('course_occurrence_exceptions')
        .select('*')
        .gte('occurrence_date', week)
        .lte('occurrence_date', end);

    if (loadVersion !== weekLoadVersion || week !== currentWeek) return;

    if (ex.error) {
        notice('Erreur de chargement des exceptions : ' + ex.error.message);
        return;
    }

    const nextExceptions = ex.data || [];

    const closures = await db
        .from('course_day_closures')
        .select('*')
        .gte('occurrence_date', week)
        .lte('occurrence_date', end);

    if (loadVersion !== weekLoadVersion || week !== currentWeek) return;

    if (closures.error) {
        notice('Erreur de chargement des fermetures : ' + closures.error.message);
        return;
    }

    const nextClosures = closures.data || [];

    // On conserve toutes les occurrences, même celles qui sont annulées.
    nextSeries = nextSeries
        .filter(s => {
            const d = plusDays(week, s.weekday - 1);

            return d >= s.start_date &&
                (!s.end_date || d <= s.end_date);
        })
        .map(s => {
            const d = plusDays(week, s.weekday - 1);

            const x = nextExceptions.find(x =>
                x.series_id === s.id &&
                x.occurrence_date === d
            );

            return {
                ...s,
                occurrence_date: d,
                is_cancelled: !!x?.is_cancelled,
				is_overridden: !!x?.overrides?.day_overridden,
                display_name:
                    x?.overrides?.override_course_name ||
                    x?.override_course_name ||
                    s.course_name,
                display_time:
                    x?.overrides?.override_start_time ||
                    x?.override_start_time ||
                    s.start_time
            };
        });

    const av = await db
        .from('coach_availability')
        .select('*')
        .gte('occurrence_date', week)
        .lte('occurrence_date', end);

    if (loadVersion !== weekLoadVersion || week !== currentWeek) return;

    if (av.error) {
        notice('Erreur de chargement des disponibilités : ' + av.error.message);
        return;
    }

    series = nextSeries;
    exceptions = nextExceptions;
    dayClosures = nextClosures;
    availability = av.data || [];
}
// ============================================================================
// 6. GESTION DES AFFECTATIONS ET DES DISPONIBILITÉS
// ============================================================================
function getAssignedIds(overrides) { const ids = Array.isArray(overrides?.assigned_coach_ids) ? overrides.assigned_coach_ids : []; const legacy = overrides?.assigned_coach_id; return [...new Set([...ids, ...(legacy ? [legacy] : [])])]; }
function getStatus(c, coach) { return availability.find(a => a.series_id === c.id && a.occurrence_date === c.occurrence_date && a.coach_id === coach.id)?.status || ''; }
function getDayCancellationReason(date) {
    const closure = dayClosures.find(x => x.occurrence_date === date);
    return typeof closure?.reason === 'string' ? closure.reason : '';
}
async function clearDayCancellationReason(date) {
    // Supprime le motif indépendant de fermeture.
    const { error: closureError } = await db
        .from('course_day_closures')
        .delete()
        .eq('occurrence_date', date);
    if (closureError)
        return closureError.message;
    // Nettoyage des anciens motifs éventuellement stockés
    // dans les exceptions avant cette nouvelle version.
    const { data: rows, error } = await db
        .from('course_occurrence_exceptions')
        .select('id,overrides,is_cancelled')
        .eq('occurrence_date', date);
    if (error)
        return error.message;
    for (const row of rows || []) {
        if (!row.is_cancelled)
            continue;
        const overrides = row.overrides && typeof row.overrides === 'object'
            ? { ...row.overrides }
            : {};
        if (!Object.prototype.hasOwnProperty.call(overrides, 'cancellation_reason')) {
            continue;
        }
        delete overrides.cancellation_reason;
        const { error: updateError } = await db
            .from('course_occurrence_exceptions')
            .update({ overrides })
            .eq('id', row.id);
        if (updateError)
            return updateError.message;
    }
    // Met également à jour l'affichage en mémoire.
    dayClosures = dayClosures.filter(x => x.occurrence_date !== date);
    return null;
}

async function finalizeDayAsNormal(date) {
    // 1. Supprime le motif de fermeture de la journée
    const clearErr = await clearDayCancellationReason(date);
    if (clearErr) return clearErr;

    // 2. Verrouille les cours annulés de ce jour pour qu'ils ne soient plus restaurables
    const { data: rows, error } = await db
        .from('course_occurrence_exceptions')
        .select('id,overrides,is_cancelled')
        .eq('occurrence_date', date)
        .eq('is_cancelled', true);

    if (error) return error.message;

    for (const row of rows || []) {
        const overrides = row.overrides && typeof row.overrides === 'object'
            ? { ...row.overrides, day_overridden: true }
            : { day_overridden: true };

        const { error: updErr } = await db
            .from('course_occurrence_exceptions')
            .update({ overrides })
            .eq('id', row.id);

        if (updErr) return updErr.message;
    }

    return null;
}

async function setStatus(c, coach, requestedStatus) { const key = [coach.id, c.id, c.occurrence_date].join('|'); const previous = availabilityQueues.get(key) || Promise.resolve(); const task = previous.catch(() => { }).then(async () => { const current = getStatus(c, coach), status = current === requestedStatus ? '' : requestedStatus, old = availability.find(a => a.series_id === c.id && a.occurrence_date === c.occurrence_date && a.coach_id === coach.id); let result; if (status === '') {
    if (old)
        result = await db.from('coach_availability').delete().eq('coach_id', coach.id).eq('series_id', c.id).eq('occurrence_date', c.occurrence_date);
}
else
    result = await db.from('coach_availability').upsert({ coach_id: coach.id, series_id: c.id, occurrence_date: c.occurrence_date, status, updated_by: session.user.id }, { onConflict: 'coach_id,series_id,occurrence_date' }); if (result?.error) {
    notice('Enregistrement impossible : ' + result.error.message);
    return;
} await loadWeek(); render(); }); availabilityQueues.set(key, task); try {
    await task;
}
finally {
    if (availabilityQueues.get(key) === task)
        availabilityQueues.delete(key);
} }
// ============================================================================
// 7. CONSTRUCTION DE L’INTERFACE DU PLANNING
// Affiche les vues coach, complète et gestion, ainsi que les alertes et compteurs.
// ============================================================================
document.addEventListener('click', () => {
    document.querySelectorAll('.alert-popup-open').forEach(popup => {
        popup.style.display = 'none';
        popup.classList.remove('alert-popup-open');
        const btn = popup.previousElementSibling;
        if (btn) btn.setAttribute('aria-expanded', 'false');
    });
});
function render() {
    const tabs = $('coachTabs');
    tabs.innerHTML = '';
    if (!coaches.some(c => c.name === active)) {
        active = (coaches.find(c => !isAdmin && c.id === currentMember?.coach_id) || coaches[0])?.name || '';
    }
    if (!isAdmin && view !== 'coach')
        view = 'coach';
        (isAdmin ? coaches : coaches.filter(c => c.id === currentMember?.coach_id)).forEach(c => {
        const b = document.createElement('button');
        b.className = 'coach-btn' + (view === 'coach' && active === c.name ? ' active' : '');
        b.innerHTML = `<span class="dot" style="background:${colors[c.name] || '#64748b'}"></span>${c.name}`;
        b.onclick = () => {
            active = c.name;
            view = 'coach';
            render();
        };
        tabs.append(b);
    });

    // Bouton d'activation des notifications pour le coach connecté
    if (!isAdmin && currentMember?.coach_id) {
        const pushButton = document.createElement('button');
        pushButton.type = 'button';
        pushButton.textContent = '🔔 Activer les notifications';
        pushButton.style.cssText =
            'margin:5px;padding:7px 10px;font-size:12px';

        pushButton.onclick = enableCoachPushNotifications;

        tabs.append(pushButton);
    }

    const managing = view === 'manage'; 

    // Le panneau de création de cours est visible uniquement en gestion.
    $('courseManager').classList.toggle('hidden', !managing);

    // Les cours annulés restent visibles uniquement dans la gestion.
    const displayedSeries = series.filter(course =>
        (managing && !course.is_overridden) || !course.is_cancelled
    );
    $('allView').textContent = 'Vue complète';
    $('coachTabs').classList.remove('hidden');
    $('hint').classList.toggle('hidden', managing);
    document.querySelector('.legend').classList.toggle('hidden', managing);
    const weeklySummary = $('weeklySummary');
    weeklySummary.classList.toggle('hidden', view !== 'all');
    if (view === 'all') {
        const assignmentFor = c => {
            const e = exceptions.find(x => x.series_id === c.id && x.occurrence_date === c.occurrence_date);
            return getAssignedIds(e?.overrides);
        };
        const assignedTotal = displayedSeries.filter(c => assignmentFor(c).length).length;
        const total = displayedSeries.length;
        const unassigned = total - assignedTotal;
        weeklySummary.innerHTML = '';
        const title = document.createElement('strong');
        title.textContent = 'Répartition de la semaine';
        weeklySummary.append(title);
        const metrics = document.createElement('div');
        metrics.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:7px;margin:8px 0 12px';
        [[total, 'Cours prévus', '#334155'], [assignedTotal, 'Affectés', '#16804a'], [unassigned, 'Sans coach', '#b45309']].forEach(([n, label, color]) => {
            const box = document.createElement('div');
            box.style.cssText = 'background:#f1f5f9;border-radius:8px;padding:8px;text-align:center';
            const num = document.createElement('div');
            num.style.cssText = 'font-size:22px;font-weight:800;color:' + color;
            num.textContent = n;
            const lab = document.createElement('div');
            lab.style.cssText = 'font-size:11px;color:#64748b';
            lab.textContent = label;
            box.append(num, lab);
            metrics.append(box);
        });
        weeklySummary.append(metrics);
        const coachTitle = document.createElement('div');
        coachTitle.style.cssText = 'font-weight:700;margin-bottom:7px';
        coachTitle.textContent = 'Cours affectés par coach';
        weeklySummary.append(coachTitle);
        const coachRows = document.createElement('div');
        coachRows.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:9px';
        coaches.forEach(coach => {
            const count = displayedSeries.filter(c => assignmentFor(c).includes(coach.id)).length;
            const row = document.createElement('div');
            row.style.cssText = 'min-width:0';
            const line = document.createElement('div');
            line.style.cssText = 'display:flex;justify-content:space-between;gap:8px;font-size:12px;margin-bottom:4px';
            const name = document.createElement('span');
            name.textContent = coach.name;
            const num = document.createElement('strong');
            num.textContent = count + ' cours';
            line.append(name, num);
            const track = document.createElement('div');
            track.style.cssText = 'height:6px;background:#e2e8f0;border-radius:8px;overflow:hidden';
            const bar = document.createElement('div');
            bar.style.cssText = 'height:100%;background:' + (colors[coach.name] || '#16804a') + ';width:' + (assignedTotal ? count / Math.max(1, ...coaches.map(co => displayedSeries.filter(c => assignmentFor(c).includes(co.id)).length)) * 100 : 0) + '%;border-radius:8px';
            track.append(bar);
            row.append(line, track);
            coachRows.append(row);
        });
        weeklySummary.append(coachRows);
    }
    $('hint').textContent = view === 'coach'
        ? `Semaine du ${currentWeek} · Mode ${active} : cliquez sur un cours pour modifier votre disponibilité. Les réponses des autres coachs restent visibles.`
        : 'Vue complète : réponses de tous les coachs. Choisissez un coach pour modifier sa réponse.';
    $('weekTitle').textContent = 'Semaine du ' + currentWeek;
    const board = $('board');
    board.innerHTML = '';
    days.forEach((day, i) => {
        const col = document.createElement('section');
        col.className = 'day';
        const dayHeading = document.createElement('h2');
        dayHeading.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap';
        const dayLabel = document.createElement('span');
        dayLabel.innerHTML = `${day} <span style="font-weight:500;color:#64748b">${dateFr(plusDays(currentWeek, i))}</span>`;
        dayHeading.append(dayLabel);
        const dayDateForAlerts = plusDays(currentWeek, i);
        const dayCancellationReason = getDayCancellationReason(dayDateForAlerts);
        const alertItems = dayCancellationReason
            ? []
            : series
                .filter(x =>
                    !x.is_cancelled &&
                    x.weekday === i + 1 &&
                    x.occurrence_date === dayDateForAlerts
                )
            .map(course => {
            const ex = exceptions.find(e => e.series_id === course.id && e.occurrence_date === course.occurrence_date);
            const assignedIds = getAssignedIds(ex?.overrides);
            if (!assignedIds.length)
                return null;
            // 1. Vérifier s'il y a un coach supprimé ou désactivé parmi les affectés
            const invalidIds = assignedIds.filter(id => !coaches.some(co => co.id === id));
            if (invalidIds.length) {
                return {
                    course,
                    status: "⚠️ Affectation invalide : le cours est affecté à un coach désactivé ou supprimé !",
                    kind: "no"
                };
            }
            // 2. Logique de disponibilité existante
            const assigned = coaches.filter(co => assignedIds.includes(co.id));
            if (!assigned.length)
                return null;
            const relevant = view === 'coach'
                ? assigned.filter(co => co.id === coaches.find(x => x.name === active)?.id)
                : assigned;
            if (!relevant.length)
                return null;
            const problems = relevant
                .map(co => ({ coach: co, status: getStatus(course, co) }))
                .filter(x => x.status !== 'Disponible');
            if (!problems.length)
                return null;
            const status = problems.map(x => x.coach.name + ' : ' + (x.status || 'Pas répondu')).join(', ');
            const kind = problems.some(x => x.status === 'Indisponible')
                ? 'no'
                : problems.some(x => x.status === 'À confirmer')
                    ? 'maybe'
                    : 'none';
            return { course, assigned: relevant, status, kind };
        })
            .filter(Boolean);
        if (alertItems.length && view !== 'manage') {
            const icon = document.createElement('span');
            icon.textContent = '!';
            icon.setAttribute('aria-label', 'Problème de disponibilité sur un ou plusieurs cours attribués');
            icon.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex:0 0 17px;width:17px;height:17px;box-sizing:border-box;border:1.4px solid #b77900;border-radius:50%;color:#b77900;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;line-height:1;cursor:help;margin-left:auto;padding:0';
            const alertDetails = alertItems
                .map(a => `${dateFr(dayDateForAlerts)} · ${a.course.display_name || a.course.course_name} — ${a.status}`)
                .join('\n');
            icon.title = alertDetails;
            icon.setAttribute('role', 'button');
            icon.setAttribute('tabindex', '0');
            icon.setAttribute('aria-expanded', 'false');
            icon.style.cursor = 'pointer';
            const alertWrap = document.createElement('span');
            alertWrap.style.cssText = 'position:relative;display:inline-flex;align-items:center;flex:0 0 17px;margin-left:auto';
            const alertPopup = document.createElement('span');
            alertPopup.textContent = alertDetails;
            alertPopup.style.cssText = 'display:none;position:fixed;z-index:9999;width:max-content;min-width:190px;max-width:calc(100vw - 28px);max-height:60vh;overflow:auto;overflow-wrap:anywhere;white-space:pre-line;background:#fff;border:1px solid #d1d5db;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.18);padding:10px 12px;color:#334155;font-size:12px;font-weight:500;line-height:1.45';
            const toggleAlert = () => {
              const opening = alertPopup.style.display === 'none';
              // Ferme d'abord les autres bulles éventuellement ouvertes
              document.querySelectorAll('.alert-popup-open').forEach(p => {
                  p.style.display = 'none';
                  p.classList.remove('alert-popup-open');
              });
              if (opening) {
                  const r = icon.getBoundingClientRect();
                  alertPopup.style.left = '50%';
                  alertPopup.style.top = (r.top + r.height / 2) + 'px';
                  alertPopup.style.transform = 'translate(-50%,-50%)';
                  alertPopup.classList.add('alert-popup-open');
              }
              alertPopup.style.display = opening ? 'block' : 'none';
              icon.setAttribute('aria-expanded', String(opening));
            };
            icon.addEventListener('click', e => {
                e.stopPropagation();
                toggleAlert();
            });
            icon.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleAlert();
                }
                if (e.key === 'Escape') {
                    alertPopup.style.display = 'none';
                    icon.setAttribute('aria-expanded', 'false');
                }
            });
            document.addEventListener('click', e => {
                if (!alertWrap.contains(e.target)) {
                    alertPopup.style.display = 'none';
                    icon.setAttribute('aria-expanded', 'false');
                }
            });
            alertWrap.append(icon, alertPopup);
            dayHeading.append(alertWrap);
        }
        
        if (view === 'manage') {
            const dayCoursesForDelete = displayedSeries.filter(x =>
                x.weekday === i + 1 &&
                x.occurrence_date === dayDateForAlerts
            );

            const hasCancelledCourses = dayCoursesForDelete.some(
                x => x.is_cancelled && !x.is_overridden
            );

            const activeDayCourses = dayCoursesForDelete.filter(
                x => !x.is_cancelled
            );

            if (hasCancelledCourses) {
                const restoreDay = document.createElement('button');
                restoreDay.type = 'button';
                restoreDay.textContent = '↻';
                restoreDay.title = 'Restaurer les cours annulés de cette journée';
                restoreDay.setAttribute(
                    'aria-label',
                    'Restaurer les cours annulés du ' + day + ' ' + dateFr(dayDateForAlerts)
                );
                restoreDay.style.cssText =
                    'padding:1px 6px;color:#16804a;font-size:19px;font-weight:800;line-height:1';

                restoreDay.onclick = () =>
                    restoreDayOccurrences(dayDateForAlerts, i + 1);

                dayHeading.append(restoreDay);

            } else if (activeDayCourses.length) {
                const deleteDay = document.createElement('button');
                deleteDay.type = 'button';
                deleteDay.textContent = '×';
                deleteDay.title = 'Annuler tous les cours de cette journée';
                deleteDay.setAttribute(
                    'aria-label',
                    'Annuler tous les cours du ' + day + ' ' + dateFr(dayDateForAlerts)
                );
                deleteDay.style.cssText =
                    'padding:1px 6px;color:#9c2525;font-size:16px;line-height:1';

                deleteDay.onclick = () =>
                    cancelDayOccurrences(dayDateForAlerts, i + 1);

                dayHeading.append(deleteDay);
            }
        }

        // Compteur de la Vue complète : indépendant du compteur Coach
        if (view === 'all' && !dayCancellationReason) {
            const dayDate = plusDays(currentWeek, i);
            const dayCourses = displayedSeries.filter(x => x.weekday === i + 1 && x.occurrence_date === dayDate);
            const dayAssigned = dayCourses.filter(x => {
                const e = exceptions.find(z => z.series_id === x.id && z.occurrence_date === x.occurrence_date);
                return getAssignedIds(e?.overrides).length > 0;
            }).length;
            const daily = document.createElement('span');
            daily.style.cssText = 'font-size:11px;font-weight:800;color:' + (dayAssigned === dayCourses.length ? '#166534' : '#475569') + ';background:#f1f5f9;border-radius:6px;padding:4px 6px;white-space:nowrap';
            daily.textContent = dayAssigned + ' / ' + dayCourses.length;
            daily.title = dayAssigned + ' cours affectés sur ' + dayCourses.length + ' cours';
            dayHeading.append(daily);
        }
        // Compteur de la Vue Coach : indépendant du compteur Vue complète
        if (view === 'coach' && !dayCancellationReason) {
            const dayDate = plusDays(currentWeek, i);
            const selected = coaches.find(x => x.name === active);
            const assignedCount = selected
                ? displayedSeries
                    .filter(x => x.weekday === i + 1 && x.occurrence_date === dayDate)
                    .filter(x => {
                    const ex = exceptions.find(e => e.series_id === x.id && e.occurrence_date === x.occurrence_date);
                    return getAssignedIds(ex?.overrides).includes(selected.id);
                }).length
                : 0;
            const counter = document.createElement('span');
            counter.style.cssText = 'font-size:11px;font-weight:800;color:#166534;background:#d9f7e5;border-radius:6px;padding:4px 6px;white-space:nowrap';
            counter.textContent = '★ ' + assignedCount;
            counter.title = assignedCount + ' cours attribué(s) à ce coach ce jour';
            dayHeading.append(counter);
        }
        // On ajoute le titre une seule fois
        col.append(dayHeading);
        // Affichage du motif de fermeture de la journée
        if (dayCancellationReason) {
            const dayNotice = document.createElement('div');
            dayNotice.style.cssText = 'margin:6px 0 9px;padding:9px 11px;border:1px solid #f0d7a1;border-radius:8px;background:#fff8e8;color:#7c4a03;font-size:12px;line-height:1.45';
            const reasonTitle = document.createElement('strong');
            reasonTitle.textContent = 'Pas de cours car : ';
            const reasonText = document.createElement('span');
            reasonText.textContent = dayCancellationReason;
            dayNotice.append(reasonTitle, reasonText);
            col.append(dayNotice);
        }
        displayedSeries
            .filter(c =>
                c.weekday === i + 1 &&
                c.occurrence_date === dayDateForAlerts
            )
            .sort((a, b) => String(a.display_time).localeCompare(String(b.display_time)))
            .forEach(c => {
            const card = document.createElement('article');
            card.className = 'class';
            if (c.is_cancelled) {
                card.classList.add('cancelled-course');
            }
            const occurrenceException = exceptions.find(x => x.series_id === c.id && x.occurrence_date === c.occurrence_date);
            const occurrenceOverrides = occurrenceException?.overrides && typeof occurrenceException.overrides === 'object'
                ? occurrenceException.overrides
                : {};
            const assignedCoachIds = getAssignedIds(occurrenceOverrides);
            const assignedCoachId = assignedCoachIds[0] || null;
            const assignedCoaches = coaches.filter(x => assignedCoachIds.includes(x.id));
            const assignedCoach = assignedCoaches[0];
            const selectedCoach = coaches.find(x => x.name === active);
            if (view === 'coach' && selectedCoach && assignedCoachIds.includes(selectedCoach.id)) {
                card.classList.add('assigned-to-me');
            }
            if ((view === 'all' && assignedCoachIds.length) ||
                (view === 'coach' && selectedCoach && assignedCoachIds.includes(selectedCoach.id))) {
                const activeAssignedCoach = coaches.find(x => x.name === active && assignedCoachIds.includes(x.id));
                const coachForColor = activeAssignedCoach || (view === 'coach' ? selectedCoach : assignedCoach);
                const assignedStatus = coachForColor ? getStatus(c, coachForColor) : '';
                const borderColor = assignedStatus === 'Disponible'
                    ? '#16804a'
                    : assignedStatus === 'Indisponible'
                        ? '#dc2626'
                        : assignedStatus === 'À confirmer'
                            ? '#eab308'
                            : '#9ca3af';
                card.style.border = '3px solid ' + borderColor;
                card.style.background = assignedStatus === 'Disponible' ? '#f0fbf4' : 'white';
            }
            const head = document.createElement('div');
            head.className = 'classhead';
            const name = document.createElement('span');
            name.className = 'name';
            name.textContent = c.display_name;
            const right = document.createElement('span');
            right.style.cssText = 'display:flex;align-items:start;gap:5px';
            const time = document.createElement('span');
            time.className = 'time';
            time.textContent = String(c.display_time).slice(0, 5);
            right.append(time);
            if (view === 'manage' && c.is_cancelled) {
                const cancelledBadge = document.createElement('span');
                cancelledBadge.textContent = 'Annulé';
                cancelledBadge.style.cssText =
                    'font-size:10px;font-weight:800;color:#991b1b;background:#fee2e2;border-radius:5px;padding:3px 6px;white-space:nowrap';

                right.append(cancelledBadge);
            }
            if (view === 'manage' && !c.is_cancelled) {
                name.title = 'Cliquer pour modifier uniquement le nom du cours';
                name.style.cursor = 'pointer';
                name.onclick = () => editCourseField(c, 'name');
                time.title = 'Cliquer pour modifier uniquement l’heure';
                time.style.cursor = 'pointer';
                time.onclick = () => editCourseField(c, 'time');
                const duration = document.createElement('span');
                duration.className = 'time';
                duration.textContent = (Number(c.duration_minutes) || 60) >= 60
                    ? ((Number(c.duration_minutes) || 60) % 60
                        ? Math.floor((Number(c.duration_minutes) || 60) / 60) + ' h ' + ((Number(c.duration_minutes) || 60) % 60) + ' min'
                        : ((Number(c.duration_minutes) || 60) / 60) + ' h')
                    : (Number(c.duration_minutes) || 60) + ' min';
                duration.title = 'Cliquer pour modifier uniquement la durée';
                duration.style.cursor = 'pointer';
                duration.onclick = () => editCourseField(c, 'duration');
                right.append(duration);
                const edit = document.createElement('button');
                edit.textContent = '✎';
                edit.title = 'Modifier le nom, la date, l’heure, la durée ou la récurrence';
                edit.setAttribute('aria-label', 'Modifier le cours');
                edit.style.cssText = 'padding:2px 6px;font-size:15px;line-height:1';
                edit.onclick = () => editCourseSeries(c);
                right.append(edit);
                const del = document.createElement('button');
                del.textContent = '×';
                del.title = 'Supprimer cette occurrence ou cette occurrence et les suivantes';
                del.style.cssText = 'padding:1px 6px;color:#9c2525;font-size:16px;line-height:1';
                del.onclick = () => deleteOccurrence(c);
                right.append(del);
            }
            head.append(name, right);
            card.append(head);
            if (view === 'coach' && !c.is_cancelled) {
                const coach = coaches.find(x => x.name === active);
                const st = coach ? getStatus(c, coach) : '';
                const responseButtons = document.createElement('div');
                responseButtons.style.cssText = 'display:flex;gap:6px;margin-top:6px';
                [
                    { status: 'Disponible', icon: '✓', title: 'Disponible' },
                    { status: 'Indisponible', icon: '✕', title: 'Indisponible' },
                    { status: 'À confirmer', icon: '?', title: 'À confirmer' }
                ].forEach(option => {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'slot ' + cls(st);
                    btn.textContent = option.icon;
                    btn.title = option.title;
                    btn.setAttribute('aria-label', option.title);
                    btn.style.cssText = 'flex:1;width:auto;margin-top:0;text-align:center;font-size:17px;font-weight:800;padding:7px 4px;border-width:' + (st === option.status ? '2px' : '1px') + ';border-color:' + (st === option.status ? 'currentColor' : 'var(--line)') + ';opacity:' + (st && st !== option.status ? '.55' : '1');
                    btn.onclick = () => coach && setStatus(c, coach, option.status);
                    responseButtons.append(btn);
                });
                card.append(responseButtons);
                if (coach && assignedCoachIds.includes(coach.id)) {
                    const withNames = assignedCoaches
                        .filter(x => x.id !== coach.id)
                        .map(x => x.name);
                    const taskRow = document.createElement('div');
                    taskRow.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px';
                    const badge = document.createElement('div');
                    badge.className = 'tag';
                    badge.textContent = '★ Cours à animer';
                    badge.style.cssText = 'display:inline-block;background:#d9f7e5;color:#166534;font-weight:800';
                    const agenda = document.createElement('button');
                    agenda.type = 'button';
                    agenda.textContent = '🗓';
                    agenda.title = 'Ajouter ce cours à Google Agenda';
                    agenda.setAttribute('aria-label', 'Ajouter ce cours à Google Agenda');
                    agenda.style.cssText = 'border:1px solid #cbd5e1;border-radius:6px;background:#fff;padding:3px 7px;cursor:pointer;font-size:15px;line-height:1.2';
                    agenda.onclick = () => {
                        const date = String(c.occurrence_date || '');
                        const time = String(c.display_time || '').slice(0, 5);
                        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
                            notice('Date ou heure du cours invalide.');
                            return;
                        }
                        const start = date.replace(/-/g, '') + 'T' + time.replace(':', '') + '00';
                        const endDate = new Date(date + 'T' + time + ':00');
                        endDate.setMinutes(endDate.getMinutes() + (Number(c.duration_minutes) || 60));
                        const end = endDate.getFullYear()
                            + String(endDate.getMonth() + 1).padStart(2, '0')
                            + String(endDate.getDate()).padStart(2, '0')
                            + 'T'
                            + String(endDate.getHours()).padStart(2, '0')
                            + String(endDate.getMinutes()).padStart(2, '0')
                            + '00';
                        const url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='
                            + encodeURIComponent(c.display_name)
                            + '&dates=' + start + '/' + end
                            + '&ctz=Europe%2FParis';
                        window.open(url, '_blank', 'noopener,noreferrer');
                    };
                    taskRow.append(badge);
                    if (withNames.length) {
                        const withText = document.createElement('span');
                        withText.style.cssText = 'font-size:11px;color:#475569';
                        withText.textContent = 'avec ' + withNames.join(', ');
                        taskRow.append(withText);
                    }
                    taskRow.append(agenda);
                    card.append(taskRow);
                }
                const tags = document.createElement('div');
                tags.className = 'tags';
                coaches
                    .filter(x => x.name !== active && getStatus(c, x))
                    .forEach(x => {
                    const t = document.createElement('span');
                    t.className = 'tag none';
                    t.textContent = x.name + ' · ' + getStatus(c, x);
                    tags.append(t);
                });
                card.append(tags);
            }
            else if (view === 'all') {
                const currentException = exceptions.find(x => x.series_id === c.id && x.occurrence_date === c.occurrence_date);
                const currentOverrides = currentException?.overrides && typeof currentException.overrides === 'object'
                    ? currentException.overrides
                    : {};
                let assignedIds = getAssignedIds(currentOverrides);
                const assignmentArea = document.createElement('div');
                assignmentArea.style.marginTop = '5px';
                const saveAssignments = async (ids) => {
                    const overrides = { ...currentOverrides, assigned_coach_ids: ids };
                    delete overrides.assigned_coach_id;
                    const payload = {
                        series_id: c.id,
                        occurrence_date: c.occurrence_date,
                        is_cancelled: currentException?.is_cancelled || false,
                        overrides,
                        created_by: session.user.id
                    };
                    const { error } = await db
                        .from('course_occurrence_exceptions')
                        .upsert(payload, { onConflict: 'series_id,occurrence_date' });
                    if (error) {
                        notice('Enregistrement des coachs animateurs impossible : ' + error.message);
                        return;
                    }
                    await loadWeek();
                    render();
                };
                // Affichage du mode Édition
                const renderAssignmentEditor = () => {
                    assignmentArea.innerHTML = '';
                    const help = document.createElement('div');
                    help.style.cssText = 'font-size:10px;color:#64748b;margin:0 0 5px';
                    help.textContent = 'Choisissez le ou les coachs, puis cliquez sur Valider.';
                    assignmentArea.append(help);
                    const tags = document.createElement('div');
                    tags.className = 'tags';
                    coaches.forEach(x => {
                        const st = getStatus(c, x);
                        const t = document.createElement('button');
                        t.type = 'button';
                        t.className = 'tag ' + cls(st);
                        t.textContent = x.name + ' · ' + (st || '—');
                        t.title = 'Cliquer pour ' + (assignedIds.includes(x.id) ? 'retirer ' + x.name : 'ajouter ' + x.name) + ' · disponibilité : ' + (st || 'pas répondu');
                        t.style.cssText = 'border:1px solid transparent;cursor:pointer;font:inherit;font-size:10px;padding:4px 6px';
                        if (assignedIds.includes(x.id)) {
                            t.style.outline = '2px solid #16804a';
                            t.style.outlineOffset = '1px';
                            t.textContent = '✓ ' + x.name + ' · ' + (st || '—');
                        }
                        t.onclick = () => {
                            assignedIds = assignedIds.includes(x.id)
                                ? assignedIds.filter(id => id !== x.id)
                                : [...assignedIds, x.id];
                            renderAssignmentEditor();
                        };
                        tags.append(t);
                    });
                    assignmentArea.append(tags);
                    const validate = document.createElement('button');
                    validate.type = 'button';
                    validate.textContent = 'Valider';
                    validate.style.cssText = 'padding:5px 9px;font-size:11px;margin-top:7px';
                    validate.onclick = () => saveAssignments(assignedIds);
                    assignmentArea.append(validate);
                };
                // Affichage du résumé des coachs affectés
                const renderAssignedSummary = () => {
                    assignmentArea.innerHTML = '';
                    const actions = document.createElement('div');
                    actions.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:5px';
                    const badge = document.createElement('div');
                    badge.className = 'tag';
                    badge.style.cssText = 'display:inline-block;margin:0;background:#d9f7e5;color:#166534;font-weight:900;font-size:11px;padding:5px 7px';
                    badge.textContent = '✓ ' + assignedIds.map(id => coaches.find(x => x.id === id)?.name).filter(Boolean).join(' + ');
                    actions.append(badge);
                    const modify = document.createElement('button');
                    modify.textContent = 'Modifier';
                    modify.title = 'Modifier la liste des coachs affectés';
                    modify.style.cssText = 'padding:4px 7px;font-size:10px;margin:0';
                    modify.onclick = () => renderAssignmentEditor();
                    actions.append(modify);
                    assignmentArea.append(actions);
                };
                // Première affectation
                const renderInitialAssignment = () => {
                    assignmentArea.innerHTML = '';
                    const help = document.createElement('div');
                    help.style.cssText = 'font-size:10px;color:#64748b;margin:0 0 5px';
                    help.textContent = 'Première affectation : cliquez directement sur le coach.';
                    assignmentArea.append(help);
                    const tags = document.createElement('div');
                    tags.className = 'tags';
                    coaches.forEach(x => {
                        const st = getStatus(c, x);
                        const t = document.createElement('button');
                        t.type = 'button';
                        t.className = 'tag ' + cls(st);
                        t.textContent = x.name + ' · ' + (st || '—');
                        t.title = 'Cliquer pour assigner ' + x.name;
                        t.style.cssText = 'border:1px solid transparent;cursor:pointer;font:inherit;font-size:10px;padding:4px 6px';
                        t.onclick = () => {
                            assignedIds = [x.id];
                            saveAssignments(assignedIds);
                        };
                        tags.append(t);
                    });
                    assignmentArea.append(tags);
                };
                if (assignedIds.length) {
                    renderAssignedSummary();
                }
                else {
                    renderInitialAssignment();
                }
                card.append(assignmentArea);
            }
            col.append(card);
        });
        board.append(col);
    });
    $('summary').textContent = managing
        ? `${displayedSeries.length} cours affichés · Gestion des cours`
        : `${displayedSeries.length} cours affichés · ${availability.filter(a => a.status === 'Disponible' && a.occurrence_date >= currentWeek && a.occurrence_date <= plusDays(currentWeek, 5)).length} réponses « Disponible »`;
    if (!$('coachManager').classList.contains('hidden')) {
        renderCoachManager();
    }
}
// ============================================================================
// 8. ANNULATION ET RESTAURATION DE TOUS LES COURS D’UNE JOURNÉE
// Les séries récurrentes sont conservées ; les cours ponctuels sont supprimés.
// Le motif de fermeture est enregistré séparément des exceptions de cours.
// ============================================================================
async function cancelDayOccurrences(dayDate, weekday) {
    const dayCourses = series
        .filter(course =>
            course.weekday === weekday &&
            course.occurrence_date === dayDate &&
            !course.is_cancelled
        )
        .sort((a, b) =>
            String(a.display_time).localeCompare(String(b.display_time))
        );

    if (!dayCourses.length) {
        return notice('Aucun cours actif à annuler pour cette journée.');
    }

    const reasonInput = prompt(
        'Pourquoi aucun cours ne sera-t-il assuré le ' + dateFr(dayDate) + ' ?',
        'Jour férié'
    );

    if (reasonInput === null) return;

    const reason = reasonInput.trim();

    if (!reason) {
        return notice('Veuillez saisir le motif de fermeture.');
    }

    const courseList = dayCourses
        .map(course =>
            '• ' +
            String(course.display_time || course.start_time).slice(0, 5) +
            ' – ' +
            (course.display_name || course.course_name)
        )
        .join('\n');

    const confirmation =
        'Confirmer l’annulation de TOUS les ' +
        dayCourses.length +
        ' cours du ' +
        dateFr(dayDate) +
        ' ?\n\n' +
        courseList +
        '\n\nMotif : ' +
        reason +
        '\n\nLes cours seront conservés dans la base de données et pourront être restaurés ultérieurement.';

    if (!confirm(confirmation)) return;

    // Annulation de toutes les occurrences, ponctuelles ou récurrentes.
    const payload = dayCourses.map(course => {
        const existing = exceptions.find(e =>
            e.series_id === course.id &&
            e.occurrence_date === dayDate
        );

        return {
            series_id: course.id,
            occurrence_date: dayDate,
            is_cancelled: true,
            overrides: { ...(existing?.overrides || {}) },
            created_by: session.user.id
        };
    });

    const { error } = await db
        .from('course_occurrence_exceptions')
        .upsert(payload, {
            onConflict: 'series_id,occurrence_date'
        });

    if (error) {
        return notice('Annulation impossible : ' + error.message);
    }

    // Enregistrement indépendant du motif de fermeture.
    const { error: closureError } = await db
        .from('course_day_closures')
        .upsert({
            occurrence_date: dayDate,
            reason,
            created_by: session.user.id
        }, {
            onConflict: 'occurrence_date'
        });

    if (closureError) {
        return notice(
            'Les cours ont été annulés, mais le motif de fermeture n’a pas pu être enregistré : ' +
            closureError.message
        );
    }

    await loadBase();
    await loadWeek();
    render();

    notice(
        dayCourses.length +
        ' cours annulés pour le ' +
        dateFr(dayDate) +
        '. Motif : ' +
        reason
    );
}

async function restoreDayOccurrences(dayDate, weekday) {
    const dayCourses = series
        .filter(course =>
            course.weekday === weekday &&
            course.occurrence_date === dayDate &&
            course.is_cancelled &&
            !course.is_overridden
        );

    if (!dayCourses.length) {
        return notice('Aucun cours annulé à restaurer pour cette journée.');
    }

    const reason = getDayCancellationReason(dayDate) || 'Non précisé';

    const courseList = dayCourses
        .sort((a, b) =>
            String(a.display_time).localeCompare(String(b.display_time))
        )
        .map(course =>
            '• ' +
            String(course.display_time || course.start_time).slice(0, 5) +
            ' – ' +
            (course.display_name || course.course_name)
        )
        .join('\n');

    const confirmation =
        'Restaurer tous les ' +
        dayCourses.length +
        ' cours du ' +
        dateFr(dayDate) +
        ' ?\n\n' +
        courseList +
        '\n\nMotif de fermeture précédent : ' +
        reason +
        '\n\nLes cours redeviendront actifs et leurs commandes de gestion seront rétablies.';

    if (!confirm(confirmation)) return;

    // Réactivation des occurrences en conservant leurs surcharges.
    const payload = dayCourses.map(course => {
        const existing = exceptions.find(e =>
            e.series_id === course.id &&
            e.occurrence_date === dayDate
        );

        return {
            series_id: course.id,
            occurrence_date: dayDate,
            is_cancelled: false,
            overrides: { ...(existing?.overrides || {}) },
            created_by: session.user.id
        };
    });

    const { error } = await db
        .from('course_occurrence_exceptions')
        .upsert(payload, {
            onConflict: 'series_id,occurrence_date'
        });

    if (error) {
        return notice('Restauration des cours impossible : ' + error.message);
    }

    // Suppression du motif de fermeture.
    const { error: closureError } = await db
        .from('course_day_closures')
        .delete()
        .eq('occurrence_date', dayDate);

    if (closureError) {
        return notice(
            'Les cours ont été réactivés, mais le motif de fermeture n’a pas pu être supprimé : ' +
            closureError.message
        );
    }

    await loadBase();
    await loadWeek();
    render();

    notice(
        dayCourses.length +
        ' cours restaurés pour le ' +
        dateFr(dayDate) +
        '.'
    );
}
// ============================================================================
// 9. MODIFICATION DES COURS ET DE LEURS OCCURRENCES
// ============================================================================
function makeModalField(labelText, inputEl) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin-bottom:10px';
    const lab = document.createElement('label');
    lab.textContent = labelText;
    lab.style.cssText = 'font-size:12px;font-weight:700;color:#334155';
    wrap.append(lab, inputEl);
    return wrap;
}

function buildCourseModalUI(c, s) {
    const old = document.getElementById('courseEditModal');
    if (old) old.remove();
    const overlay = document.createElement('div');
    overlay.id = 'courseEditModal';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:14px;z-index:10000';

    const box = document.createElement('div');
    box.style.cssText = 'background:#fff;border-radius:12px;padding:18px;width:100%;max-width:420px;max-height:90vh;overflow:auto;box-shadow:0 10px 25px rgba(0,0,0,.2)';

    const title = document.createElement('h3');
    title.textContent = 'Modifier le cours';
    title.style.cssText = 'margin:0 0 12px;font-size:17px';

    const nameIn = document.createElement('input');
    nameIn.type = 'text';
    nameIn.value = c.display_name || s.course_name;

    const timeIn = document.createElement('input');
    timeIn.type = 'time';
    timeIn.value = String(c.display_time || s.start_time).slice(0, 5);

    const durIn = document.createElement('input');
    durIn.type = 'number';
    durIn.min = '1';
    durIn.max = '1440';
    durIn.value = String(s.duration_minutes || 60);

    box.append(
        title,
        makeModalField('Nom du cours', nameIn),
        makeModalField('Heure de début', timeIn),
        makeModalField('Durée (minutes)', durIn)
    );
    overlay.append(box);
    document.body.append(overlay);
    return { overlay, box, nameIn, timeIn, durIn };
}

function appendScheduleFields(box, c, s) {
    const daySel = document.createElement('select');
    days.forEach((dName, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx + 1);
        opt.textContent = dName;
        if (idx + 1 === s.weekday) opt.selected = true;
        daySel.append(opt);
    });

    const isOneOff = !!(s.end_date && s.end_date === s.start_date);
    const recSel = document.createElement('select');
    [['1', 'Chaque semaine'], ['2', 'Cours ponctuel']].forEach(([val, txt]) => {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = txt;
        if ((isOneOff && val === '2') || (!isOneOff && val === '1')) opt.selected = true;
        recSel.append(opt);
    });

    const startIn = document.createElement('input');
    startIn.type = 'date';
    startIn.value = isOneOff ? (s.start_date || c.occurrence_date) : c.occurrence_date;

    const endIn = document.createElement('input');
    endIn.type = 'date';
    endIn.value = isOneOff ? '' : (s.end_date || '');
    const endWrap = makeModalField('Date de fin facultative', endIn);
    endWrap.style.display = isOneOff ? 'none' : 'flex';

    recSel.onchange = () => {
        endWrap.style.display = recSel.value === '2' ? 'none' : 'flex';
    };
    box.append(
        makeModalField('Jour', daySel),
        makeModalField('Récurrence', recSel),
        makeModalField('Date de début', startIn),
        endWrap
    );
    return { daySel, recSel, startIn, endIn };
}
async function editCourseField(c, field) {
    const s = series.find(x => x.id === c.id);
    if (!s)
        return notice('Cours introuvable. Actualisez la page et réessayez.');
    let value, updates = {}, overrideKey = null, label = '';
    if (field === 'name') {
        const input = prompt('Nouveau nom du cours', c.display_name || s.course_name);
        if (input === null)
            return;
        value = input.trim();
        if (!value)
            return notice('Le nom du cours ne peut pas être vide.');
        if (value === (c.display_name || s.course_name))
            return;
        updates.course_name = value;
        overrideKey = 'override_course_name';
        label = 'Nom';
    }
    else if (field === 'time') {
        const input = prompt('Nouvelle heure de début (HH:MM)', String(c.display_time || s.start_time).slice(0, 5));
        if (input === null)
            return;
        value = input.trim();
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
            return notice('Heure invalide. Format attendu : HH:MM.');
        if (value === String(c.display_time || s.start_time).slice(0, 5))
            return;
        updates.start_time = value + ':00';
        overrideKey = 'override_start_time';
        label = 'Heure';
    }
    else if (field === 'duration') {
        const input = prompt('Nouvelle durée en minutes (nombre entier de 1 à 1440)', String(s.duration_minutes || 60));
        if (input === null)
            return;
        value = Number(input);
        if (!Number.isInteger(value) || value < 1 || value > 1440)
            return notice('Durée invalide. Saisissez un nombre entier entre 1 et 1440 minutes.');
        if (value === Number(s.duration_minutes || 60))
            return;
        updates.duration_minutes = value;
        label = 'Durée';
    }
    else
        return;
    if (!confirm('Modifier uniquement ' + label.toLowerCase() + ' ? Le changement s’appliquera à toute la série de cours, pas seulement à cette occurrence.'))
        return;
    updates.updated_at = new Date().toISOString();
    let updateQuery = db.from('course_series').update(updates).eq('id', s.id);
    // Évite qu'une ancienne ligne strictement identique réapparaisse comme un second cours après renommage.
    if (field === 'name') {
        updateQuery = db.from('course_series').update(updates)
            .eq('course_name', s.course_name).eq('weekday', s.weekday)
            .eq('start_time', s.start_time).eq('duration_minutes', s.duration_minutes);
    }
    const { error } = await updateQuery;
    if (error)
        return notice('Modification de ' + label.toLowerCase() + ' impossible : ' + error.message);
    if (overrideKey) {
        const ex = exceptions.find(x => x.series_id === s.id && x.occurrence_date === c.occurrence_date);
        if (ex && ex.overrides) {
            const overrides = { ...ex.overrides };
            delete overrides[overrideKey];
            const { error: exError } = await db.from('course_occurrence_exceptions').update({ overrides }).eq('series_id', s.id).eq('occurrence_date', c.occurrence_date);
            if (exError) {
                notice(label + ' modifié, mais une ancienne modification locale reste présente : ' + exError.message);
            }
        }
    }
    await loadBase();
    await loadWeek();
    render();
    notice(label + ' modifié.');
}
async function editCourseSeries(c) {
    const s = series.find(x => x.id === c.id);
    if (!s) return notice('Cours introuvable. Actualisez la page et réessayez.');
 
    const { overlay, box, nameIn, timeIn, durIn } = buildCourseModalUI(c, s);
    const { daySel, recSel, startIn, endIn } = appendScheduleFields(box, c, s);
 
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:14px';
 
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Annuler';
    cancelBtn.onclick = () => overlay.remove();
 
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.textContent = 'Enregistrer';
    saveBtn.style.cssText = 'background:#16804a;color:#fff;border-color:#16804a;font-weight:700';
 
    saveBtn.onclick = async () => {
        const name = nameIn.value.trim();
        const t = timeIn.value.trim();
        const duration = Number(durIn.value);
        const weekday = Number(daySel.value);
        const startDate = startIn.value;
        const endDate = recSel.value === '2' ? startDate : (endIn.value.trim() || null);
 
        if (!name) return notice('Le nom du cours ne peut pas être vide.');
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return notice('Heure invalide.');
        if (!Number.isInteger(duration) || duration < 1 || duration > 1440) return notice('Durée invalide.');
        if (!startDate) return notice('Date de début invalide.');
        if (endDate && endDate < startDate) return notice('La date de fin doit être après le début.');
 
        saveBtn.disabled = true;
        saveBtn.textContent = 'Enregistrement…';
 
        const { error } = await db.from('course_series').update({
            course_name: name,
            weekday,
            start_time: t + ':00',
            duration_minutes: duration,
            start_date: startDate,
            end_date: endDate,
            updated_at: new Date().toISOString()
        }).eq('id', s.id);
 
        if (error) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Enregistrer';
            return notice('Modification impossible : ' + error.message);
        }
        const ex = exceptions.find(x => x.series_id === s.id && x.occurrence_date === c.occurrence_date);
        if (ex && ex.overrides) {
            const overrides = { ...ex.overrides };
            delete overrides.override_course_name;
            delete overrides.override_start_time;
            await db.from('course_occurrence_exceptions')
                .update({ overrides })
                .eq('series_id', s.id)
                .eq('occurrence_date', c.occurrence_date);
        }
        overlay.remove();
        await loadBase();
        await loadWeek();
        render();
    };

    actions.append(cancelBtn, saveBtn);
    box.append(actions);
}
async function deleteOccurrence(c) {
    const s = series.find(x => x.id === c.id);
    if (!s)
        return notice('Cours introuvable. Actualisez la page et réessayez.');
    // Un cours ponctuel n'a pas de série à tronquer : demander une simple confirmation puis supprimer le cours.
    const isOneOff = !!s.start_date && !!s.end_date && s.start_date === s.end_date;
    if (isOneOff) {
        if (!confirm(`Supprimer définitivement le cours « ${c.display_name} » du ${dateFr(c.occurrence_date)} ?`)) {
            return;
        }
        // Supprimer d'abord les disponibilités associées.
        const { error: availabilityError } = await db
            .from('coach_availability')
            .delete()
            .eq('series_id', s.id);
        if (availabilityError) {
            return notice('Suppression des disponibilités impossible : ' + availabilityError.message);
        }
        // Supprimer les exceptions associées.
        const { error: exceptionError } = await db
            .from('course_occurrence_exceptions')
            .delete()
            .eq('series_id', s.id);
        if (exceptionError) {
            return notice('Suppression des exceptions impossible : ' + exceptionError.message);
        }
        // Supprimer le cours ponctuel.
        const { error } = await db
            .from('course_series')
            .delete()
            .eq('id', s.id);
        if (error) {
            return notice('Suppression impossible : ' + error.message);
        }
        await loadBase();
        await loadWeek();
        render();
        return;
    }
    const choice = prompt(`Supprimer « ${c.display_name} » (${dateFr(c.occurrence_date)}) :\n\n1 = cette occurrence uniquement\n2 = cette occurrence et toutes les suivantes\n3 = annuler`, '1');
    if (choice === '1') {
        const { error } = await db.from('course_occurrence_exceptions').upsert({ series_id: c.id, occurrence_date: c.occurrence_date, is_cancelled: true, created_by: session.user.id }, { onConflict: 'series_id,occurrence_date' });
        if (error) {
            notice('Suppression impossible : ' + error.message);
            return;
        }
    }
    else if (choice === '2') {
        const s = series.find(x => x.id === c.id);
        if (!s)
            return notice('Cours introuvable. Actualisez la page et réessayez.');
        const last = plusDays(c.occurrence_date, -1);
        if (last < s.start_date) {
            const { error } = await db.from('course_series').delete().eq('id', s.id);
            if (error) {
                notice('Suppression impossible : ' + error.message);
                return;
            }
        }
        else {
            const { error } = await db.from('course_series').update({ end_date: last, updated_at: new Date().toISOString() }).eq('id', s.id);
            if (error) {
                notice('Suppression impossible : ' + error.message);
                return;
            }
        }
    }
    else {
        return;
    }
    await loadWeek();
    render();
    if (!$('courseManager').classList.contains('hidden')) { }
}
$('addCoach').onclick = async () => { const input = $('newCoachName'), emailInput = $('newCoachEmail'), name = input.value.trim(), email = emailInput.value.trim().toLowerCase(); if (!name)
    return notice('Saisissez le nom du coach.'); if (!email || !/^\S+@\S+\.\S+$/.test(email))
    return notice('Saisissez une adresse e-mail valide.'); if (coaches.some(c => c.name.toLowerCase() === name.toLowerCase()))
    return notice('Ce coach existe déjà.'); const { data: created, error } = await db.from('coaches').insert({ name, active: true }).select('id,name').single(); if (error)
    return notice('Ajout du coach impossible : ' + error.message); const { data: existingMember, error: findError } = await db.from('team_members').select('email').eq('email', email).maybeSingle(); if (findError) {
    await db.from('coaches').update({ active: false }).eq('id', created.id);
    return notice('Lecture du compte impossible : ' + findError.message);
} let memberResult; if (existingMember) {
    memberResult = await db.from('team_members').update({ display_name: name, active: true, coach_id: created.id, role: 'coach' }).eq('email', email);
}
else {
    memberResult = await db.from('team_members').insert({ email, display_name: name, active: true, coach_id: created.id, role: 'coach' });
} if (memberResult.error) {
    await db.from('coaches').update({ active: false }).eq('id', created.id);
    return notice('Le profil coach a été créé mais son accès n’a pas pu être enregistré : ' + memberResult.error.message + ' Vérifiez les colonnes et les droits Supabase.');
} input.value = ''; emailInput.value = ''; await loadBase(); render(); notice('Coach ajouté. Son accès est associé à ' + email + '.'); };
async function renderCoachManager() {
    const list = $('coachManageList');
    list.innerHTML = '';
    // Charger tous les profils, y compris les coachs désactivés, pour permettre leur réactivation.
    const [{ data: allCoaches, error: coachesError }, { data: members, error: membersError }, { data: visits, error: visitsError }] = await Promise.all([
        db.from('coaches').select('id,name,active').order('name'),
        db.from('team_members').select('email,display_name,coach_id,role,active'),
        db.from('coach_site_visits').select('user_id,email,last_seen_at')
    ]);
    if (coachesError)
        return notice('Impossible de charger les coachs : ' + coachesError.message);
    if (membersError)
        return notice('Impossible de charger les adresses e-mail : ' + membersError.message);
    if (visitsError)
        console.warn('Historique des visites indisponible :', visitsError.message);
    const visitsByEmail = new Map((visits || []).map(v => [String(v.email || '').toLowerCase(), v.last_seen_at]));
    for (const c of (allCoaches || [])) {
        const member = (members || []).find(m => m.coach_id === c.id);
        const wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex;gap:5px;align-items:center;flex-wrap:wrap;border:1px solid #dbe3ef;border-radius:8px;padding:8px;min-width:min(100%,280px);opacity:' + (c.active ? 1 : .7);
        const info = document.createElement('div');
        info.style.cssText = 'display:flex;flex-direction:column;gap:3px;min-width:180px;flex:1';
        const label = document.createElement('strong');
        label.textContent = c.name + (member ? ' · ' + member.email : ' · e-mail non associé') + (c.active ? '' : ' · DÉSACTIVÉ');
        const visitLabel = document.createElement('span');
        visitLabel.style.cssText = 'font-size:12px;color:#64748b';
        const visitTime = member?.email ? visitsByEmail.get(String(member.email).toLowerCase()) : null;
        visitLabel.textContent = 'Dernière visite : ' + (visitTime ? new Date(visitTime).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'aucune visite enregistrée');
        info.append(label, visitLabel);
        const edit = document.createElement('button');
        edit.textContent = 'Modifier';
        edit.onclick = async () => {
            const n = prompt('Nom du coach :', c.name);
            if (n === null)
                return;
            const name = n.trim();
            if (!name)
                return notice('Le nom ne peut pas être vide.');
            if ((allCoaches || []).some(x => x.name.toLowerCase() === name.toLowerCase() && x.id !== c.id))
                return notice('Ce nom existe déjà.');
            const e = prompt('Adresse e-mail du coach :', member?.email || '');
            if (e === null)
                return;
            const email = e.trim().toLowerCase();
            const parts = email.split('@');
            const validEmail = email.length > 0 &&
                parts.length === 2 &&
                parts[0].length > 0 &&
                parts[1].includes('.') &&
                !parts[1].startsWith('.') &&
                !parts[1].endsWith('.') &&
                !email.includes(' ');
            if (!validEmail) {
                console.log('Adresse rejetée :', JSON.stringify(email));
                return notice('Adresse e-mail invalide : ' + email);
            }
            if ((members || []).some(m => m.email.toLowerCase() === email && m.coach_id !== c.id && m.active))
                return notice('Cette adresse e-mail est déjà associée à un autre profil actif.');
            const { error: coachError } = await db.from('coaches').update({ name, updated_at: new Date().toISOString() }).eq('id', c.id);
            if (coachError)
                return notice('Modification du nom impossible : ' + coachError.message);
            let accessResult;
            if (member) {
                accessResult = await db.from('team_members').update({ email, display_name: name }).eq('coach_id', c.id);
            }
            else {
                accessResult = await db.from('team_members').insert({ email, display_name: name, active: !!c.active, coach_id: c.id, role: 'coach' });
            }
            if (accessResult.error)
                return notice('Le nom a été modifié, mais l’adresse e-mail n’a pas pu être enregistrée : ' + accessResult.error.message);
            // Si le coach modifié est celui actuellement connecté et que son e-mail a changé
            if (session && member && member.email !== email) {
                await db.auth.signOut();
                notice('Votre adresse e-mail a été modifiée. Veuillez vous reconnecter avec votre nouvelle adresse.');
                location.reload();
                return;
            }
            await loadBase();
            render();
            notice('Nom et adresse e-mail mis à jour.');
        };
        wrap.append(info, edit);
        if (c.active) {
            const del = document.createElement('button');
            del.textContent = 'Désactiver';
            del.style.color = '#9c2525';
            del.onclick = async () => {
                if (!confirm(`Désactiver ${c.name} ? Son accès au planning sera coupé, mais ses disponibilités, affectations et réponses historiques seront conservées.`))
                    return;
                if (member) {
                    const { error: memberError } = await db.from('team_members').update({ active: false }).eq('coach_id', c.id);
                    if (memberError)
                        return notice('Désactivation de l’accès impossible : ' + memberError.message);
                }
                const { error } = await db.from('coaches').update({ active: false, updated_at: new Date().toISOString() }).eq('id', c.id);
                if (error) {
                    if (member)
                        await db.from('team_members').update({ active: true }).eq('coach_id', c.id);
                    return notice('Désactivation impossible : ' + error.message);
                }
                await loadBase();
                render();
            };
            wrap.append(del);
            // --- AJOUT : Bouton de Suppression Définitive sécurisée ---
            const hardDel = document.createElement('button');
            hardDel.textContent = 'Supprimer...';
            hardDel.style.color = '#9c2525';
            hardDel.style.fontWeight = 'bold';
            hardDel.onclick = async () => {
                const confirmationName = prompt(`SUPPRESSION DÉFINITIVE\n\nPour supprimer définitivement ${c.name} et toutes ses données (disponibilités, affectations, profil, accès et historique), veuillez saisir exactement son nom ci-dessous :`);
                if (confirmationName !== c.name)
                    return notice('Nom incorrect. Suppression annulée.');
                if (!confirm(`Dernière confirmation : voulez-vous vraiment effacer définitivement ${c.name} de la base de données ?`))
                    return;
                // Suppression dans l'ordre des dépendances Supabase
                await db.from('coach_availability').delete().eq('coach_id', c.id);
                if (member)
                    await db.from('team_members').delete().eq('coach_id', c.id);
                await db.from('coach_site_visits').delete().eq('email', member?.email);
                const { error } = await db.from('coaches').delete().eq('id', c.id);
                if (error)
                    return notice('Erreur lors de la suppression définitive : ' + error.message);
                notice('Le coach et toutes ses données associées ont été supprimés.');
                await loadBase();
                await loadWeek();
                render();
                renderCoachManager();
            };
            wrap.append(hardDel);
            // -----------------------------------------------------------
        }
        else {
            const restore = document.createElement('button');
            restore.textContent = 'Réactiver';
            restore.style.color = '#16804a';
            restore.onclick = async () => {
                if (!confirm(`Réactiver ${c.name} et son accès au planning ?`))
                    return;
                const { error } = await db.from('coaches').update({ active: true, updated_at: new Date().toISOString() }).eq('id', c.id);
                if (error)
                    return notice('Réactivation impossible : ' + error.message);
                if (member) {
                    const { error: memberError } = await db.from('team_members').update({ active: true, display_name: c.name, role: 'coach' }).eq('coach_id', c.id);
                    if (memberError) {
                        await db.from('coaches').update({ active: false }).eq('id', c.id);
                        return notice('Le profil a été réactivé mais son accès n’a pas pu être rétabli : ' + memberError.message);
                    }
                }
                await loadBase();
                render();
            };
            wrap.append(restore);
        }
        list.append(wrap);
    }
}
$('addCourse').onclick = async () => {
    const button = $('addCourse');
    if (button.disabled)
        return;
    const name = $('courseName').value.trim();
    const day = $('courseDay').value;
    const time = $('courseTime').value;
    const type = $('courseType').value;
    const duration = Number($('courseDuration').value);
    if (!name)
        return notice('Saisissez le nom du cours.');
    if (!time)
        return notice('Choisissez une heure.');
    if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
        return notice('Saisissez une durée entière entre 1 et 1440 minutes.');
    }
    const weekday = dayNum(day);
    const base = plusDays(currentWeek, weekday - 1);
    const endDate = type === 'once' ? base : null;
    button.disabled = true;
    button.textContent = 'Vérification…';
    try {
        // Vérifie si la journée est actuellement fermée ou contient des cours annulés restaurables
        const hasClosureReason = !!getDayCancellationReason(base);
        const hasOtherCancelled = series.some(x =>
            x.occurrence_date === base &&
            x.is_cancelled &&
            !x.is_overridden
        );
        const isDayCancelled = hasClosureReason || hasOtherCancelled;

        // Recherche les cours de même nom, jour et heure
        // qui existent réellement à la date choisie.
        const { data: matches, error: checkError } = await db
            .from('course_series')
            .select('id,course_name,weekday,start_time,duration_minutes,start_date,end_date')
            .eq('weekday', weekday)
            .eq('start_time', time + ':00')
            .lte('start_date', base)
            .or('end_date.is.null,end_date.gte.' + base);
        if (checkError) {
            return notice('Vérification des doublons impossible : ' + checkError.message);
        }
        const sameCourses = (matches || []).filter(x => String(x.course_name || '').trim().toLocaleLowerCase('fr') ===
            name.toLocaleLowerCase('fr'));

        // Vérifie quelles occurrences de ces cours sont annulées.
        let cancelledMatches = [];
        if (sameCourses.length) {
            const ids = sameCourses.map(x => x.id);
            const { data: occurrenceExceptions, error: exceptionError } = await db
                .from('course_occurrence_exceptions')
                .select('*')
                .eq('occurrence_date', base)
                .in('series_id', ids);
            if (exceptionError) {
                return notice('Vérification des annulations impossible : ' + exceptionError.message);
            }
            cancelledMatches = sameCourses.filter(course => (occurrenceExceptions || []).some(e => e.series_id === course.id &&
                e.occurrence_date === base &&
                e.is_cancelled));
            const activeMatches = sameCourses.filter(course => !cancelledMatches.some(cancelled => cancelled.id === course.id));

            // Cas 1 : Le cours existait déjà ce jour-là mais avait été annulé
            if (!activeMatches.length && cancelledMatches.length) {
                const restoredCourse = cancelledMatches[0];
                const msg = isDayCancelled
                    ? 'Ce cours a déjà été prévu à cette date, mais la journée a été annulée.\n\n' +
                      'Si vous remettez « ' + name + ' » le ' + dateFr(base) + ' à ' + time + ', la journée redeviendra un jour normal : le motif de fermeture sera effacé et il ne sera plus possible de restaurer les autres cours annulés de ce jour.\n\n' +
                      'Continuer ?'
                    : 'Ce cours a déjà été prévu à cette date, mais son occurrence a été annulée.\n\n' +
                      'Voulez-vous remettre le cours « ' + name + ' » le ' + dateFr(base) + ' à ' + time + ' ?';

                if (!confirm(msg))
                    return;

                const existingException = occurrenceExceptions.find(e => e.series_id === restoredCourse.id &&
                    e.occurrence_date === base);
                const overrides = { ...(existingException?.overrides || {}) };
                delete overrides.cancellation_reason;
                delete overrides.day_overridden;

                const { error: restoreError } = await db
                    .from('course_occurrence_exceptions')
                    .upsert({
                        series_id: restoredCourse.id,
                        occurrence_date: base,
                        is_cancelled: false,
                        overrides,
                        created_by: session.user.id
                    }, { onConflict: 'series_id,occurrence_date' });
                if (restoreError) {
                    return notice('Restauration du cours impossible : ' + restoreError.message);
                }

                // Réouvre la journée et verrouille tous les autres cours restés annulés ce jour-là
                const clearError = await finalizeDayAsNormal(base);
                $('courseName').value = '';
                await loadBase();
                await loadWeek();
                render();
                if (clearError) {
                    notice('Cours restauré, mais la journée n’a pas pu être entièrement réinitialisée : ' + clearError);
                }
                else {
                    notice('Cours restauré. La journée est redevenue un jour normal.');
                }
                return;
            }

            // Un cours actif existe déjà : le doublon est autorisé uniquement après confirmation.
            if (activeMatches.length) {
                const accepted = confirm('Attention vous allez ajouter deux fois le même cours, êtes-vous sûr ?\n\n' +
                    name + ' · ' + day + ' · ' + time);
                if (!accepted)
                    return;
            }
        }

        // Cas 2 : Création d'un tout nouveau cours sur une journée actuellement annulée
        if (isDayCancelled) {
            const confirmReset = confirm(
                'Cette journée est actuellement annulée.\n\n' +
                'Si vous ajoutez ce cours, la journée redeviendra un jour normal : le motif de fermeture sera effacé et il ne sera plus possible de restaurer les anciens cours de ce jour.\n\n' +
                'Continuer ?'
            );
            if (!confirmReset)
                return;
        }

        // Création du nouveau cours.
        const row = {
            course_name: name,
            weekday,
            start_time: time + ':00',
            duration_minutes: duration,
            start_date: base,
            end_date: endDate,
            active: true,
            created_by: session.user.id
        };
        const { error } = await db
            .from('course_series')
            .insert(row);
        if (error) {
            return notice('Ajout impossible : ' + error.message);
        }

        // Réouvre la journée et désactive définitivement la restauration des anciens cours.
        const clearReasonError = await finalizeDayAsNormal(base);
        $('courseName').value = '';
        await loadBase();
        await loadWeek();
        render();
        if (clearReasonError) {
            notice('Cours ajouté, mais la journée n’a pas pu être entièrement réinitialisée : ' + clearReasonError);
        }
        else {
            notice('Cours ajouté. La journée est redevenue un jour normal.');
        }
    }
    finally {
        button.disabled = false;
        button.textContent = '+ Ajouter le cours';
    }
};

// ============================================================================
// 10. REPRISE DE SESSION, ÉTAT DU RÉSEAU ET SERVICE WORKER
// ============================================================================
$('retrySession').addEventListener('click', () => { if (navigator.onLine === false) {
    $('loginMsg').textContent = 'Le téléphone semble toujours hors ligne. Réessayez dès que la connexion revient.';
    return;
} $('loginMsg').textContent = 'Vérification de la session…'; init(); });
window.addEventListener('online', () => { if (session && $('loginPanel').classList.contains('hidden') === false) {
    $('loginMsg').textContent = 'Réseau rétabli : vérification de votre session…';
    init();
} });
db.auth.onAuthStateChange((_event, s) => { session = s; if (s)
    setTimeout(() => init(), 0); });
init();
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./service-worker.js', {
            scope: './'
        })
        .then(reg => console.log('Service Worker enregistré !', reg))
        .catch(err => console.log('Échec de l\'enregistrement :', err));
    });
}
