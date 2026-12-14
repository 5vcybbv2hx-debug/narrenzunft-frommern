import HaesordnungTab from '@/components/sparten/HaesordnungTab';
import TeilzahlungModal, { parseZahlungen } from '@/components/sparten/TeilzahlungModal';
import MarktplatzTab from '@/components/sparten/MarktplatzTab';
import ElternInfoTab from '@/components/sparten/ElternInfoTab';
import WartelisteTab from '@/components/sparten/WartelisteTab';
import HaesteilVergessenKarte from '@/components/sparten/HaesteilVergessenKarte';
import DateSelect from '../components/ui/DateSelect';
import { useSwipe } from '@/hooks/useSwipe';
import TeilnehmerTab from '@/components/sparten/TeilnehmerTab';
import GruppenMitgliederListe from '@/components/sparten/GruppenMitgliederListe';
import TanzTab from '@/components/sparten/TanzTab';
import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { syncVerantwortliche } from '@/lib/spartenSync';
import { useAuth } from '@/lib/AuthContext';
import { isAdmin, effektiveRolle } from '@/lib/roles';
import { Drama,

  Calendar, Clock, MapPin, Plus, Users, Wallet, 
  Send, Edit, Trash2, 
  Check, X, AlertCircle, MessageSquare, Repeat,
  Euro, UserCheck, ArrowLeft, Save, Phone, MessageCircle, Search, User
, Info , Store , Shirt , Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmProvider';
import MobileSelect from '@/components/MobileSelect';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import PullToRefreshIndicator from '@/components/PullToRefreshIndicator';
import GruppeBearbeitenModal from '@/components/sparten/GruppeBearbeitenModal';

function formatPhoneForTel(phone) {
  if (!phone) return null;
  return phone.replace(/[^\d+]/g, '');
}

function formatPhoneForWhatsApp(phone) {
  if (!phone) return null;
  let cleaned = phone.replace(/[^\d]/g, '');
  if (cleaned.startsWith('00')) cleaned = cleaned.substring(2);
  if (cleaned.startsWith('0')) cleaned = '49' + cleaned.substring(1);
  return cleaned;
}

export default function SpartenDashboard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  // Core State
  const [gruppe, setGruppe] = useState(null);
  const [mitglieder, setMitglieder] = useState([]);
  const [teilnehmerListe, setTeilnehmerListe] = useState([]);
  const [termine, setTermine] = useState([]);
  const [auslagen, setAuslagen] = useState([]);
  const [alleMitglieder, setAlleMitglieder] = useState([]);
  const [myMitglied, setMyMitglied] = useState(null);
  const [splatHistorie, setSplatHistorie] = useState([]);
  const [verwandtschaften, setVerwandtschaften] = useState([]);
  // Probe-Abmeldung & Anwesenheit (Tanzgruppen)
  const [probeTeilnahmen, setProbeTeilnahmen] = useState([]);
  const [abmeldeForm, setAbmeldeForm] = useState(null); // { termin_id, mitglied_id, name, grund }
  const [anwesenheitTermin, setAnwesenheitTermin] = useState(null);
  const [anwesenheitListe, setAnwesenheitListe] = useState([]);
  const [anwesenheitSpeichert, setAnwesenheitSpeichert] = useState(false);
  const [abmeldeschlussWert, setAbmeldeschlussWert] = useState(null); // null = noch nicht geladen
  const [abmeldeschlussSpeichert, setAbmeldeschlussSpeichert] = useState(false);
  const [zeigeAnalyse, setZeigeAnalyse] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('uebersicht');

  // Modals & Forms State
  const [showTerminModal, setShowTerminModal] = useState(false);
  const [editingTermin, setEditingTermin] = useState(null);
  const [terminForm, setTerminForm] = useState({
    titel: '',
    typ: 'Probe',
    datum: '',
    uhrzeit: '',
    endzeit: '',
    ort: '',
    beschreibung: '',
    wiederkehrend: false,
    intervall_typ: 'woechentlich',
    enddatum: ''
  });

  const [showAuslageModal, setShowAuslageModal] = useState(false);
  const [teilzahlungAuslage, setTeilzahlungAuslage] = useState(null);
  const [editingAuslage, setEditingAuslage] = useState(null);
  const [auslageForm, setAuslageForm] = useState({
    mitglied_id: '',
    betrag: '',
    beschreibung: '',
    datum: '',
    typ: 'Einzelerstattung',
    notizen: '',
    verpflichteter_id: '',
    selectedAnteile: {} // { mitgliedId: boolean }
  });

  const [showVerantwortlicherModal, setShowVerantwortlicherModal] = useState(false);
  const [verantwortlicheSelection, setVerantwortlicheSelection] = useState({}); // { mitgliedId: boolean }
  const [showGruppeModal, setShowGruppeModal] = useState(false);
  const [memberSearchTerm, setMemberSearchTerm] = useState('');
  const [savingVerantwortliche, setSavingVerantwortliche] = useState(false);

  // Spartenleiter-Historie (Admin-Bearbeitung)
  const [showHistorieModal, setShowHistorieModal] = useState(false);
  const [histEditingId, setHistEditingId] = useState(null); // null = neuer Eintrag
  const [histForm, setHistForm] = useState({ modus: 'mitglied', mitglied_id: '', mitglied_name: '', von_datum: '', bis_datum: '' });
  const [histSearchTerm, setHistSearchTerm] = useState('');
  const [savingHistorie, setSavingHistorie] = useState(false);

  const [nachrichtText, setNachrichtText] = useState('');
  const [nachrichtStatus, setNachrichtStatus] = useState(null);

  // Load Data function
  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);

      // Load main group
      const g = await base44.entities.Haesgruppe.get(id);
      if (!g) {
        throw new Error('Gruppe nicht gefunden.');
      }
      setGruppe(g);

      // Fetch all members to filter locally (guarantees correct inclusion across all fields)
      const allMembers = await base44.entities.Mitglied.list('nachname', 1000);
      setAlleMitglieder(allMembers);

      // Filter members belonging to this group
      const gruppenMitglieder = allMembers.filter(m => 
        !m.archiviert && (m.haesgruppe_id === id || (m.haesgruppen_ids && m.haesgruppen_ids.includes(id)))
      );
      setMitglieder(gruppenMitglieder);

      // Bei Tanzgruppen SIND die GruppenTeilnehmer die Mitglieder-Liste
      // (Mitgliedsprofile zeigen dort auf die Häs-Gruppe, nicht auf die
      // Tanzgruppe). Für Statistik-Kachel und Anzeige mitladen.
      if (g.typ === 'Tanzgruppe') {
        try {
          const tn = await base44.entities.GruppenTeilnehmer.filter({ haesgruppe_id: id });
          setTeilnehmerListe(tn || []);
        } catch (e) {
          console.error(e);
        }
      }
      if (g.typ === 'Tanzgruppe') {
        try {
          const pt = await base44.entities.ProbeTeilnahme.filter({ haesgruppe_id: id });
          setProbeTeilnahmen(pt || []);
        } catch (e) {
          console.warn('ProbeTeilnahme nicht verfügbar:', e);
        }
      }

      // Spartenleiter-Historie (Amtszeiten) laden — darf das Laden der
      // Gruppe niemals blockieren (z. B. wenn Entität noch nicht bereit)
      let hist = [];
      try {
        hist = await base44.entities.SpartenleiterHistorie.filter({ haesgruppe_id: id }) || [];

        // Self-Healing: Aktuelle Verantwortliche ohne offene Amtszeit nachtragen
        // (dokumentiert den Bestand, falls die Zuweisung vor Einführung der Historie erfolgte)
        if (isAdmin(user)) {
          const aktuelleV = (g.verantwortliche_ids || []).filter(vId => allMembers.some(m => m.id === vId));

          // Self-Healing (2): Profil-Konsistenz reparieren — falls der zentrale Sync
          // bei der Zuweisung nicht griff (z. B. still fehlgeschlagen), app_rolle
          // und spartenleiter_haesgruppen_ids hier nachziehen. Vorstände/Kassierer
          // werden nicht degradiert, nur einfache Mitglieder befördert.
          const patches = [];
          for (const vId of aktuelleV) {
            const m = allMembers.find(x => x.id === vId);
            if (!m) continue;
            const ids = m.spartenleiter_haesgruppen_ids || (m.spartenleiter_haesgruppe_id ? [m.spartenleiter_haesgruppe_id] : []);
            const patch = {};
            if (!ids.includes(id)) patch.spartenleiter_haesgruppen_ids = [...new Set([...ids, id])];
            if ((m.app_rolle || 'mitglied') === 'mitglied') patch.app_rolle = 'spartenleiter';
            if (Object.keys(patch).length > 0) patches.push({ id: m.id, ...patch });
          }
          if (patches.length > 0) {
            try {
              await base44.entities.Mitglied.bulkUpdate(patches);
            } catch (e) {
              console.error('Self-Healing (Profil) fehlgeschlagen:', e);
            }
          }

          const fehlende = aktuelleV.filter(vId => !hist.some(h => h.mitglied_id === vId && !h.bis_datum));
          if (fehlende.length > 0) {
            const heute = new Date().toISOString();
            await Promise.all(fehlende.map(vId => {
              const m = allMembers.find(x => x.id === vId);
              return base44.entities.SpartenleiterHistorie.create({
                mitglied_id: vId,
                mitglied_name: [m.vorname, m.nachname].filter(Boolean).join(' '),
                haesgruppe_id: id,
                haesgruppe_name: g.name || '',
                von_datum: heute,
                bis_datum: '',
              }).catch(() => {});
            }));
            const erg = await base44.entities.SpartenleiterHistorie.filter({ haesgruppe_id: id });
            hist.push(...(erg || []).filter(h2 => !hist.some(h3 => h3.id === h2.id)));
          }
        }
      } catch (histErr) {
        console.warn('Spartenleiter-Historie nicht verfügbar:', histErr);
        hist = [];
      }

      setSplatHistorie([...hist].sort((a, b) => (b.von_datum || '').localeCompare(a.von_datum || '')));

      // Fetch appointments and expenses
      const t = await base44.entities.SpartenTermin.filter({ haesgruppe_id: id });
      setTermine(t || []);

      const a = await base44.entities.SpartenAuslage.filter({ haesgruppe_id: id });
      setAuslagen(a || []);

      // Current user's Mitglied record
      if (user) {
        const myMitgliedRecord = (await base44.entities.Mitglied.filter({ user_id: user.id }))[0];
        setMyMitglied(myMitgliedRecord || null);
        // Verwandtschaft (Kinder) für Eltern-Info-Sichtbarkeit laden
        if (myMitgliedRecord) {
          try {
            const verw = await base44.entities.Verwandtschaft.filter({
              mitglied_id: myMitgliedRecord.id,
              beziehung: 'Kind'
            });
            setVerwandtschaften(verw || []);
          } catch (e) {
            console.warn('Verwandtschaft konnte nicht geladen werden:', e);
            setVerwandtschaften([]);
          }
        }
      }
    } catch (err) {
      console.error('Fehler beim Laden des Sparten-Dashboards:', err);
      setError(err.message || 'Fehler beim Laden der Daten.');
    } finally {
      setLoading(false);
    }
  };

  // Pull-to-Refresh (Vorgabe Pierre 19.11.): fehlte auf dieser Seite.
  const { pullDistance, refreshing } = usePullToRefresh(async () => { await loadData(); });

  useEffect(() => {
    if (id) {
      loadData();
    }
  }, [id, user]);

  // Eigene Mitglieds-ID: bevorzugt der geladene Datensatz, sonst die vom
  // Backend beim Login gelieferte ID (funktioniert auch, wenn der direkte
  // Mitglieder-Read per RLS blockiert ist).
  const meineMitgliedId = myMitglied?.id || user?._mitglied?.id || null;

  // Compute permissions
  const canEdit = useMemo(() => {
    if (!user || !meineMitgliedId) return false;
    if (isAdmin(user) || effektiveRolle(user) === 'vorstand' || effektiveRolle(user) === 'stellv_vorstand') return true;
    // Gruppenverantwortung schlägt die Login-Rolle: wer in verantwortliche_ids
    // steht, arbeitet in seiner Gruppe (die Backend-Functions prüfen genauso).
    const verantwortlicheIds = gruppe?.verantwortliche_ids?.length
      ? gruppe.verantwortliche_ids
      : (gruppe?.verantwortlicher_id ? [gruppe.verantwortlicher_id] : []);
    if (verantwortlicheIds.includes(meineMitgliedId)) return true;
    const meineGruppen = myMitglied?.spartenleiter_haesgruppen_ids || user?._mitglied?.spartenleiter_haesgruppen_ids || [];
    if (effektiveRolle(user) === 'spartenleiter' && meineGruppen.includes(id)) return true;
    return false;
  }, [user, myMitglied, meineMitgliedId, id, gruppe]);

  // Gruppen-Verantwortliche (verantwortliche_ids) — unabhängig vom Sync-Zustand
  // der Login-Rolle. Spiegelt exakt die Autorisierung der Backend-Functions
  // Personen-Pool für Auslagen & Umlagen: Bei Tanzgruppen sind die Mitglieder
  // die aktiven Teilnehmer:innen (Roster via haesgruppe_id wäre leer), sonst der
  // klassische Gruppen-Roster.
  const auslagenPersonen = useMemo(() => {
    if (gruppe?.typ === 'Tanzgruppe') {
      const aktivIds = new Set(
        (teilnehmerListe || []).filter(t => t.aktiv !== false).map(t => t.mitglied_id)
      );
      return alleMitglieder.filter(m => aktivIds.has(m.id));
    }
    return mitglieder;
  }, [gruppe, teilnehmerListe, alleMitglieder, mitglieder]);

  // (z. B. verwalteGruppenTeilnehmer), die ebenfalls auf verantwortliche_ids prüfen.
  const istGruppenVerantwortlicher = useMemo(() => {
    if (!gruppe || !meineMitgliedId) return false;
    const ids = gruppe.verantwortliche_ids || (gruppe.verantwortlicher_id ? [gruppe.verantwortlicher_id] : []);
    return ids.includes(meineMitgliedId);
  }, [gruppe, meineMitgliedId]);

  // Gruppen-Zugehörigkeit: aktive:r Teilnehmer:in (Tanzgruppen) bzw. Roster-Mitglied.
  // Gruppeninterne Tabs (Häsordnung, Mitglieder, Tanz, Info, Marktplatz) sehen nur
  // Gruppen-Angehörige — nicht Mitglieder anderer Gruppen.
  const istGruppenMitglied = useMemo(() => {
    if (!gruppe || !meineMitgliedId) return false;
    if (gruppe.typ === 'Tanzgruppe') {
      return (teilnehmerListe || []).some(t => t.mitglied_id === meineMitgliedId && t.aktiv !== false);
    }
    return (mitglieder || []).some(m => m.id === meineMitgliedId);
  }, [gruppe, meineMitgliedId, teilnehmerListe, mitglieder]);

  // Sichtbarkeit für gruppeninterne Inhalte: Angehörige, Verantwortliche oder Verwaltung
  const kannGruppeIntern = canEdit || istGruppenVerantwortlicher || istGruppenMitglied;

  // ── Probe-Abmeldung & Anwesenheit (Tanzgruppen) ──
  useEffect(() => {
    if (gruppe && abmeldeschlussWert === null) setAbmeldeschlussWert(gruppe.abmeldeschluss_uhrzeit || '');
  }, [gruppe, abmeldeschlussWert]);

  const heuteISO = new Date().toISOString().slice(0, 10);
  const istZukuenftigeProbe = (t) => t.typ === 'Probe' && (!t.datum || t.datum >= heuteISO);
  const kindTeilnehmer = useMemo(() => {
    const kindIds = new Set((verwandtschaften || []).map(v => v.verwandter_id));
    return (auslagenPersonen || []).filter(m => kindIds.has(m.id) && m.id !== myMitglied?.id);
  }, [verwandtschaften, auslagenPersonen, myMitglied]);

  const teilnahmeFuer = (terminId, mitgliedId) =>
    (probeTeilnahmen || []).find(p => p.termin_id === terminId && p.mitglied_id === mitgliedId);

  const probeAktion = async (payload, fehlerText) => {
    try {
      await base44.functions.invoke('verwalteProbeTeilnahme', payload);
      const pt = await base44.entities.ProbeTeilnahme.filter({ haesgruppe_id: id });
      setProbeTeilnahmen(pt || []);
      return true;
    } catch (e) {
      console.error('ProbeTeilnahme:', e);
      setError(fehlerText + ': ' + (e?.response?.data?.error || e?.message || 'unbekannter Fehler'));
      return false;
    }
  };

  const abmeldeFormSenden = async () => {
    if (!abmeldeForm) return;
    const ok = await probeAktion(
      { aktion: 'abmelden', termin_id: abmeldeForm.termin_id, mitglied_id: abmeldeForm.mitglied_id, grund: abmeldeForm.grund || '' },
      'Abmelden fehlgeschlagen'
    );
    if (ok) setAbmeldeForm(null);
  };

  const abmeldungZuruecknehmen = async (terminId, mitgliedId) => {
    await probeAktion({ aktion: 'abmeldung_loeschen', termin_id: terminId, mitglied_id: mitgliedId }, 'Rücknahme fehlgeschlagen');
  };

  const oeffneAnwesenheit = (termin) => {
    setAnwesenheitTermin(termin);
    setAnwesenheitListe((auslagenPersonen || []).map(m => {
      const pt = teilnahmeFuer(termin.id, m.id);
      return {
        mitglied_id: m.id,
        name: String(m.vorname || '') + ' ' + String(m.nachname || '').trim(),
        abgemeldet: !!(pt && pt.abgemeldet),
        grund: (pt && pt.grund) || '',
        anwesend: !!(pt && pt.anwesend === true),
      };
    }));
  };

  const abmeldeschlussSpeichern = async () => {
    setAbmeldeschlussSpeichert(true);
    try {
      await base44.functions.invoke('verwalteProbeTeilnahme', {
        aktion: 'abmeldeschluss_setzen', haesgruppe_id: id, uhrzeit: (abmeldeschlussWert || '').trim(),
      });
      setGruppe(g => ({ ...g, abmeldeschluss_uhrzeit: (abmeldeschlussWert || '').trim() }));
    } catch (e) {
      console.error('Abmelde-Schluss:', e);
      setError('Abmelde-Schluss speichern fehlgeschlagen: ' + (e?.response?.data?.error || e?.message || 'unbekannter Fehler'));
    }
    setAbmeldeschlussSpeichert(false);
  };

  const anwesenheitSpeichern = async () => {
    setAnwesenheitSpeichert(true);
    const ok = await probeAktion(
      { aktion: 'anwesenheit_setzen', termin_id: anwesenheitTermin.id,
        eintraege: anwesenheitListe.map(a => ({ mitglied_id: a.mitglied_id, anwesend: a.anwesend })) },
      'Anwesenheit speichern fehlgeschlagen'
    );
    setAnwesenheitSpeichert(false);
    if (ok) setAnwesenheitTermin(null);
  };

  // Eltern eines aktiven Teilnehmers der Gruppe (Eltern-Info-Tab).
  // Tanzgruppen: aktive Teilnehmer:innen, sonst der Roster der Gruppe.
  const istElternVonTeilnehmer = useMemo(() => {
    if (!myMitglied || !verwandtschaften.length) return false;
    const kinderIds = new Set(verwandtschaften.map(v => v.verwandter_id));
    if (kinderIds.size === 0) return false;
    if (gruppe?.typ === 'Tanzgruppe') {
      return (teilnehmerListe || []).some(t => kinderIds.has(t.mitglied_id) && t.aktiv !== false);
    }
    return (mitglieder || []).some(m => kinderIds.has(m.id));
  }, [myMitglied, verwandtschaften, gruppe, teilnehmerListe, mitglieder]);

  // Tab 1: stats computation
  const stats = useMemo(() => {
    const mitgliederCount = gruppe?.typ === 'Tanzgruppe'
      ? teilnehmerListe.filter(t => t.aktiv !== false).length
      : mitglieder.length;
    
    // Find next upcoming appointment
    const nowStr = new Date().toISOString().split('T')[0];
    const upcoming = termine
      .filter(t => t.datum >= nowStr)
      .sort((a, b) => a.datum.localeCompare(b.datum));
    const naechsterTermin = upcoming.length > 0 ? upcoming[0].datum : 'Keiner';

    // Offene Auslagen
    const offene = auslagen.filter(a => a.status === 'Offen');
    const offeneCount = offene.length;
    const offeneSum = offene.reduce((sum, a) => sum + (Number(a.betrag) || 0), 0);

    return {
      mitgliederCount,
      naechsterTermin,
      offeneCount,
      offeneSum,
      whatsappStatus: 'Verbunden'
    };
  }, [mitglieder, termine, auslagen, gruppe, teilnehmerListe]);

  // Termine Handlers
  const handleOpenTerminModal = (termin = null) => {
    if (termin) {
      setEditingTermin(termin);
      setTerminForm({
        titel: termin.titel || '',
        typ: termin.typ || 'Probe',
        datum: termin.datum || '',
        uhrzeit: termin.uhrzeit || '',
        endzeit: termin.endzeit || '',
        ort: termin.ort || '',
        beschreibung: termin.beschreibung || '',
        wiederkehrend: termin.wiederkehrend || false,
        intervall_typ: termin.intervall_typ || 'woechentlich',
        enddatum: termin.enddatum || ''
      });
    } else {
      setEditingTermin(null);
      setTerminForm({
        titel: '',
        typ: 'Probe',
        datum: '',
        uhrzeit: '',
        endzeit: '',
        ort: '',
        beschreibung: '',
        wiederkehrend: false,
        intervall_typ: 'woechentlich',
        enddatum: ''
      });
    }
    setShowTerminModal(true);
  };

  const handleSaveTermin = async (e) => {
    e.preventDefault();
    if (!canEdit) return;
    try {
      const payload = {
        haesgruppe_id: id,
        titel: terminForm.titel,
        typ: terminForm.typ,
        datum: terminForm.datum,
        uhrzeit: terminForm.uhrzeit,
        endzeit: terminForm.endzeit,
        ort: terminForm.ort,
        beschreibung: terminForm.beschreibung,
        wiederkehrend: terminForm.wiederkehrend,
        intervall_typ: terminForm.wiederkehrend ? terminForm.intervall_typ : undefined,
        enddatum: terminForm.wiederkehrend ? terminForm.enddatum : undefined
      };

      if (editingTermin) {
        await base44.entities.SpartenTermin.update(editingTermin.id, payload);
      } else {
        await base44.entities.SpartenTermin.create(payload);
      }
      setShowTerminModal(false);
      toast.success(editingTermin ? 'Termin aktualisiert' : 'Termin erstellt');
      loadData();
    } catch (err) {
      toast.error('Fehler beim Speichern des Termins: ' + err.message);
    }
  };

  const handleDeleteTermin = async (terminId) => {
    if (!canEdit) return;
    if (!(await confirmDialog('Möchtest du diesen Termin wirklich löschen?'))) return;
    try {
      await base44.entities.SpartenTermin.delete(terminId);
      toast.success('Termin gelöscht');
      loadData();
    } catch (err) {
      toast.error('Fehler beim Löschen: ' + err.message);
    }
  };
  // Auslagen Handlers
  const handleOpenAuslageModal = (auslage = null) => {
    if (auslage) {
      setEditingAuslage(auslage);
      const initialSelected = {};
      if (auslage.anteile) {
        Object.keys(auslage.anteile).forEach(mId => {
          initialSelected[mId] = true;
        });
      }
      setAuslageForm({
        mitglied_id: auslage.mitglied_id || '',
        verpflichteter_id: auslage.verpflichteter_id || '',
        betrag: auslage.betrag || '',
        beschreibung: auslage.beschreibung || '',
        datum: auslage.datum || '',
        typ: auslage.typ || 'Einzelerstattung',
        notizen: auslage.notizen || '',
        selectedAnteile: initialSelected
      });
    } else {
      setEditingAuslage(null);
      const defaultMitgliedId = auslagenPersonen[0]?.id || '';
      const initialSelected = {};
      auslagenPersonen.forEach(m => {
        initialSelected[m.id] = true;
      });

      setAuslageForm({
        mitglied_id: defaultMitgliedId,
        betrag: '',
        beschreibung: '',
        datum: new Date().toISOString().split('T')[0],
        typ: 'Einzelerstattung',
        notizen: '',
        selectedAnteile: initialSelected
      });
    }
    setShowAuslageModal(true);
  };

  const handleSaveAuslage = async (e) => {
    e.preventDefault();
    if (!canEdit) return;
    try {
      const selectedIds = Object.keys(auslageForm.selectedAnteile).filter(k => auslageForm.selectedAnteile[k]);
      
      let anteile = null;
      if (auslageForm.typ === 'Umlage' && selectedIds.length > 0) {
        const betragProPerson = Number(auslageForm.betrag) / selectedIds.length;
        anteile = {};
        selectedIds.forEach(mId => {
          anteile[mId] = {
            betrag: Number(betragProPerson.toFixed(2)),
            bezahlt: false
          };
        });
      }

      const payload = {
        haesgruppe_id: id,
        mitglied_id: auslageForm.mitglied_id,
        betrag: Number(auslageForm.betrag),
        beschreibung: auslageForm.beschreibung,
        datum: auslageForm.datum,
        typ: auslageForm.typ,
        notizen: auslageForm.notizen,
        anteile: anteile,
        verpflichteter_id: auslageForm.verpflichteter_id || undefined
      };

      if (editingAuslage) {
        await base44.entities.SpartenAuslage.update(editingAuslage.id, payload);
      } else {
        await base44.entities.SpartenAuslage.create(payload);
      }
      setShowAuslageModal(false);
      toast.success(editingAuslage ? 'Auslage aktualisiert' : 'Auslage erstellt');
      loadData();
    } catch (err) {
      toast.error('Fehler beim Speichern der Auslage: ' + err.message);
    }
  };

  const handleUpdateAuslageStatus = async (auslage, newStatus) => {
    if (!canEdit) return;
    try {
      await base44.entities.SpartenAuslage.update(auslage.id, {
        status: newStatus,
        erstattungsdatum: newStatus === 'Erstattet' ? new Date().toISOString().split('T')[0] : undefined
      });
      loadData();
    } catch (err) {
      toast.error('Fehler beim Aktualisieren des Status: ' + err.message);
    }
  };

  const handleToggleAnteilBezahlt = async (auslage, mitgliedId) => {
    if (!canEdit) return;
    try {
      const updatedAnteile = { ...auslage.anteile };
      if (updatedAnteile[mitgliedId]) {
        updatedAnteile[mitgliedId] = {
          ...updatedAnteile[mitgliedId],
          bezahlt: !updatedAnteile[mitgliedId].bezahlt
        };
      }
      await base44.entities.SpartenAuslage.update(auslage.id, {
        anteile: updatedAnteile
      });
      loadData();
    } catch (err) {
      toast.error('Fehler beim Aktualisieren des Umlagenstatus: ' + err.message);
    }
  };

  // Verantwortliche (Admin Assignment) Handlers
  const handleOpenVerantwortlicherModal = () => {
    const initialSelection = {};
    if (gruppe && gruppe.verantwortliche_ids) {
      gruppe.verantwortliche_ids.forEach(vId => {
        initialSelection[vId] = true;
      });
    }
    setVerantwortlicheSelection(initialSelection);
    setMemberSearchTerm('');
    setShowVerantwortlicherModal(true);
  };

  const handleSaveVerantwortliche = async () => {
    const selectedIds = Object.keys(verantwortlicheSelection).filter(k => verantwortlicheSelection[k]);
    setSavingVerantwortliche(true);
    try {
      // Zentraler Sync: Gruppe + Mitglied-Rechte + Login-Rollen
      // (haesgruppe.verantwortliche_ids, spartenleiter_haesgruppen_ids,
      //  app_rolle und verknüpfter User.role — überall konsistent)
      const alteIds = gruppe?.verantwortliche_ids?.length
        ? gruppe.verantwortliche_ids
        : (gruppe?.verantwortlicher_id ? [gruppe.verantwortlicher_id] : []);
      const result = await syncVerantwortliche({
        gruppeId: id,
        alteIds,
        neueIds: selectedIds,
        mitglieder: alleMitglieder,
      });
      if (result.promoted.length > 0) {
        toast.success(`${result.promoted.length} neue Spartenleiter-Berechtigung vergeben`);
      }

      setShowVerantwortlicherModal(false);
      toast.success('Verantwortliche aktualisiert');
      loadData();
    } catch (err) {
      toast.error('Fehler beim Speichern der Verantwortlichen: ' + err.message);
    } finally {
      setSavingVerantwortliche(false);
    }
  };

  // Spartenleiter-Historie (Admin) Handlers
  const reloadHistorie = async () => {
    try {
      const hist = await base44.entities.SpartenleiterHistorie.filter({ haesgruppe_id: id }) || [];
      setSplatHistorie([...hist].sort((a, b) => (b.von_datum || '').localeCompare(a.von_datum || '')));
    } catch (err) {
      console.warn('Historie konnte nicht geladen werden:', err);
    }
  };

  const handleOpenHistorieNeu = () => {
    setHistEditingId(null);
    setHistForm({ modus: 'mitglied', mitglied_id: '', mitglied_name: '', von_datum: '', bis_datum: '' });
    setHistSearchTerm('');
    setShowHistorieModal(true);
  };

  const handleOpenHistorieEdit = (h) => {
    setHistEditingId(h.id);
    setHistForm({
      modus: h.mitglied_id ? 'mitglied' : 'freitext',
      mitglied_id: h.mitglied_id || '',
      mitglied_name: h.mitglied_name || '',
      von_datum: (h.von_datum || '').slice(0, 10),
      bis_datum: (h.bis_datum || '').slice(0, 10),
    });
    setHistSearchTerm('');
    setShowHistorieModal(true);
  };

  const handleSaveHistorieEintrag = async () => {
    let name = (histForm.mitglied_name || '').trim();
    if (histForm.modus === 'mitglied') {
      const m = alleMitglieder.find(x => x.id === histForm.mitglied_id);
      if (!m) { toast.error('Bitte ein Mitglied auswählen.'); return; }
      name = [m.vorname, m.nachname].filter(Boolean).join(' ');
    }
    if (!name) { toast.error('Bitte einen Namen eingeben.'); return; }
    if (!histForm.von_datum) { toast.error('Bitte den Anfang der Amtszeit angeben.'); return; }
    if (histForm.bis_datum && histForm.bis_datum < histForm.von_datum) {
      toast.error('Das Ende der Amtszeit liegt vor dem Anfang.');
      return;
    }
    setSavingHistorie(true);
    try {
      const data = {
        mitglied_id: histForm.modus === 'mitglied' ? histForm.mitglied_id : '',
        mitglied_name: name,
        haesgruppe_id: id,
        haesgruppe_name: gruppe?.name || '',
        von_datum: histForm.von_datum,
        bis_datum: histForm.bis_datum || '',
      };
      if (histEditingId) {
        await base44.entities.SpartenleiterHistorie.update(histEditingId, data);
      } else {
        await base44.entities.SpartenleiterHistorie.create(data);
      }
      toast.success(histEditingId ? 'Historien-Eintrag aktualisiert' : 'Historien-Eintrag hinzugefügt');
      setShowHistorieModal(false);
      reloadHistorie();
    } catch (err) {
      toast.error('Fehler beim Speichern: ' + err.message);
    } finally {
      setSavingHistorie(false);
    }
  };

  const handleDeleteHistorieEintrag = async (histId) => {
    if (!(await confirmDialog('Diesen Historien-Eintrag wirklich löschen?'))) return;
    try {
      await base44.entities.SpartenleiterHistorie.delete(histId);
      toast.success('Eintrag gelöscht');
      if (histEditingId === histId) setShowHistorieModal(false);
      reloadHistorie();
    } catch (err) {
      toast.error('Fehler beim Löschen: ' + err.message);
    }
  };

  const histFilteredMembers = useMemo(() => {
    if (!histSearchTerm.trim()) return alleMitglieder;
    const search = histSearchTerm.toLowerCase();
    return alleMitglieder.filter(m =>
      `${m.vorname} ${m.nachname}`.toLowerCase().includes(search)
    );
  }, [alleMitglieder, histSearchTerm]);

  // Tab 5: Sending notifications
  const handleSendAppNotification = async () => {
    if (!nachrichtText.trim()) return;
    try {
      setNachrichtStatus({ type: 'loading', message: 'Sende Benachrichtigungen...' });
      
      for (const m of mitglieder) {
        await base44.entities.Benachrichtigung.create({
          mitglied_id: m.id,
          titel: `Nachricht aus ${gruppe.name}`,
          nachricht: nachrichtText,
          typ: 'Info',
          gelesen: false
        });
      }

      setNachrichtStatus({ type: 'success', message: 'Erfolgreich an alle Gruppenmitglieder gesendet!' });
      setNachrichtText('');
    } catch (err) {
      setNachrichtStatus({ type: 'error', message: 'Fehler beim Senden: ' + err.message });
    }
  };

  // Sichtbare Tabs in fester Reihenfolge — Wischgeste bewegt sich genau durch diese Liste
  const tabsSichtbar = () => {
    const t = ['uebersicht', 'termine'];
    if (kannGruppeIntern) t.push('haesordnung');
    if (kannGruppeIntern || istElternVonTeilnehmer) t.push('info');
    if ((gruppe?.marktplatz_aktiv && kannGruppeIntern) || canEdit) t.push('marktplatz');
    if (canEdit) t.push('warteliste');
    if (gruppe?.typ === 'Tanzgruppe' && kannGruppeIntern) t.push('teilnehmer', 'tanz');
    if (canEdit) {
      t.push('auslagen');
      if (gruppe?.typ !== 'Tanzgruppe') t.push('mitglieder');
      t.push('nachricht');
    }
    return t;
  };

  const tabSwipe = useSwipe({
    onSwipeLeft: () => {
      const tabs = tabsSichtbar();
      const i = tabs.indexOf(activeTab);
      if (i >= 0 && i < tabs.length - 1) {
        setActiveTab(tabs[i + 1]);
        window.scrollTo({ top: 0 });
      }
    },
    onSwipeRight: () => {
      const tabs = tabsSichtbar();
      const i = tabs.indexOf(activeTab);
      if (i > 0) {
        setActiveTab(tabs[i - 1]);
        window.scrollTo({ top: 0 });
      }
    },
  });

  // Deep-Link-Schutz: aktiver Tab auf 'uebersicht' zurücksetzen, wenn nicht sichtbar
  useEffect(() => {
    const sichtbar = tabsSichtbar();
    if (!sichtbar.includes(activeTab)) {
      setActiveTab('uebersicht');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kannGruppeIntern, istElternVonTeilnehmer, canEdit, gruppe, activeTab]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-10 h-10 border-[3px] border-border border-t-primary rounded-full animate-spin" />
        <p className="mt-4 text-muted-foreground">Lade Dashboard...</p>
      </div>
    );
  }

  if (error || !gruppe) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-6 text-center">
        <AlertCircle className="w-16 h-16 text-primary mb-4" />
        <h1 className="text-2xl font-oswald uppercase tracking-wide mb-2">Fehler beim Laden</h1>
        <p className="text-muted-foreground mb-6 max-w-md">{error || 'Die Haesgruppe konnte nicht gefunden werden.'}</p>
        <button 
          onClick={() => navigate('/sparten')}
          className="flex items-center gap-2 px-4 py-2 bg-secondary hover:bg-secondary/50 text-foreground rounded-lg transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Zurück zur Übersicht
        </button>
      </div>
    );
  }

  const tabClass = (tab) => 
    `flex items-center gap-2 px-4 py-3 border-b-2 font-oswald uppercase tracking-wide text-sm whitespace-nowrap transition-colors ${
      activeTab === tab 
        ? 'border-primary text-primary bg-primary/5' 
        : 'border-transparent text-muted-foreground hover:text-white hover:bg-secondary/20'
    }`;

  return (
    <div className="min-h-screen bg-background text-foreground pb-12">
      <PullToRefreshIndicator pullDistance={pullDistance} refreshing={refreshing} />

      {showGruppeModal && (
        <GruppeBearbeitenModal
          gruppe={gruppe}
          onClose={() => setShowGruppeModal(false)}
          onSaved={() => loadData()}
        />
      )}
      {/* HEADER BAR */}
      <div className="border-b border-border bg-card sticky top-0 z-10 px-4 py-4 md:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => navigate('/sparten')}
              className="p-2 hover:bg-secondary rounded-lg transition-colors"
              title="Zurück zu Sparten"
            >
              <ArrowLeft className="w-5 h-5 text-foreground" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl md:text-2xl sm:text-3xl font-oswald uppercase tracking-wide text-foreground font-bold">
                  {gruppe.name}
                </h1>
                {gruppe.farbe && (
                  <span 
                    className="w-4 h-4 rounded-full border border-border inline-block" 
                    style={{ backgroundColor: gruppe.farbe }}
                    title={`Farbe: ${gruppe.farbe}`}
                  />
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs bg-primary/10 border border-primary/30 text-primary px-2 py-0.5 rounded-full uppercase tracking-wider font-semibold font-oswald">
                  {gruppe.typ || 'Häsgruppe'}
                </span>
                {!gruppe.aktiv && (
                  <span className="text-xs bg-yellow-500/10 border border-yellow-500/30 text-yellow-500 px-2 py-0.5 rounded-full uppercase tracking-wider font-semibold font-oswald">
                    Inaktiv
                  </span>
                )}
                {(canEdit || istGruppenVerantwortlicher) && (
                  <button
                    onClick={() => setShowGruppeModal(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border text-[11px] font-medium text-muted-foreground hover:text-foreground min-h-[32px]"
                    title="Name, Beschreibung und Farbe der Gruppe bearbeiten"
                  >
                    <Pencil size={11} /> Gruppe bearbeiten
                  </button>
                )}
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <button 
                onClick={() => handleOpenTerminModal()}
                className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary/80 text-foreground rounded-lg text-sm font-semibold transition-colors"
              >
                <Plus className="w-4 h-4" /> Termin hinzufügen
              </button>
              <button 
                onClick={() => handleOpenAuslageModal()}
                className="flex items-center gap-2 px-4 py-2 bg-secondary hover:bg-secondary/50 border border-border text-foreground rounded-lg text-sm font-semibold transition-colors"
              >
                <Euro className="w-4 h-4" /> Auslage eintragen
              </button>
            </div>
          )}
        </div>
      </div>

      {/* HORIZONTAL SCROLLABLE TABS */}
      <div className="border-b border-border bg-card overflow-x-auto scrollbar-none">
        <div className="max-w-6xl mx-auto flex px-4 md:px-8">
          <button onClick={() => setActiveTab('uebersicht')} className={tabClass('uebersicht')}>
            <Users className="w-4 h-4" /> Übersicht
          </button>
          <button onClick={() => setActiveTab('termine')} className={tabClass('termine')}>
            <Calendar className="w-4 h-4" /> Termine
          </button>
          {kannGruppeIntern && (
            <button onClick={() => setActiveTab('haesordnung')} className={tabClass('haesordnung')}>
              <Shirt className="w-4 h-4" /> Häsordnung
            </button>
          )}
          {(kannGruppeIntern || istElternVonTeilnehmer) && (
            <button onClick={() => setActiveTab('info')} className={tabClass('info')}>
              <Info className="w-4 h-4" /> Eltern-Info
            </button>
          )}
          {kannGruppeIntern && (gruppe?.marktplatz_aktiv || canEdit) && (
            <button onClick={() => setActiveTab('marktplatz')} className={tabClass('marktplatz')}>
              <Store className="w-4 h-4" /> Marktplatz
            </button>
          )}
          {canEdit && (
            <button onClick={() => setActiveTab('warteliste')} className={tabClass('warteliste')}>
              <Clock className="w-4 h-4" /> Warteliste
            </button>
          )}
          {kannGruppeIntern && gruppe?.typ === 'Tanzgruppe' && (
            <button onClick={() => setActiveTab('teilnehmer')} className={tabClass('teilnehmer')}>
              <Users className="w-4 h-4" /> Mitglieder
            </button>
          )}
          {kannGruppeIntern && gruppe?.typ === 'Tanzgruppe' && (
            <button onClick={() => setActiveTab('tanz')} className={tabClass('tanz')}>
              <Drama className="w-4 h-4" /> Tanz
            </button>
          )}
          {canEdit && (
            <>
              <button onClick={() => setActiveTab('auslagen')} className={tabClass('auslagen')}>
                <Wallet className="w-4 h-4" /> Auslagen
              </button>
              {gruppe?.typ !== 'Tanzgruppe' && (
                <button onClick={() => setActiveTab('mitglieder')} className={tabClass('mitglieder')}>
                  <Users className="w-4 h-4" /> Mitglieder
                </button>
              )}
              <button onClick={() => setActiveTab('nachricht')} className={tabClass('nachricht')}>
                <MessageSquare className="w-4 h-4" /> Nachricht
              </button>
            </>
          )}
        </div>
      </div>

      {/* CONTENT AREA */}
      <main {...tabSwipe} className="max-w-6xl mx-auto px-4 py-6 md:px-8 touch-pan-y">
        {/* TAB 1: ÜBERSICHT */}
        {activeTab === 'uebersicht' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:p-6">
              <div className="bg-card border border-border rounded-xl p-4 sm:p-6 md:col-span-2 space-y-4">
                <h3 className="text-xl font-oswald uppercase tracking-wide text-foreground border-b border-border pb-2">
                  Gruppen-Details
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-muted-foreground">
                  <div>
                    <span className="text-muted-foreground block text-xs uppercase tracking-wider">Name</span>
                    <span className="text-foreground font-semibold text-base">{gruppe.name}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block text-xs uppercase tracking-wider">Typ</span>
                    <span className="text-foreground font-semibold text-base">{gruppe.typ || 'Häsgruppe'}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-muted-foreground block text-xs uppercase tracking-wider">Beschreibung</span>
                    <p className="text-foreground mt-1 leading-relaxed">{gruppe.beschreibung || 'Keine Beschreibung hinterlegt.'}</p>
                  </div>
                </div>

                {/* Aktuelle Verantwortliche */}
                <div className="pt-4 border-t border-border">
                  <span className="text-muted-foreground block text-xs uppercase tracking-wider mb-2">{gruppe.typ === 'Tanzgruppe' ? 'Verantwortliche' : 'Verantwortliche (Spartenleiter)'}</span>
                  {alleMitglieder.filter(m => gruppe.verantwortliche_ids?.includes(m.id)).length === 0 ? (
                    <p className="text-sm text-muted-foreground italic">Keine Verantwortlichen zugewiesen.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {alleMitglieder.filter(m => gruppe.verantwortliche_ids?.includes(m.id)).map(leader => {
                        const telefon = leader.telefon || leader.mobiltelefon;
                        const telUrl = telefon ? `tel:${formatPhoneForTel(telefon)}` : null;
                        const waUrl = telefon ? `https://wa.me/${formatPhoneForWhatsApp(telefon)}` : null;
                        return (
                          <div key={leader.id} className="inline-flex items-center gap-1">
                            <Link to={`/mitglieder/${leader.id}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/15 border border-primary/40 text-primary text-xs font-semibold hover:bg-primary/25 transition-colors">
                              <UserCheck size={12} /> {leader.vorname} {leader.nachname}
                              {(gruppe.verantwortliche_trainer_ids || []).includes(leader.id) && <span className="font-normal opacity-80">· Trainer</span>}
                            </Link>
                            {telUrl && (
                              <a href={telUrl} title={`${leader.vorname} anrufen`}
                                className="p-1.5 rounded-full bg-secondary border border-border text-foreground hover:bg-primary/10 hover:text-primary transition-colors">
                                <Phone size={12} />
                              </a>
                            )}
                            {waUrl && (
                              <a href={waUrl} target="_blank" rel="noopener noreferrer" title={`${leader.vorname} WhatsApp schreiben`}
                                className="p-1.5 rounded-full bg-green-500/15 border border-green-500/30 text-green-400 hover:bg-green-500/25 transition-colors">
                                <MessageCircle size={12} />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {canEdit && (
                  <div className="pt-4 border-t border-border flex justify-end">
                    <button 
                      onClick={handleOpenVerantwortlicherModal}
                      className="flex items-center gap-2 px-4 py-2 bg-secondary hover:bg-secondary/50 border border-border rounded-lg text-sm text-foreground font-semibold transition-colors"
                    >
                      <UserCheck className="w-4 h-4 text-primary" /> Verantwortliche zuweisen
                    </button>
                  </div>
                )}
              </div>

              <div className="bg-card border border-border rounded-xl p-4 sm:p-6 space-y-4">
                <h3 className="text-xl font-oswald uppercase tracking-wide text-foreground border-b border-border pb-2">
                  Verantwortliche
                </h3>
                {alleMitglieder.filter(m => gruppe.verantwortliche_ids?.includes(m.id)).length === 0 ? (
                  <p className="text-sm text-muted-foreground italic">{gruppe?.typ === 'Tanzgruppe' ? 'Keine Trainer:innen zugewiesen.' : 'Keine Spartenleiter zugewiesen.'}</p>
                ) : (
                  <div className="space-y-3">
                    {alleMitglieder.filter(m => gruppe.verantwortliche_ids?.includes(m.id)).map(leader => {
                      const telefon = leader.telefon || leader.mobiltelefon;
                      const telUrl = telefon ? `tel:${formatPhoneForTel(telefon)}` : null;
                      const waUrl = telefon ? `https://wa.me/${formatPhoneForWhatsApp(telefon)}` : null;
                      return (
                        <div key={leader.id} className="flex items-center gap-3">
                          <Link to={`/mitglieder/${leader.id}`} className="flex items-center gap-3 flex-1 min-w-0 hover:bg-secondary/30 rounded-lg p-1 -m-1 transition-colors">
                            <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center font-bold text-primary font-oswald shrink-0">
                              {leader.vorname?.[0]}{leader.nachname?.[0]}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground text-sm">{leader.vorname} {leader.nachname}</div>
                              <div className="text-xs text-muted-foreground">
                                {(gruppe?.verantwortliche_trainer_ids || []).includes(leader.id)
                                  ? 'Trainer'
                                  : gruppe?.typ === 'Tanzgruppe'
                                  ? 'Trainer:in'
                                  : 'Spartenleiter'}
                              </div>
                            </div>
                          </Link>
                          {telUrl && (
                            <a href={telUrl} title={`${leader.vorname} anrufen`}
                              className="p-2 rounded-lg bg-secondary border border-border text-foreground hover:bg-primary/10 hover:text-primary transition-colors shrink-0">
                              <Phone size={14} />
                            </a>
                          )}
                          {waUrl && (
                            <a href={waUrl} target="_blank" rel="noopener noreferrer" title={`${leader.vorname} WhatsApp schreiben`}
                              className="p-2 rounded-lg bg-green-500/15 border border-green-500/30 text-green-400 hover:bg-green-500/25 transition-colors shrink-0">
                              <MessageCircle size={14} />
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Spartenleiter-Historie */}
                {(splatHistorie.length > 0 || isAdmin(user)) && (
                  <div className="pt-4 border-t border-border">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-muted-foreground block text-xs uppercase tracking-wider">{gruppe?.typ === 'Tanzgruppe' ? 'Trainer-Historie' : 'Spartenleiter-Historie'}</span>
                      {isAdmin(user) && (
                        <button
                          onClick={handleOpenHistorieNeu}
                          className="flex items-center gap-1 text-xs text-primary hover:text-foreground font-semibold transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" /> Verwalten
                        </button>
                      )}
                    </div>
                    {splatHistorie.length === 0 && (
                      <p className="text-sm text-muted-foreground italic">Noch keine Einträge.</p>
                    )}
                    <div className="space-y-1.5">
                      {splatHistorie.map(h => {
                        const aktiv = !h.bis_datum;
                        return (
                          <div key={h.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className={aktiv ? 'text-foreground font-semibold' : 'text-muted-foreground'}>
                              {aktiv && <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5" />}
                              {h.mitglied_name || 'Unbekannt'}
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                              {h.von_datum ? new Date(h.von_datum).toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }) : '–'}
                              {' – '}
                              {aktiv ? 'heute' : (h.bis_datum ? new Date(h.bis_datum).toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }) : '?')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className={`grid grid-cols-2 gap-4 ${canEdit ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
              <div className="bg-card border border-border rounded-xl p-5">
                <span className="text-muted-foreground text-xs block uppercase tracking-wider font-semibold mb-1">Mitglieder</span>
                <span className="text-2xl sm:text-3xl font-bold text-foreground font-oswald">{stats.mitgliederCount}</span>
              </div>
              <div className="bg-card border border-border rounded-xl p-5">
                <span className="text-muted-foreground text-xs block uppercase tracking-wider font-semibold mb-1">Nächster Termin</span>
                <span className="text-xl font-bold text-foreground font-oswald">
                  {stats.naechsterTermin !== 'Keiner' 
                    ? new Date(stats.naechsterTermin).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : 'Keiner'
                  }
                </span>
              </div>
              {canEdit && (
                <div className="bg-card border border-border rounded-xl p-5">
                  <span className="text-muted-foreground text-xs block uppercase tracking-wider font-semibold mb-1">Offene Auslagen</span>
                  <span className="text-2xl sm:text-3xl font-bold text-primary font-oswald">
                    {stats.offeneCount}
                  </span>
                  <span className="text-xs text-muted-foreground block mt-1">
                    Gesamt: {stats.offeneSum.toFixed(2)} €
                  </span>
                </div>
              )}
              <div className="bg-card border border-border rounded-xl p-5">
                <span className="text-muted-foreground text-xs block uppercase tracking-wider font-semibold mb-1">WhatsApp-Status</span>
                <span className="text-lg font-bold text-green-500 font-oswald flex items-center gap-1.5 mt-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
                  Verbunden
                </span>
              </div>
            </div>
          </div>
        )}
        {/* TAB 2: TERMINE */}
        {activeTab === 'termine' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-oswald uppercase tracking-wide text-foreground">
                Sparten-Termine
              </h2>
              {canEdit && (
                <button 
                  onClick={() => handleOpenTerminModal()}
                  className="flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-primary/80 text-foreground rounded-lg text-sm font-semibold transition-colors"
                >
                  <Plus className="w-4 h-4" /> Termin hinzufügen
                </button>
              )}
            </div>

            {gruppe?.typ === 'Tanzgruppe' && (canEdit || istGruppenVerantwortlicher) && (
              <div className="bg-card border border-border rounded-xl p-4 flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground font-medium">Abmelde-Schluss</span>
                  <input
                    type="time"
                    value={abmeldeschlussWert || ''}
                    onChange={(e) => setAbmeldeschlussWert(e.target.value)}
                    className="px-2 py-1.5 min-h-[36px] rounded-md bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary"
                  />
                  <span className="text-xs text-muted-foreground">Uhr am Trainingstag</span>
                  <button
                    onClick={abmeldeschlussSpeichern}
                    disabled={abmeldeschlussSpeichert}
                    className="px-3 py-1.5 min-h-[36px] rounded-md bg-primary text-foreground text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                  >
                    {abmeldeschlussSpeichert ? 'Speichert…' : 'Speichern'}
                  </button>
                </div>
                <button
                  onClick={() => setZeigeAnalyse(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-md bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-colors ml-auto"
                >
                  Analyse
                </button>
              </div>
            )}

            {termine.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-8 text-center text-muted-foreground">
                Keine Termine für diese Gruppe eingetragen.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[...termine]
                  .sort((a, b) => b.datum.localeCompare(a.datum))
                  .map(t => {
                    let Icon = Calendar;
                    if (t.typ === 'Probe') Icon = Repeat;
                    if (t.typ === 'Besprechung') Icon = Users;

                    return (
                      <div key={t.id} className="bg-card border border-border rounded-xl p-5 flex flex-col justify-between hover:bg-secondary/30 transition-colors">
                        <div>
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                                <Icon className="w-5 h-5" />
                              </div>
                              <div>
                                <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider block">
                                  {t.typ}
                                </span>
                                <h4 className="text-lg font-bold text-foreground leading-snug mt-0.5">{t.titel}</h4>
                              </div>
                            </div>

                            {t.wiederkehrend && (
                              <span className="text-xs bg-primary/10 border border-primary/30 text-primary px-2 py-1 rounded-full uppercase tracking-wider font-semibold font-oswald">
                                {t.intervall_typ === 'woechentlich' ? 'Wöchentlich' : t.intervall_typ === '14taegig' ? '14-tägig' : 'Monatlich'}
                              </span>
                            )}
                          </div>

                          <div className="mt-4 space-y-2 text-sm text-muted-foreground">
                            <div className="flex items-center gap-2">
                              <Calendar className="w-4 h-4 text-muted-foreground" />
                              <span>{new Date(t.datum).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                            </div>
                            {(t.uhrzeit || t.endzeit) && (
                              <div className="flex items-center gap-2">
                                <Clock className="w-4 h-4 text-muted-foreground" />
                                <span>{t.uhrzeit || '--:--'}{t.endzeit ? ` bis ${t.endzeit} Uhr` : ' Uhr'}</span>
                              </div>
                            )}
                            {t.ort && (
                              <div className="flex items-center gap-2">
                                <MapPin className="w-4 h-4 text-muted-foreground" />
                                <span className="text-foreground font-medium">{t.ort}</span>
                              </div>
                            )}
                            {t.beschreibung && (
                              <p className="text-muted-foreground text-xs leading-relaxed mt-2 border-t border-border/60 pt-2 italic">
                                "{t.beschreibung}"
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Probe-Abmeldung & Anwesenheit (nur Tanzgruppen) */}
                        {gruppe?.typ === 'Tanzgruppe' && t.typ === 'Probe' && (
                          <div className="mt-4 pt-3 border-t border-border/60 space-y-2">
                            {(canEdit || istGruppenVerantwortlicher) && (() => {
                              const abm = (probeTeilnahmen || []).filter(p => p.termin_id === t.id && p.abgemeldet);
                              return (
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  {abm.length > 0 && (
                                    <span className="text-xs bg-red-900/20 border border-red-700/30 text-red-400 px-2 py-1 rounded-full font-medium">
                                      {abm.length} abgemeldet
                                    </span>
                                  )}
                                  <button
                                    onClick={() => oeffneAnwesenheit(t)}
                                    className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 min-h-[36px] rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors ml-auto"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" /> Anwesenheit
                                  </button>
                                </div>
                              );
                            })()}

                            {kannGruppeIntern && istZukuenftigeProbe(t) && (() => {
                              const istAktivDabei = myMitglied && (auslagenPersonen || []).some(m => m.id === myMitglied.id);
                              if (!istAktivDabei) return null;
                              const eigene = teilnahmeFuer(t.id, myMitglied.id);
                              const formOffen = abmeldeForm && abmeldeForm.termin_id === t.id;
                              return (
                                <div className="space-y-2">
                                  {formOffen ? (
                                    <div className="flex flex-col gap-2 bg-secondary/40 border border-border rounded-lg p-2.5">
                                      <p className="text-xs font-medium text-foreground">
                                        Abmeldung für <span className="text-primary">{abmeldeForm.name}</span>
                                      </p>
                                      <input
                                        type="text"
                                        value={abmeldeForm.grund || ''}
                                        onChange={(e) => setAbmeldeForm(f => ({ ...f, grund: e.target.value }))}
                                        placeholder="Grund (optional)"
                                        maxLength={200}
                                        className="w-full px-2.5 py-2 min-h-[40px] rounded-md bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
                                      />
                                      <div className="flex gap-2">
                                        <button
                                          onClick={abmeldeFormSenden}
                                          className="flex-1 py-2 min-h-[40px] rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors"
                                        >
                                          Abmelden
                                        </button>
                                        <button
                                          onClick={() => setAbmeldeForm(null)}
                                          className="flex-1 py-2 min-h-[40px] rounded-md bg-secondary text-muted-foreground hover:text-foreground text-xs font-medium transition-colors"
                                        >
                                          Abbrechen
                                        </button>
                                      </div>
                                    </div>
                                  ) : eigene?.abgemeldet ? (
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <span className={`text-xs px-2 py-1 rounded-full font-medium border ${eigene.abgemeldet_verspaetet ? 'bg-orange-900/20 border-orange-700/30 text-orange-400' : 'bg-red-900/20 border-red-700/30 text-red-400'}`}>
                                        {eigene.abgemeldet_verspaetet ? 'Verspätet abgemeldet' : 'Abgemeldet'}{eigene.abgemeldet_am ? ' · ' + new Date(eigene.abgemeldet_am).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}
                                        {eigene.grund ? ` · ${eigene.grund}` : ''}
                                      </span>
                                      <button
                                        onClick={() => abmeldungZuruecknehmen(t.id, myMitglied.id)}
                                        className="text-xs underline text-muted-foreground hover:text-foreground transition-colors ml-auto"
                                      >
                                        Zurücknehmen
                                      </button>
                                    </div>
                                  ) : (
                                    <div>
                                      <button
                                        onClick={() => setAbmeldeForm({ termin_id: t.id, mitglied_id: myMitglied.id, name: 'mich', grund: '' })}
                                        className="text-xs text-muted-foreground hover:text-red-400 transition-colors underline"
                                      >
                                        Ich kann nicht kommen{gruppe?.abmeldeschluss_uhrzeit ? ` (bis ${gruppe.abmeldeschluss_uhrzeit} Uhr)` : ''}
                                      </button>
                                    </div>
                                  )}

                                  {kindTeilnehmer.map(k => {
                                    const kt = teilnahmeFuer(t.id, k.id);
                                    const kName = String(k.vorname || '') || String(k.nachname || '');
                                    const kFormOffen = abmeldeForm && abmeldeForm.termin_id === t.id && abmeldeForm.mitglied_id === k.id;
                                    if (kFormOffen) return null;
                                    return kt?.abgemeldet ? (
                                      <div key={k.id} className="flex items-center justify-between gap-2">
                                        <span className={`text-xs px-2 py-1 rounded-full font-medium border ${kt.abgemeldet_verspaetet ? 'bg-orange-900/20 border-orange-700/30 text-orange-400' : 'bg-red-900/20 border-red-700/30 text-red-400'}`}>
                                          {kName} {kt.abgemeldet_verspaetet ? 'verspätet abgemeldet' : 'abgemeldet'}{kt.grund ? ` · ${kt.grund}` : ''}
                                        </span>
                                        <button
                                          onClick={() => abmeldungZuruecknehmen(t.id, k.id)}
                                          className="text-xs underline text-muted-foreground hover:text-foreground transition-colors"
                                        >
                                          Zurücknehmen
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        key={k.id}
                                        onClick={() => setAbmeldeForm({ termin_id: t.id, mitglied_id: k.id, name: kName, grund: '' })}
                                        className="text-xs text-muted-foreground hover:text-red-400 transition-colors underline block"
                                      >
                                        Für {kName} abmelden
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                          </div>
                        )}

                        {canEdit && (
                          <div className="flex justify-end gap-2 mt-4 pt-3 border-t border-border/60">
                            <button 
                              onClick={() => handleOpenTerminModal(t)}
                              className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors"
                              title="Termin bearbeiten"
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button 
                              onClick={() => handleDeleteTermin(t.id)}
                              className="p-1.5 text-muted-foreground hover:text-primary hover:bg-secondary rounded-lg transition-colors"
                              title="Termin löschen"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: AUSLAGEN */}
        {activeTab === 'teilnehmer' && kannGruppeIntern && (
          <div className="space-y-6">
            <TeilnehmerTab gruppeId={id} alleMitglieder={alleMitglieder} canEdit={canEdit || istGruppenVerantwortlicher} />
            {(canEdit || istGruppenVerantwortlicher) && (
              <HaesteilVergessenKarte gruppeId={id} alleMitglieder={alleMitglieder} />
            )}
          </div>
        )}
        {activeTab === 'haesordnung' && kannGruppeIntern && (
          <HaesordnungTab gruppe={gruppe} canEdit={canEdit || istGruppenVerantwortlicher} />
        )}
        {activeTab === 'info' && (kannGruppeIntern || istElternVonTeilnehmer) && (
          <ElternInfoTab gruppe={gruppe} canEdit={canEdit || istGruppenVerantwortlicher} />
        )}
        {canEdit && activeTab === 'warteliste' && (
          <WartelisteTab gruppeId={id} />
        )}
        {activeTab === 'marktplatz' && ((gruppe?.marktplatz_aktiv && kannGruppeIntern) || canEdit) && (
          <MarktplatzTab gruppe={gruppe} gruppeId={id} myMitglied={myMitglied} alleMitglieder={mitglieder} canEditGruppe={canEdit || istGruppenVerantwortlicher} onGruppeGeaendert={loadData} />
        )}
        {activeTab === 'tanz' && kannGruppeIntern && (
          <TanzTab gruppeId={id} alleMitglieder={alleMitglieder} canEdit={canEdit || istGruppenVerantwortlicher} />
        )}
        {canEdit && activeTab === 'auslagen' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-oswald uppercase tracking-wide text-foreground">
                Umlagen & Auslagen
              </h2>
              {canEdit && (
                <button 
                  onClick={() => handleOpenAuslageModal()}
                  className="flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-primary/80 text-foreground rounded-lg text-sm font-semibold transition-colors"
                >
                  <Plus className="w-4 h-4" /> Auslage eintragen
                </button>
              )}
            </div>

            {auslagen.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-8 text-center text-muted-foreground">
                Keine Auslagen oder Umlagen für diese Gruppe eingetragen.
              </div>
            ) : (
              <div className="space-y-4">
                {[...auslagen]
                  .sort((a, b) => b.datum.localeCompare(a.datum))
                  .map(a => {
                    const payer = alleMitglieder.find(m => m.id === a.mitglied_id);
                    const isUmlage = a.typ === 'Umlage';
                    
                    let totalAnteileCount = 0;
                    let paidAnteileCount = 0;
                    if (isUmlage && a.anteile) {
                      const keys = Object.keys(a.anteile);
                      totalAnteileCount = keys.length;
                      paidAnteileCount = keys.filter(k => a.anteile[k].bezahlt).map(k => a.anteile[k]).length;
                    }

                    return (
                      <div key={a.id} className="bg-card border border-border rounded-xl p-5 hover:bg-secondary/20 transition-colors">
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs bg-primary/10 border border-primary/30 text-primary px-2 py-0.5 rounded-full uppercase tracking-wider font-semibold font-oswald">
                                {a.typ || 'Auslage'}
                              </span>
                              
                              <span className={`text-xs px-2 py-0.5 rounded-full uppercase tracking-wider font-semibold font-oswald ${
                                a.status === 'Erstattet' 
                                  ? 'bg-green-500/10 border border-green-500/30 text-green-500' 
                                  : a.status === 'Teilweise'
                                  ? 'bg-yellow-500/10 border border-yellow-500/30 text-yellow-500'
                                  : a.status === 'Storniert' 
                                  ? 'bg-red-500/10 border border-red-500/30 text-red-500' 
                                  : 'bg-yellow-500/10 border border-yellow-500/30 text-yellow-500'
                              }`}>
                                {a.status || 'Offen'}
                              </span>
                            </div>

                            <h4 className="text-lg font-bold text-foreground mt-1">{a.beschreibung}</h4>
                            <div className="text-xs text-muted-foreground">
                              Verauslagt von <span className="text-foreground font-medium">{payer ? `${payer.vorname} ${payer.nachname}` : 'Unbekannt'}</span> am {new Date(a.datum).toLocaleDateString('de-DE')}
                            </div>
                            {a.notizen && (
                              <p className="text-xs text-muted-foreground italic mt-2">"{a.notizen}"</p>
                            )}
                          </div>

                          <div className="flex flex-col items-end gap-1">
                            <span className="text-2xl font-bold text-foreground font-oswald">
                              {Number(a.betrag).toFixed(2)} €
                            </span>
                            {(() => {
                              const zs = parseZahlungen(a.zahlungen);
                              if (zs.length === 0) return null;
                              const sum = zs.reduce((acc, z) => acc + (Number(z.betrag) || 0), 0);
                              return (
                                <span className="text-[10px] text-muted-foreground">
                                  {sum.toFixed(2)} € beglichen
                                </span>
                              );
                            })()}
                            {a.verpflichteter_id && (() => {
                              const v = mitglieder.find(m => m.id === a.verpflichteter_id);
                              return v ? (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground">
                                  Zuständig: {v.vorname} {v.nachname?.[0]}.
                                </span>
                              ) : null;
                            })()}
                            
                            {canEdit && (
                              <div className="flex gap-1.5 mt-2">
                                {(a.status === 'Offen' || a.status === 'Teilweise') && (
                                  <button 
                                    onClick={() => setTeilzahlungAuslage(a)}
                                    className="flex items-center gap-1 px-2.5 py-1 bg-yellow-600/20 hover:bg-yellow-600 text-yellow-400 hover:text-white border border-yellow-600/30 rounded-lg text-xs font-semibold transition-colors"
                                  >
                                    <Euro className="w-3 h-3" /> Teilzahlung
                                  </button>
                                )}
                                {a.status === 'Offen' && (
                                  <>
                                    <button 
                                      onClick={() => handleUpdateAuslageStatus(a, 'Erstattet')}
                                      className="flex items-center gap-1 px-2.5 py-1 bg-green-600/20 hover:bg-green-600 text-green-400 hover:text-white border border-green-600/30 rounded-lg text-xs font-semibold transition-colors"
                                    >
                                      <Check className="w-3 h-3" /> Erstattet
                                    </button>
                                    <button 
                                      onClick={() => handleUpdateAuslageStatus(a, 'Storniert')}
                                      className="flex items-center gap-1 px-2.5 py-1 bg-red-600/20 hover:bg-red-600 text-red-400 hover:text-white border border-red-600/30 rounded-lg text-xs font-semibold transition-colors"
                                    >
                                      <X className="w-3 h-3" /> Stornieren
                                    </button>
                                  </>
                                )}
                                <button 
                                  onClick={() => handleOpenAuslageModal(a)}
                                  className="p-1 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg transition-colors"
                                  title="Bearbeiten"
                                >
                                  <Edit className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {isUmlage && a.anteile && (
                          <div className="mt-4 pt-4 border-t border-border space-y-3">
                            <div>
                              <div className="flex justify-between text-xs font-semibold text-muted-foreground mb-1">
                                <span>Umlagen-Bezahlstatus</span>
                                <span>{paidAnteileCount} von {totalAnteileCount} bezahlt</span>
                              </div>
                              <div className="w-full bg-secondary rounded-full h-2 overflow-hidden">
                                <div 
                                  className="bg-primary h-full transition-all duration-300"
                                  style={{ width: `${(paidAnteileCount / totalAnteileCount) * 100}%` }}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {Object.keys(a.anteile).map(mId => {
                                const targetMitglied = alleMitglieder.find(m => m.id === mId);
                                const anteil = a.anteile[mId];
                                if (!targetMitglied) return null;

                                return (
                                  <div 
                                    key={mId} 
                                    className="flex items-center justify-between p-2 bg-secondary/60 rounded-lg border border-border/80 text-xs"
                                  >
                                    <span className="text-foreground truncate max-w-[120px]" title={`${targetMitglied.vorname} ${targetMitglied.nachname}`}>
                                      {targetMitglied.vorname} {targetMitglied.nachname[0]}.
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <span className="text-muted-foreground font-medium">{anteil.betrag.toFixed(2)} €</span>
                                      <button
                                        disabled={!canEdit}
                                        onClick={() => handleToggleAnteilBezahlt(a, mId)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider transition-colors ${
                                          anteil.bezahlt 
                                            ? 'bg-green-500/20 text-green-400 border border-green-500/30' 
                                            : 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20 hover:bg-yellow-500/20'
                                        }`}
                                      >
                                        {anteil.bezahlt ? 'Bezahlt' : 'Offen'}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
        {/* TAB 4: MITGLIEDER */}
        {canEdit && activeTab === 'mitglieder' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <h2 className="text-2xl font-oswald uppercase tracking-wide text-foreground">
                Gruppenmitglieder
              </h2>
              {canEdit && (
                <button 
                  onClick={handleOpenVerantwortlicherModal}
                  className="flex items-center gap-2 px-3 py-1.5 bg-secondary hover:bg-secondary/50 border border-border text-foreground rounded-lg text-sm font-semibold transition-colors"
                >
                  <UserCheck className="w-4 h-4 text-primary" /> Verantwortliche zuweisen
                </button>
              )}
            </div>

            <GruppenMitgliederListe mitglieder={mitglieder} gruppe={gruppe} />
          </div>
        )}

        {/* TAB 5: NACHRICHT */}
        {canEdit && activeTab === 'nachricht' && (
          <div className="max-w-2xl mx-auto bg-card border border-border rounded-xl p-4 sm:p-6 space-y-6">
            <h2 className="text-2xl font-oswald uppercase tracking-wide text-foreground border-b border-border pb-2">
              Nachricht an die Gruppe
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-muted-foreground mb-2">Deine Nachricht</label>
                <textarea
                  rows={6}
                  value={nachrichtText}
                  onChange={(e) => setNachrichtText(e.target.value)}
                  placeholder="Schreibe hier wichtige Infos, Treffpunkte, Probe-Änderungen oder Sonstiges..."
                  className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-xl p-4 text-foreground text-sm placeholder-neutral-600 transition-colors resize-none"
                />
              </div>

              {nachrichtStatus && (
                <div className={`p-4 rounded-xl flex items-start gap-3 border text-sm ${
                  nachrichtStatus.type === 'success' 
                    ? 'bg-green-500/10 border-green-500/30 text-green-400' 
                    : nachrichtStatus.type === 'error'
                    ? 'bg-red-500/10 border-red-500/30 text-red-400'
                    : 'bg-primary/10 border-primary/30 text-primary'
                }`}>
                  <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold block">{nachrichtStatus.type === 'loading' ? 'Bitte warten' : nachrichtStatus.type === 'success' ? 'Erfolg' : 'Fehler'}</span>
                    <span>{nachrichtStatus.message}</span>
                  </div>
                </div>
              )}

              <div className="text-xs text-muted-foreground bg-secondary/60 p-3 rounded-lg border border-border/80">
                Die Nachricht wird an <span className="text-foreground font-bold">{mitglieder.length} Gruppenmitglieder</span> adressiert. Jedes Mitglied erhält eine In-App Benachrichtigung direkt auf das Handy.
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  onClick={handleSendAppNotification}
                  disabled={!nachrichtText.trim()}
                  className="flex-1 flex items-center justify-center gap-2 px-5 py-3 bg-primary hover:bg-primary/80 disabled:opacity-50 disabled:hover:bg-primary text-foreground rounded-lg text-sm font-semibold transition-colors"
                >
                  <Send className="w-4 h-4" /> An alle Gruppenmitglieder (App)
                </button>
                <button
                  onClick={() => toast.info('WhatsApp Integration wird demnächst für deine Zunft freigeschaltet!')}
                  className="flex-1 flex items-center justify-center gap-2 px-5 py-3 bg-secondary hover:bg-secondary/50 border border-border text-foreground rounded-lg text-sm font-semibold transition-colors"
                >
                  <MessageSquare className="w-4 h-4 text-green-500" /> An WhatsApp-Gruppe senden
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* TERMIN MODAL */}
      {zeigeAnalyse && (
        <AnalyseModal
          onClose={() => setZeigeAnalyse(false)}
          teilnehmer={auslagenPersonen || []}
          teilnahmen={probeTeilnahmen || []}
          termine={(termine || []).filter(t => t.typ === 'Probe')}
        />
      )}

      {anwesenheitTermin && (
        <AnwesenheitModal
          termin={anwesenheitTermin}
          liste={anwesenheitListe}
          setListe={setAnwesenheitListe}
          onClose={() => setAnwesenheitTermin(null)}
          onSave={anwesenheitSpeichern}
          speichert={anwesenheitSpeichert}
        />
      )}

      {showTerminModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-card border border-border rounded-xl w-full max-w-lg p-4 sm:p-6 relative">
            <button 
              onClick={() => setShowTerminModal(false)}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-xl font-oswald uppercase tracking-wide text-foreground border-b border-border pb-3 mb-4">
              {editingTermin ? 'Termin bearbeiten' : 'Neuer Sparten-Termin'}
            </h3>

            <form onSubmit={handleSaveTermin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Titel *</label>
                <input
                  type="text"
                  required
                  value={terminForm.titel}
                  onChange={(e) => setTerminForm({ ...terminForm, titel: e.target.value })}
                  placeholder="z.B. Marsch-Probe"
                  className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Typ</label>
                  <MobileSelect
                    value={terminForm.typ}
                    onChange={(v) => setTerminForm({ ...terminForm, typ: v })}
                    options={['Probe', 'Auftritt', 'Besprechung', 'Ausflug', 'Sonstiges']}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Datum *</label>
                  <DateSelect
                    required
                    value={terminForm.datum}
                    onChange={(e) => setTerminForm({ ...terminForm, datum: e.target.value })}
                    className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Uhrzeit (HH:MM)</label>
                  <input
                    type="text"
                    placeholder="19:00"
                    value={terminForm.uhrzeit}
                    onChange={(e) => setTerminForm({ ...terminForm, uhrzeit: e.target.value })}
                    className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Endzeit (HH:MM)</label>
                  <input
                    type="text"
                    placeholder="21:00"
                    value={terminForm.endzeit}
                    onChange={(e) => setTerminForm({ ...terminForm, endzeit: e.target.value })}
                    className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Ort</label>
                <input
                  type="text"
                  placeholder="z.B. Zunftheim, Frommern"
                  value={terminForm.ort}
                  onChange={(e) => setTerminForm({ ...terminForm, ort: e.target.value })}
                  className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Beschreibung</label>
                <textarea
                  rows={2}
                  placeholder="Optionale Details zum Termin..."
                  value={terminForm.beschreibung}
                  onChange={(e) => setTerminForm({ ...terminForm, beschreibung: e.target.value })}
                  className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors resize-none"
                />
              </div>

              <div className="border-t border-border pt-4 space-y-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={terminForm.wiederkehrend}
                    onChange={(e) => setTerminForm({ ...terminForm, wiederkehrend: e.target.checked })}
                    className="rounded border-border text-primary focus:ring-primary bg-background"
                  />
                  <span className="text-sm font-semibold text-muted-foreground">Wiederkehrender Termin</span>
                </label>

                {terminForm.wiederkehrend && (
                  <div className="grid grid-cols-2 gap-4 bg-secondary/40 p-3 rounded-lg border border-border/80">
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">Intervall</label>
                      <MobileSelect
                        value={terminForm.intervall_typ}
                        onChange={(v) => setTerminForm({ ...terminForm, intervall_typ: v })}
                        options={[
                          { label: 'Wöchentlich', value: 'woechentlich' },
                          { label: '14-tägig', value: '14taegig' },
                          { label: 'Monatlich', value: 'monatlich' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">Enddatum</label>
                      <DateSelect
                        value={terminForm.enddatum}
                        onChange={(e) => setTerminForm({ ...terminForm, enddatum: e.target.value })}
                        className="w-full bg-background border border-border text-foreground text-xs rounded-lg px-2 py-1.5"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowTerminModal(false)}
                  className="flex-1 py-2 border border-border hover:bg-secondary text-foreground font-semibold text-sm rounded-lg transition-colors"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-primary hover:bg-primary/80 text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <Save className="w-4 h-4" /> Speichern
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* AUSLAGE MODAL */}
      {teilzahlungAuslage && (
        <TeilzahlungModal auslage={teilzahlungAuslage} onClose={() => setTeilzahlungAuslage(null)} onGeaendert={loadData} />
      )}
      {showAuslageModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-card border border-border rounded-xl w-full max-w-lg p-4 sm:p-6 relative">
            <button 
              onClick={() => setShowAuslageModal(false)}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-xl font-oswald uppercase tracking-wide text-foreground border-b border-border pb-3 mb-4">
              {editingAuslage ? 'Auslage bearbeiten' : 'Neue Auslage eintragen'}
            </h3>

            <form onSubmit={handleSaveAuslage} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Verauslagt von (Mitglied) *</label>
                <MobileSelect
                  value={auslageForm.mitglied_id}
                  onChange={(v) => setAuslageForm({ ...auslageForm, mitglied_id: v })}
                  placeholder="Mitglied auswählen..."
                  options={auslagenPersonen.map(m => ({ label: `${m.vorname} ${m.nachname}`, value: m.id }))}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Zuständig für Begleichung (optional)</label>
                <MobileSelect
                  value={auslageForm.verpflichteter_id}
                  onChange={(v) => setAuslageForm({ ...auslageForm, verpflichteter_id: v })}
                  placeholder="Verantwortliche:r wählen..."
                  options={auslagenPersonen.map(m => ({ label: `${m.vorname} ${m.nachname}`, value: m.id }))}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Betrag (€) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={auslageForm.betrag}
                    onChange={(e) => setAuslageForm({ ...auslageForm, betrag: e.target.value })}
                    className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Datum *</label>
                  <DateSelect
                    required
                    value={auslageForm.datum}
                    onChange={(e) => setAuslageForm({ ...auslageForm, datum: e.target.value })}
                    className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Beschreibung / Zweck *</label>
                <input
                  type="text"
                  required
                  placeholder="z.B. Notenständer, Bastelmaterial..."
                  value={auslageForm.beschreibung}
                  onChange={(e) => setAuslageForm({ ...auslageForm, beschreibung: e.target.value })}
                  className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Typ</label>
                <MobileSelect
                  value={auslageForm.typ}
                  onChange={(v) => setAuslageForm({ ...auslageForm, typ: v })}
                  options={[
                    { label: 'Einzelerstattung (Verein zahlt zurück)', value: 'Einzelerstattung' },
                    { label: 'Umlage (Mitglieder teilen sich Kosten)', value: 'Umlage' },
                  ]}
                />
              </div>

              {auslageForm.typ === 'Umlage' && (
                <div className="border border-border bg-secondary/40 p-4 rounded-lg space-y-3">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Beteiligte Personen auswählen
                  </span>
                  
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-2">
                    {auslagenPersonen.map(m => {
                      const isSelected = !!auslageForm.selectedAnteile[m.id];
                      return (
                        <label key={m.id} className="flex items-center gap-2 cursor-pointer text-sm">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              const updated = { ...auslageForm.selectedAnteile };
                              updated[m.id] = e.target.checked;
                              setAuslageForm({ ...auslageForm, selectedAnteile: updated });
                            }}
                            className="rounded border-border text-primary focus:ring-primary bg-background"
                          />
                          <span className="text-foreground truncate">
                            {m.vorname} {m.nachname}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-border flex justify-between items-center text-xs">
                    <span className="text-muted-foreground">
                      Gewählt: {Object.values(auslageForm.selectedAnteile).filter(Boolean).length} Personen
                    </span>
                    <span className="text-foreground font-bold">
                      Pro Person:{' '}
                      {Object.values(auslageForm.selectedAnteile).filter(Boolean).length > 0
                        ? (Number(auslageForm.betrag || 0) / Object.values(auslageForm.selectedAnteile).filter(Boolean).length).toFixed(2)
                        : '0.00'}{' '}
                      €
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Interne Notizen</label>
                <textarea
                  rows={2}
                  placeholder="Zusätzliche Infos, Kassennotizen..."
                  value={auslageForm.notizen}
                  onChange={(e) => setAuslageForm({ ...auslageForm, notizen: e.target.value })}
                  className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors resize-none"
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowAuslageModal(false)}
                  className="flex-1 py-2 border border-border hover:bg-secondary text-foreground font-semibold text-sm rounded-lg transition-colors"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-primary hover:bg-primary/80 text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <Save className="w-4 h-4" /> Speichern
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VERANTWORTLICHER MODAL */}
      {showVerantwortlicherModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-card border border-border rounded-xl w-full max-w-lg p-4 sm:p-6 relative">
            <button 
              onClick={() => setShowVerantwortlicherModal(false)}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-xl font-oswald uppercase tracking-wide text-foreground border-b border-border pb-3 mb-4">
              {gruppe?.typ === 'Tanzgruppe' ? 'Verantwortliche (Trainer:innen) zuweisen' : 'Verantwortliche (Spartenleiter) zuweisen'}
            </h3>

            <div className="space-y-4">
              {/* Gewählte Verantwortliche als Chips */}
              <div>
                <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  Gewählte Verantwortliche ({Object.values(verantwortlicheSelection).filter(Boolean).length})
                </span>
                {Object.values(verantwortlicheSelection).filter(Boolean).length === 0 ? (
                  <p className="text-sm text-muted-foreground italic">Noch niemand ausgewählt — über die Suche hinzufügen.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {Object.keys(verantwortlicheSelection).filter(mId => verantwortlicheSelection[mId]).map(mId => {
                      const m = alleMitglieder.find(x => x.id === mId);
                      if (!m) return null;
                      return (
                        <span key={mId} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primary/15 border border-primary/30 text-sm text-white">
                          <UserCheck size={13} className="text-primary shrink-0" />
                          {m.vorname} {m.nachname}
                          <button type="button" onClick={() => setVerantwortlicheSelection(prev => ({ ...prev, [mId]: false }))}
                            className="ml-0.5 p-0.5 rounded-full text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Entfernen">
                            <X size={13} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Live-Suche */}
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  placeholder="Mitglied suchen (mind. 2 Zeichen)…"
                  value={memberSearchTerm}
                  onChange={(e) => setMemberSearchTerm(e.target.value)}
                  className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg pl-9 pr-3 py-2 text-foreground text-sm transition-colors"
                  autoComplete="off"
                />
                {memberSearchTerm.trim().length >= 2 && (
                  <div className="absolute z-20 left-0 right-0 mt-1 bg-card border border-border rounded-lg shadow-xl max-h-56 overflow-y-auto">
                    {(() => {
                      const q = memberSearchTerm.trim().toLowerCase();
                      const treffer = (alleMitglieder || [])
                        .filter(m => `${m.vorname || ''} ${m.nachname || ''}`.toLowerCase().includes(q))
                        .slice(0, 10);
                      if (treffer.length === 0) return <p className="px-3 py-2.5 text-xs text-muted-foreground">Kein Mitglied gefunden für „{memberSearchTerm}"</p>;
                      return treffer.map(m => {
                        const isSelected = !!verantwortlicheSelection[m.id];
                        return (
                          <button key={m.id} type="button"
                            onClick={() => {
                              setVerantwortlicheSelection(prev => ({ ...prev, [m.id]: true }));
                              setMemberSearchTerm('');
                            }}
                            className="w-full text-left px-3 py-2 flex items-center gap-2 hover:bg-primary/10 border-b border-border last:border-0 transition-colors">
                            <User size={13} className="text-muted-foreground shrink-0" />
                            <span className="text-sm text-foreground truncate">{m.vorname} {m.nachname}</span>
                            {m.ort && <span className="text-xs text-muted-foreground ml-auto shrink-0">{m.ort}</span>}
                            {isSelected && <UserCheck size={13} className="text-primary shrink-0" />}
                          </button>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowVerantwortlicherModal(false)}
                  className="flex-1 py-2 border border-border hover:bg-secondary text-foreground font-semibold text-sm rounded-lg transition-colors"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  onClick={handleSaveVerantwortliche}
                  disabled={savingVerantwortliche}
                  className="flex-1 py-2 bg-primary hover:bg-primary/80 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  {savingVerantwortliche ? (
                    <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Speichert…</>
                  ) : (
                    <><Save className="w-4 h-4" /> Speichern</>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SPARTENLEITER-HISTORIE MODAL */}
      {showHistorieModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="relative bg-card border border-border rounded-xl p-4 sm:p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setShowHistorieModal(false)}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-xl font-oswald uppercase tracking-wide text-foreground border-b border-border pb-3 mb-4">
              Spartenleiter-Historie
            </h3>

            {/* Formular: neuer/aktueller Eintrag */}
            <div className="space-y-4">
              <div className="flex gap-2">
                <button type="button"
                  onClick={() => setHistForm(f => ({ ...f, modus: 'mitglied' }))}
                  className={`flex-1 py-1.5 text-sm font-semibold rounded-lg border transition-colors ${histForm.modus === 'mitglied' ? 'bg-primary text-white border-primary' : 'bg-secondary/50 text-muted-foreground border-border hover:text-foreground'}`}>
                  Mitglied
                </button>
                <button type="button"
                  onClick={() => setHistForm(f => ({ ...f, modus: 'freitext' }))}
                  className={`flex-1 py-1.5 text-sm font-semibold rounded-lg border transition-colors ${histForm.modus === 'freitext' ? 'bg-primary text-white border-primary' : 'bg-secondary/50 text-muted-foreground border-border hover:text-foreground'}`}>
                  Freitext
                </button>
              </div>

              {histForm.modus === 'mitglied' ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="Mitglied suchen..."
                    value={histSearchTerm}
                    onChange={(e) => setHistSearchTerm(e.target.value)}
                    className="w-full bg-background border border-border hover:border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                  />
                  <div className="max-h-44 overflow-y-auto space-y-1 pr-2">
                    {histFilteredMembers.length === 0 ? (
                      <p className="text-center text-sm text-muted-foreground py-3">
                        Kein passendes Mitglied gefunden — nutze „Freitext“ für Personen ohne Datensatz.
                      </p>
                    ) : (
                      histFilteredMembers.map(m => (
                        <button type="button" key={m.id}
                          onClick={() => setHistForm(f => ({ ...f, mitglied_id: m.id }))}
                          className={`w-full flex items-center justify-between p-2 rounded transition-colors text-sm text-left ${histForm.mitglied_id === m.id ? 'bg-primary/20 border border-primary/50' : 'border border-transparent hover:bg-secondary/40'}`}>
                          <span className="text-foreground font-medium truncate">{m.vorname} {m.nachname}</span>
                          <span className="text-xs text-muted-foreground shrink-0 ml-2">{m.archiviert ? 'Ehemalig' : (m.ort || '')}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Name (frei)</label>
                  <input
                    type="text"
                    placeholder="z. B. Max Mustermann"
                    value={histForm.mitglied_name}
                    onChange={(e) => setHistForm(f => ({ ...f, mitglied_name: e.target.value }))}
                    className="w-full bg-background border border-border focus:border-primary focus:ring-1 focus:ring-primary rounded-lg px-3 py-2 text-foreground text-sm transition-colors"
                  />
                  <p className="text-xs text-muted-foreground mt-1">Für frühere Spartenleiter ohne Mitgliedsdatensatz (z. B. ausgetreten oder verstorben).</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Amt seit *</label>
                  <DateSelect name="von_datum" value={histForm.von_datum}
                    onChange={(e) => setHistForm(f => ({ ...f, von_datum: e.target.value }))}
                    className="w-full bg-background border border-border focus:border-primary rounded-lg px-2 py-1.5 text-foreground text-sm"
                    minYear={1950} maxYear={new Date().getFullYear() + 1} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">Amt bis (leer = heute)</label>
                  <DateSelect name="bis_datum" value={histForm.bis_datum}
                    onChange={(e) => setHistForm(f => ({ ...f, bis_datum: e.target.value }))}
                    className="w-full bg-background border border-border focus:border-primary rounded-lg px-2 py-1.5 text-foreground text-sm"
                    minYear={1950} maxYear={new Date().getFullYear() + 1} />
                </div>
              </div>

              <div className="flex gap-3 pt-2 border-t border-border">
                <button type="button" onClick={() => setShowHistorieModal(false)}
                  className="flex-1 py-2 border border-border hover:bg-secondary text-foreground font-semibold text-sm rounded-lg transition-colors">
                  Abbrechen
                </button>
                <button type="button" onClick={handleSaveHistorieEintrag} disabled={savingHistorie}
                  className="flex-1 py-2 bg-primary hover:bg-primary/80 disabled:opacity-50 text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2">
                  {savingHistorie ? (
                    <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Speichert…</>
                  ) : (
                    <><Save className="w-4 h-4" /> {histEditingId ? 'Aktualisieren' : 'Hinzufügen'}</>
                  )}
                </button>
              </div>
            </div>

            {/* Bestehende Einträge verwalten */}
            <div className="mt-6 pt-4 border-t border-border">
              <span className="text-muted-foreground block text-xs uppercase tracking-wider mb-2">Bestehende Einträge</span>
              {splatHistorie.length === 0 ? (
                <p className="text-sm text-muted-foreground italic">Noch keine Einträge.</p>
              ) : (
                <div className="space-y-1">
                  {splatHistorie.map(h => {
                    const aktiv = !h.bis_datum;
                    return (
                      <div key={h.id} className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className={`text-sm truncate ${aktiv ? 'text-foreground font-semibold' : 'text-muted-foreground'}`}>
                            {aktiv && <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500 mr-1.5 shrink-0" />}
                            {h.mitglied_name || 'Unbekannt'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {h.von_datum ? new Date(h.von_datum).toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }) : '–'}
                            {' – '}
                            {aktiv ? 'heute' : (h.bis_datum ? new Date(h.bis_datum).toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }) : '?')}
                          </span>
                          <button type="button" onClick={() => handleOpenHistorieEdit(h)}
                            className="p-1.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors">
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => handleDeleteHistorieEintrag(h.id)}
                            className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AnwesenheitModal({ termin, liste, setListe, onClose, onSave, speichert }) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-5 max-w-md w-full max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-oswald font-semibold text-lg uppercase tracking-wide text-foreground">Anwesenheit</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-muted-foreground mb-4">
          {new Date(termin.datum).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}
          {termin.uhrzeit ? `, ${termin.uhrzeit} Uhr` : ''}
        </p>
        <div className="flex gap-2 mb-3">
          <button
            onClick={() => setListe(liste.map(a => ({ ...a, anwesend: true })))}
            className="flex-1 py-2 min-h-[40px] rounded-lg bg-green-500/15 text-green-400 text-xs font-semibold hover:bg-green-500/25 transition-colors"
          >
            Alle anwesend
          </button>
          <button
            onClick={() => setListe(liste.map(a => ({ ...a, anwesend: false })))}
            className="flex-1 py-2 min-h-[40px] rounded-lg bg-secondary text-muted-foreground text-xs font-medium hover:text-foreground transition-colors"
          >
            Alle abwesend
          </button>
        </div>
        <div className="space-y-1.5">
          {liste.map((a, i) => (
            <div
              key={a.mitglied_id}
              className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border transition-colors ${a.anwesend ? 'bg-green-500/5 border-green-500/30' : 'border-border'}`}
            >
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium truncate ${a.anwesend ? 'text-foreground' : 'text-muted-foreground'}`}>{a.name}</p>
                {a.abgemeldet && (
                  <p className="text-[11px] text-red-400 mt-0.5">
                    Abgemeldet{a.grund ? `: ${a.grund}` : ''}
                  </p>
                )}
              </div>
              <button
                onClick={() => setListe(liste.map((x, xi) => xi === i ? { ...x, anwesend: !x.anwesend } : x))}
                className={`shrink-0 w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${a.anwesend ? 'bg-green-500/20 text-green-400' : 'bg-secondary text-muted-foreground hover:text-foreground'}`}
                title={a.anwesend ? 'Als abwesend markieren' : 'Als anwesend markieren'}
              >
                {a.anwesend ? <Check className="w-4 h-4" /> : <X className="w-4 h-4" />}
              </button>
            </div>
          ))}
          {liste.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-4">Keine aktiven Teilnehmer:innen</p>
          )}
        </div>
        <button
          onClick={onSave}
          disabled={speichert}
          className="mt-4 w-full py-3 min-h-[44px] rounded-lg bg-primary text-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          {speichert ? 'Speichern…' : 'Anwesenheit speichern'}
        </button>
      </div>
    </div>
  );
}

function AnalyseModal({ onClose, teilnehmer, teilnahmen, termine }) {
  // Nur Proben mit erfasster Anwesenheit zählen für die Quote
  const erfassteTerminIds = new Set(
    termine.filter(t => teilnahmen.some(p => p.termin_id === t.id && p.anwesend !== null && p.anwesend !== undefined)).map(t => t.id)
  );
  const erfassteProben = erfassteTerminIds.size;

  const zeilen = teilnehmer.map(m => {
    const eigene = teilnahmen.filter(p => p.mitglied_id === m.id);
    const inProben = eigene.filter(p => erfassteTerminIds.has(p.termin_id));
    const anwesend = inProben.filter(p => p.anwesend === true).length;
    const abwesend = inProben.filter(p => p.anwesend === false).length;
    const abgemeldet = eigene.filter(p => p.abgemeldet).length;
    const verspaetet = eigene.filter(p => p.abgemeldet && p.abgemeldet_verspaetet).length;
    const quote = (anwesend + abwesend) > 0 ? Math.round((anwesend / (anwesend + abwesend)) * 100) : null;
    return {
      id: m.id,
      name: String(m.vorname || '') + ' ' + String(m.nachname || '').trim(),
      anwesend, abwesend, abgemeldet, verspaetet, quote,
    };
  }).sort((a, b) => (a.quote ?? -1) - (b.quote ?? -1));

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-5 max-w-md w-full max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-oswald font-semibold text-lg uppercase tracking-wide text-foreground">Anwesenheits-Analyse</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-muted-foreground mb-4">
          {erfassteProben === 0
            ? 'Noch keine Anwesenheit erfasst.'
            : `${erfassteProben} ${erfassteProben === 1 ? 'Probe' : 'Proben'} mit erfasster Anwesenheit`}
        </p>
        <div className="space-y-1.5">
          {zeilen.map(z => (
            <div key={z.id} className="px-3 py-2 rounded-lg border border-border">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-foreground truncate">{z.name}</p>
                <span className={`text-sm font-bold tabular-nums shrink-0 ${
                  z.quote === null ? 'text-muted-foreground' : z.quote >= 80 ? 'text-green-400' : z.quote >= 50 ? 'text-yellow-400' : 'text-red-400'
                }`}>
                  {z.quote === null ? '–' : z.quote + '%'}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {z.anwesend}× anwesend · {z.abwesend}× abwesend · {z.abgemeldet}× abgemeldet
                {z.verspaetet > 0 && <span className="text-orange-400"> ({z.verspaetet}× verspätet)</span>}
              </p>
            </div>
          ))}
          {zeilen.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-4">Keine aktiven Teilnehmer:innen</p>
          )}
        </div>
      </div>
    </div>
  );
}