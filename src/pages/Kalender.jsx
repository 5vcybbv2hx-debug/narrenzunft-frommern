import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { base44 } from '@/api/base44Client';
import KalenderAboModal from '@/components/kalender/KalenderAboModal';
import { meldeAnAusfahrtSicher } from '@/lib/ausfahrtAnmeldung';
import QrKarussell from '@/components/ausfahrt/QrKarussell';
import { familienIdsAusVerwandtschaft, angemeldeteIdsFuerTermin } from '@/lib/kalenderMeineTermine';
import { useAuth } from '@/lib/AuthContext';
import { isAdmin } from '@/lib/roles';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar, List, ChevronLeft, ChevronRight, ChevronDown, Plus, Clock,
  MapPin, Download, Filter, X, Edit, LayoutTemplate, Bus, Car, AlertCircle, Search, Link2, QrCode, Printer } from 'lucide-react';
import { cachedFetch, clearEntityCache } from '../lib/entityCache';
import { useSwipe } from '@/hooks/useSwipe';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import PullToRefreshIndicator from '@/components/PullToRefreshIndicator';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth,
  addMonths, subMonths, parseISO, isToday, isSameDay, startOfDay, isBefore, isAfter, differenceInDays } from 'date-fns';
import { de } from 'date-fns/locale';
import KalenderTerminModal from '@/components/kalender/KalenderTerminModal';
import TrainingAnwesenheit from '@/components/kalender/TrainingAnwesenheit';
import { istU18 } from '@/lib/u18Begleitung';
import { U18BegleitungModal } from '@/components/veranstaltung/U18Begleitung';
import VeranstaltungBearbeitenModal from '@/components/kalender/VeranstaltungBearbeitenModal';
import VeranstaltungsvorlagenModal from '@/components/veranstaltung/VeranstaltungsvorlagenModal';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmProvider';

const TERMINART_FARBEN = {
  'Umzug':             'bg-primary/20 text-primary border-primary/30',
  'Abendveranstaltung':'bg-purple-500/20 text-purple-400 border-purple-500/30',
  'Ausfahrt-Umzug':    'bg-orange-500/20 text-orange-400 border-orange-500/30',
  'Ausfahrt-Veranstaltung':'bg-amber-500/20 text-amber-400 border-amber-500/30',
  'Arbeitsdienst':     'bg-blue-500/20 text-blue-400 border-blue-500/30',
  'Ausschusssitzung':  'bg-red-500/20 text-red-400 border-red-500/30',
  'Vorstandssitzung':  'bg-red-600/20 text-red-300 border-red-600/30',
  'Jugendtermin':      'bg-green-500/20 text-green-400 border-green-500/30',
  'Training':          'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  'Gruppen-Termin':    'bg-teal-500/20 text-teal-400 border-teal-500/30',
  'Intern':            'bg-gray-500/20 text-muted-foreground border-gray-500/30',
  'Sonstiges':         'bg-secondary text-muted-foreground border-border',
};

const TERMINART_DOT = {
  'Umzug':             'bg-primary',
  'Abendveranstaltung':'bg-purple-400',
  'Ausfahrt-Umzug':    'bg-orange-400',
  'Ausfahrt-Veranstaltung':'bg-amber-400',
  'Arbeitsdienst':     'bg-blue-400',
  'Ausschusssitzung':  'bg-red-400',
  'Vorstandssitzung':  'bg-red-300',
  'Jugendtermin':      'bg-green-400',
  'Training':          'bg-emerald-400',
  'Gruppen-Termin':    'bg-teal-400',
  'Intern':            'bg-gray-400',
  'Sonstiges':         'bg-muted-foreground',
};

// Welche Terminarten darf die jeweilige Rolle sehen?
const ROLLE_ERLAUBTE_SICHTBARKEIT = {
  mitglied:        ['alle'],
  spartenleiter:   ['alle', 'verantwortliche'],
  kassierer:       ['alle', 'verantwortliche'],
  stellv_vorstand: ['alle', 'verantwortliche', 'ausschuss', 'admin'],
  vorstand:        ['alle', 'verantwortliche', 'ausschuss', 'admin'],
  admin:           ['alle', 'verantwortliche', 'ausschuss', 'admin', 'eingeladen', 'haesgruppe'],
};

const ALLE_TERMINARTEN = ['Umzug','Abendveranstaltung','Ausfahrt-Umzug','Ausfahrt-Veranstaltung','Arbeitsdienst','Ausschusssitzung','Vorstandssitzung','Jugendtermin','Training','Gruppen-Termin','Intern','Sonstiges'];

export default function Kalender({ nur = 'alle' }) {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [ansicht, setAnsicht] = useState(searchParams.get('ansicht') || 'liste'); // 'monat' | 'liste'
  const [monat, setMonat] = useState(new Date());
  const [termine, setTermine] = useState([]);
  const [myMitglied, setMyMitglied] = useState(null);
  const [u18Offen, setU18Offen] = useState(null); // { terminId, mitgliedId, name }
  const [anmeldungen, setAnmeldungen] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedTermin, setSelectedTermin] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [editTermin, setEditTermin] = useState(null);
  const [filterArt, setFilterArt] = useState(searchParams.get('filter') || 'alle');
  const [showFilter, setShowFilter] = useState(false);
  const [downloadingFeed, setDownloadingFeed] = useState(false);
  const [showFeedMenu, setShowFeedMenu] = useState(false);
  const [showAboModal, setShowAboModal] = useState(false);
  const [showVeranstaltungModal, setShowVeranstaltungModal] = useState(false);
  const [editVeranstaltung, setEditVeranstaltung] = useState(null);
  const [showVorlagen, setShowVorlagen] = useState(false);
  const [showNeuDropdown, setShowNeuDropdown] = useState(false);
  const [zeigeVergangene, setZeigeVergangene] = useState(false);
  const [listLimit, setListLimit] = useState(30);
  const [ausfahrten, setAusfahrten] = useState([]);
  // Ist der Nutzer Busverantwortlicher mindestens einer Ausfahrt?
  const [busVerantwortlich, setBusVerantwortlich] = useState(false);
  const [ausfahrtAnmeldungen, setAusfahrtAnmeldungen] = useState([]);
  const [qrTermin, setQrTermin] = useState(null);
  const [submittingAusfahrtId, setSubmittingAusfahrtId] = useState(null);
  const [quelle, setQuelle] = useState(nur); // 'alle' | 'veranstaltung' | 'ausfahrt'
  const [suche, setSuche] = useState('');
  const [meineTeilnahmen, setMeineTeilnahmen] = useState([]);
  const [familienMitglieder, setFamilienMitglieder] = useState([]);
  const [familienAnmeldungen, setFamilienAnmeldungen] = useState([]);
  const [familienTeilnahmen, setFamilienTeilnahmen] = useState([]);
  const [familienAusfahrtAnmeldungen, setFamilienAusfahrtAnmeldungen] = useState([]);
  const [terminUmfang, setTerminUmfang] = useState(['meine', 'familie'].includes(searchParams.get('umfang')) ? searchParams.get('umfang') : 'alle');
  const [submittingKalenderId, setSubmittingKalenderId] = useState(null);
  const kalenderPending = useRef(new Set());

  const userRolle = user?.role || 'mitglied';
  const erlaubteSichtbarkeiten = ROLLE_ERLAUBTE_SICHTBARKEIT[userRolle] || ['alle'];

  useEffect(() => { if (user?.id) loadData(); }, [user?.id]);

  const loadData = async ({ leise } = {}) => {
    if (!leise) setLoading(true);
    try {
      // Welle A parallel: Termine (Cache), Ausfahrten (Cache), eigenes Mitglied
      const [result, ausfahrtData, myMArr] = await Promise.all([
        cachedFetch(`KalenderTermine|${user.id}`, () => base44.functions.invoke('getKalenderSicher', {}), 120000),
        cachedFetch(`Ausfahrt|${user.id}|liste`, () => base44.entities.Ausfahrt.list('datum', 300), 120000),
        base44.entities.Mitglied.filter({ user_id: user.id }),
      ]);
      if (!result.data.erfolg) {
        setLoading(false);
        return;
      }
      // Die Termine kommen aus getKalenderSicher und enthalten KEIN _bus_benoetigt
      // (nur _bus). Dadurch galt überall "Bus nötig" und der Kalender bot auch bei
      // Ausfahrten ohne Bus den Button "Mit Bus" an. Hier mit den echten
      // Ausfahrt-Daten zusammenführen (fehlend/null = Bus nötig, Altbestand).
      const busInfo = new Map(
        (ausfahrtData || []).map(a => [String(a.id), a.bus_benoetigt !== false])
      );
      const termineMitBus = (result.data.termine || []).map(t => {
        if (t._quelle !== 'ausfahrt') return t;
        const flag = busInfo.get(String(t._ausfahrt_id));
        return flag === undefined ? t : { ...t, _bus_benoetigt: flag };
      });
      setTermine(termineMitBus);
      const ausfahrtTermine = (ausfahrtData || []).map(a => ({
        id: `a_${a.id}`,
        _ausfahrt_id: a.id,
        _quelle: 'ausfahrt',
        titel: a.titel,
        datum: a.datum,
        startzeit: a.veranstaltungsbeginn || a.abfahrt_zeit || null,
        endzeit: a.rueckfahrt_zeit || null,
        ort: a.ort || null,
        terminart: a.typ === 'Umzug' ? 'Ausfahrt-Umzug' : 'Ausfahrt-Veranstaltung',
        sichtbarkeit: 'alle',
        beschreibung: a.notizen || null,
        anmeldbar: true,
        _bus: a.bus_benoetigt || false,
        _bus_benoetigt: a.bus_benoetigt !== false, // fehlend/null = Bus nötig (Altbestand)
        _busparkplatz_adresse: a.busparkplatz || null,
        _busparkplatz_treffzeit: a.bus_benoetigt ? (a.abfahrt_zeit && a.abfahrt_ort ? `${a.abfahrt_zeit} ${a.abfahrt_ort}` : null) : null,
        _abfahrt_ort: a.abfahrt_ort || null,
        _abfahrt_zeit: a.abfahrt_zeit || null,
        _status: a.status || 'Geplant',
        _anmeldung_start: a.anmeldung_start || null,
        _anmeldung_ende: a.anmeldung_ende || null,
        _startnummer: a.startnummer || null,
      }));
      setAusfahrten(ausfahrtTermine);

      const myM = myMArr[0] || null;
      setMyMitglied(myM);
      // Busverantwortlich in irgendeiner Ausfahrt? Gleiche Bedingung wie der Aufsichtslisten-Link.
      setBusVerantwortlich(!!myM && (ausfahrtData || []).some(a =>
        (a.bus_verantwortliche || []).map(String).includes(String(myM.id))
      ));
      setAnmeldungen([]);
      setMeineTeilnahmen([]);
      setFamilienMitglieder([]);
      setFamilienAnmeldungen([]);
      setFamilienTeilnahmen([]);
      setFamilienAusfahrtAnmeldungen([]);

      if (myM) {
        // Welle B parallel: alle eigenen Abhängigkeiten in einem Schwung
        const [anm, teilnahmen, direkt, umgekehrt, eigeneAusAnm, alleAusAnm] = await Promise.all([
          base44.entities.KalenderAnmeldung.filter({ mitglied_id: myM.id }, '-created_date', 500),
          base44.entities.Teilnahme.filter({ mitglied_id: myM.id }, '-created_date', 500),
          base44.entities.Verwandtschaft.filter({ mitglied_id: myM.id }),
          base44.entities.Verwandtschaft.filter({ verwandter_id: myM.id }),
          base44.entities.AusfahrtAnmeldung.filter({ mitglied_id: myM.id }, '-created_date', 500),
          admin ? base44.entities.AusfahrtAnmeldung.filter({}, '-created_date', 2000) : Promise.resolve(null),
        ]);
        setAnmeldungen(anm);
        setMeineTeilnahmen(teilnahmen || []);
        setAusfahrtAnmeldungen(admin ? (alleAusAnm || []) : (eigeneAusAnm || []));

        // Nur direkt verknüpfte Kinder und Ehepartner, Beziehungen in beide Richtungen.
        // Die sichtbaren Termine selbst kommen weiterhin ausschließlich aus getKalenderSicher.
        try {
          const ids = familienIdsAusVerwandtschaft([...(direkt || []), ...(umgekehrt || [])], myM.id);
          if (ids.length) {
            const familienDaten = await Promise.all(ids.map(async id => {
              const [mitglied, kalAnm, teil, ausAnm] = await Promise.all([
                base44.entities.Mitglied.filter({ id }),
                base44.entities.KalenderAnmeldung.filter({ mitglied_id: id }, '-created_date', 500),
                base44.entities.Teilnahme.filter({ mitglied_id: id }, '-created_date', 500),
                base44.entities.AusfahrtAnmeldung.filter({ mitglied_id: id }, '-created_date', 500),
              ]);
              return { mitglied: mitglied?.[0], kalAnm, teil, ausAnm };
            }));
            const gueltige = familienDaten.filter(x => x.mitglied && ids.includes(x.mitglied.id));
            setFamilienMitglieder(gueltige.map(x => x.mitglied));
            setFamilienAnmeldungen(gueltige.flatMap(x => x.kalAnm || []));
            setFamilienTeilnahmen(gueltige.flatMap(x => x.teil || []));
            setFamilienAusfahrtAnmeldungen(gueltige.flatMap(x => x.ausAnm || []));
          }
        } catch (e) {
          console.error('Familientermine laden:', e);
          toast.error('Familienanmeldungen konnten nicht geladen werden.');
        }
      }

      else if (admin) {
        // Admin ohne eigenes Mitgliederprofil: alle Ausfahrt-Anmeldungen (für Zähler)
        const allAnm = await base44.entities.AusfahrtAnmeldung.filter({}, '-created_date', 2000);
        setAusfahrtAnmeldungen(allAnm || []);
      } else {
        setAusfahrtAnmeldungen([]);
      }
    } catch (e) {
      console.error('[Kalender]', e instanceof Error ? e.message : e);
      setError(e instanceof Error ? e.message : 'Unbekannter Fehler');
    }
    setLoading(false);
  };

  const angemeldetePersonen = (termin, umfang = terminUmfang) => {
    const erlaubteIds = new Set([myMitglied?.id, ...(umfang === 'familie' ? familienMitglieder.map(m => m.id) : [])].filter(Boolean));
    if (!erlaubteIds.size) return [];
    const ids = angemeldeteIdsFuerTermin(termin, erlaubteIds,
      [...anmeldungen, ...familienAnmeldungen], [...meineTeilnahmen, ...familienTeilnahmen],
      [...ausfahrtAnmeldungen, ...familienAusfahrtAnmeldungen]);
    return ids.map(id => id === myMitglied?.id ? 'Du' :
      (familienMitglieder.find(m => m.id === id)?.vorname || 'Familie'));
  };

  /** Namen aller Personen (ich + Familie), die zu diesem Termin angemeldet sind.
   *  Bewusst unabhaengig vom Umfang-Schalter, damit die zugeklappte Karte immer
   *  zeigt, ob man angemeldet ist (Wunsch Vorstand 27.11.2026). */
  const anmeldeKurzInfo = (termin) => {
    const namen = angemeldetePersonen(termin, 'familie');
    if (termin._ausfahrt_id || termin._veranstaltung_id) return namen;
    // Normale Termine: wer nur auf der Warteliste steht, ist NICHT angemeldet.
    const wartend = new Set(
      [...anmeldungen, ...familienAnmeldungen]
        .filter(a => a.termin_id === termin.id && a.status === 'Warteliste')
        .map(a => a.mitglied_id)
    );
    if (!wartend.size) return namen;
    const erlaubt = [myMitglied, ...familienMitglieder].filter(Boolean);
    const nurWartend = new Set(erlaubt.filter(m => wartend.has(m.id)).map(m => m.id === myMitglied?.id ? 'Du' : (m.vorname || 'Familie')));
    return namen.filter(n => !nurWartend.has(n));
  };

  /** Anmeldungen der Familie fuer eine Ausfahrt als QR-Eintraege. */
  const qrEintraegeFuer = (termin) => {
    const aid = termin?._ausfahrt_id || termin?.id;
    if (!aid) return [];
    const alle = [...ausfahrtAnmeldungen, ...familienAusfahrtAnmeldungen]
      .filter(a => a.ausfahrt_id === aid && a.status !== 'Abgemeldet' && a.mitglied_id);
    const gesehen = new Set();
    const eintraege = [];
    for (const a of alle) {
      if (gesehen.has(a.mitglied_id)) continue;
      gesehen.add(a.mitglied_id);
      const fam = familienMitglieder.find(m => m.id === a.mitglied_id);
      const eigen = a.mitglied_id === myMitglied?.id;
      const name = eigen
        ? `${myMitglied?.vorname || ''} ${myMitglied?.nachname || ''}`.trim() || 'Du'
        : fam ? `${fam.vorname || ''} ${fam.nachname || ''}`.trim() : 'Familienmitglied';
      eintraege.push({ id: a.id, name, transport: a.transport || '', istFamilie: !eigen });
    }
    return eintraege;
  };

  /**
   * Wer kann bei dieser Ausfahrt mitkommen? Ich selbst plus die Familie.
   * Bereits angemeldete Personen sind als solche markiert und nicht waehlbar.
   */
  const familieOptionenFuer = (termin) => {
    const aid = termin?._ausfahrt_id || termin?.id;
    if (!aid) return [];
    const datum = termin?.datum;
    const registriert = new Set(
      [...ausfahrtAnmeldungen, ...familienAusfahrtAnmeldungen]
        .filter(a => a.ausfahrt_id === aid && a.status !== 'Abgemeldet' && a.mitglied_id)
        .map(a => a.mitglied_id)
    );
    const liste = [];
    if (myMitglied) {
      liste.push({
        id: myMitglied.id,
        name: `${myMitglied.vorname || ''} ${myMitglied.nachname || ''}`.trim() || 'Ich',
        istIch: true,
        istU18: istU18(myMitglied.geburtsdatum, datum),
        ohneGeburtsdatum: !myMitglied.geburtsdatum,
        bereitsAngemeldet: registriert.has(myMitglied.id),
      });
    }
    for (const m of familienMitglieder) {
      if (liste.some(x => x.id === m.id)) continue;
      liste.push({
        id: m.id,
        name: `${m.vorname || ''} ${m.nachname || ''}`.trim(),
        istIch: false,
        istU18: istU18(m.geburtsdatum, datum),
        ohneGeburtsdatum: !m.geburtsdatum,
        bereitsAngemeldet: registriert.has(m.id),
      });
    }
    return liste;
  };

  const gefilterteTermine = useMemo(() => {
    // Dedup: falls Backend schon Ausfahrten liefert, nicht doppelt reinmergen
    const backendIds = new Set(termine.map(t => t.id));
    const neueAusfahrten = ausfahrten.filter(a => !backendIds.has(a.id));
    let list = [...termine, ...neueAusfahrten];
    if (quelle === 'ausfahrt') list = list.filter(t => t._quelle === 'ausfahrt');
    else if (quelle === 'veranstaltung') list = list.filter(t => t._quelle === 'veranstaltung');
    if (filterArt !== 'alle') list = list.filter(t => t.terminart === filterArt);
    if (suche.trim()) {
      const q = suche.trim().toLowerCase();
      list = list.filter(t => (t.titel || '').toLowerCase().includes(q) || (t.ort || '').toLowerCase().includes(q));
    }
    if (terminUmfang !== 'alle') {
      list = list.filter(t => angemeldetePersonen(t).length > 0);
    }
    // Chronologisch: Datum zuerst, bei gleichem Datum nach Startzeit (Uhrzeit)
    return list.sort((a, b) => (a.datum || '').localeCompare(b.datum || '') || (a.startzeit || '').localeCompare(b.startzeit || ''));
  }, [termine, ausfahrten, filterArt, quelle, suche, terminUmfang, myMitglied, familienMitglieder, anmeldungen, familienAnmeldungen, meineTeilnahmen, familienTeilnahmen, ausfahrtAnmeldungen, familienAusfahrtAnmeldungen]);

  const termineImMonat = useMemo(() => {
    const start = format(startOfMonth(monat), 'yyyy-MM-dd');
    const end = format(endOfMonth(monat), 'yyyy-MM-dd');
    return gefilterteTermine.filter(t => t.datum >= start && t.datum <= end);
  }, [gefilterteTermine, monat]);

  const getTermineForDay = (day) => {
    const key = format(day, 'yyyy-MM-dd');
    return gefilterteTermine.filter(t => t.datum === key);
  };

  const meineAnmeldung = (terminId) => anmeldungen.find(a => a.termin_id === terminId && a.status === 'Angemeldet') ||
    anmeldungen.find(a => a.termin_id === terminId && a.status === 'Warteliste') ||
    anmeldungen.find(a => a.termin_id === terminId && a.status === 'Abgesagt');

  const handleAnmelden = async (termin) => {
    if (!myMitglied || kalenderPending.current.has(termin.id)) return;
    kalenderPending.current.add(termin.id);
    setSubmittingKalenderId(termin.id);
    try {
      const vorhandene = meineAnmeldung(termin.id);
      if (vorhandene?.status === 'Warteliste') {
        toast.info('Die Warteliste kann nur durch die Verwaltung geändert werden.');
        return;
      }
      if (vorhandene) {
        await base44.entities.KalenderAnmeldung.update(vorhandene.id, {
          status: vorhandene.status === 'Angemeldet' ? 'Abgesagt' : 'Angemeldet',
        });
      } else {
        await base44.entities.KalenderAnmeldung.create({ termin_id: termin.id, mitglied_id: myMitglied.id, status: 'Angemeldet' });
      }
      const anm = await base44.entities.KalenderAnmeldung.filter({ mitglied_id: myMitglied.id });
      setAnmeldungen(anm || []);
      // U18-Begleitbestätigung: gilt fuer ALLE Termine (Vorgabe Pierre 12.12.),
      // nicht mehr nur fuer Termine mit gesetztem Flag.
      if (istU18(myMitglied.geburtsdatum, termin.datum)) {
        setU18Offen({
          terminId: termin.id,
          mitgliedId: myMitglied.id,
          name: `${myMitglied.vorname || ''} ${myMitglied.nachname || ''}`.trim(),
        });
      }
    } catch (e) {
      console.error('Kalender-Anmeldung:', e);
      toast.error('Anmeldung konnte nicht geändert werden.');
    } finally {
      kalenderPending.current.delete(termin.id);
      setSubmittingKalenderId(null);
    }
  };

  // === Ausfahrt-Anmeldung ===
  /** Eigene Ausfahrt-Anmeldungen (und die der Familie) neu laden.
   *  Frueher wurde hier filter({}) benutzt: das liefert nur die ersten Datensaetze
   *  der ganzen Tabelle, die eigene Anmeldung fiel heraus und das gruene Haekchen
   *  verschwand nach dem Anmelden (Rueckmeldung 09.12.2026). */
  const ladeEigeneAusfahrtAnmeldungen = async () => {
    if (!myMitglied) return;
    const eigene = await base44.entities.AusfahrtAnmeldung.filter(
      { mitglied_id: myMitglied.id }, '-created_date', 500
    );
    const alle = admin
      ? await base44.entities.AusfahrtAnmeldung.filter({}, '-created_date', 2000)
      : null;
    setAusfahrtAnmeldungen(admin ? (alle || []) : (eigene || []));

    const familienIds = (familienMitglieder || []).map(m => m.id).filter(Boolean);
    if (familienIds.length) {
      const famAnm = await Promise.all(familienIds.map(id =>
        base44.entities.AusfahrtAnmeldung.filter({ mitglied_id: id }, '-created_date', 500)
      ));
      setFamilienAusfahrtAnmeldungen(famAnm.flat().filter(Boolean));
    }
  };

  const handleAusfahrtRegister = async (ausfahrtId, transport = 'Bus', personen = null) => {
    if (!myMitglied) return;
    // Ohne Auswahl: wie bisher nur ich selbst.
    const wer = (personen && personen.length ? personen : [myMitglied]).filter(Boolean);
    setSubmittingAusfahrtId(ausfahrtId);
    try {
      let neu = 0;
      for (const person of wer) {
        const res = await meldeAnAusfahrtSicher({
          ausfahrtId,
          mitgliedId: person.id,
          transport,
        });
        if (!res.bereitsAngemeldet) neu += 1;
      }

      // Nur Kinder, kein Erwachsener dabei: Erziehungsauftrag muss gesetzt werden.
      const ausfahrtDaten = ausfahrten.find(a => a.id === ausfahrtId) || termine.find(t => (t._ausfahrt_id || t.id) === ausfahrtId);
      const datum = ausfahrtDaten?.datum;
      // Die Optionen aus der Karte bringen istU18 schon mit; sonst am Datum rechnen.
      const nurKinder = wer.length > 0 && wer.every(p =>
        typeof p.istU18 === 'boolean' ? p.istU18 : istU18(p.geburtsdatum, datum));
      const kindNamen = wer
        .map(p => p.vorname || (p.name || '').split(' ')[0] || 'Kind')
        .join(' und ');

      if (nurKinder) {
        toast.warning(
          `Angemeldet: ${kindNamen}. Bitte jetzt die Aufsicht eintragen, sonst fährt ${wer.length > 1 ? 'die Kinder' : 'das Kind'} ohne Erziehungsauftrag.`,
          { duration: 8000 }
        );
        navigate(`/ausfahrten/${ausfahrtId}`);
      } else if (neu > 1) {
        toast.success(`${neu} Personen angemeldet.`);
      } else if (neu === 0) {
        toast.info('Die Auswahl war bereits angemeldet.');
      }

      await ladeEigeneAusfahrtAnmeldungen();
    } catch (e) {
      console.error('Anmeldung fehlgeschlagen:', e);
      toast.error('Bei der Anmeldung ist ein Fehler aufgetreten.');
    } finally {
      setSubmittingAusfahrtId(null);
    }
  };

  const handleAusfahrtUnregister = async (anmeldungId, ausfahrtId) => {
    if (!(await confirmDialog('Möchten Sie sich wirklich von dieser Ausfahrt abmelden?'))) return;
    setSubmittingAusfahrtId(ausfahrtId);
    try {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      await base44.entities.AusfahrtAnmeldung.update(anmeldungId, {
        status: 'Abgemeldet',
        abgemeldet_am: todayStr,
      });
      await ladeEigeneAusfahrtAnmeldungen();
    } catch (e) {
      console.error('Abmeldung fehlgeschlagen:', e);
      toast.error('Bei der Abmeldung ist ein Fehler aufgetreten.');
    } finally {
      setSubmittingAusfahrtId(null);
    }
  };

  const getAusfahrtAnmeldeStatus = (ausfahrtId) => {
    if (!myMitglied) return null;
    return ausfahrtAnmeldungen.find(a => 
      a.ausfahrt_id === ausfahrtId && a.mitglied_id === myMitglied.id &&
      a.status !== 'Abgemeldet'
    );
  };

  /** Aktive Anmeldungen getrennt nach Bus und Privat (Wunsch Pierre 15.12.) */
  const getAusfahrtTransportSplit = (ausfahrtId) => {
    const aktiv = ausfahrtAnmeldungen.filter(a => a.ausfahrt_id === ausfahrtId && a.status !== 'Abgemeldet');
    return {
      bus: aktiv.filter(a => a.transport === 'Bus').length,
      privat: aktiv.filter(a => a.transport === 'Privat').length,
    };
  };

  const getAusfahrtAnmeldeCount = (ausfahrtId) => {
    return ausfahrtAnmeldungen.filter(a => 
      a.ausfahrt_id === ausfahrtId && a.status !== 'Abgemeldet'
    ).length;
  };

  const isAusfahrtRegistrationOpen = (termin) => {
    const status = termin._status;
    if (status === 'Abgesagt' || status === 'Abgeschlossen') return false;
    const regStart = termin._anmeldung_start ? startOfDay(parseISO(termin._anmeldung_start)) : null;
    const regEnd = termin._anmeldung_ende ? startOfDay(parseISO(termin._anmeldung_ende)) : null;
    // Anmeldezeitraum gesetzt -> Fenster entscheidet live (unabhaengig vom gespeicherten Status,
    // der erst beim Oeffnen der Detailseite nachgezogen wird)
    if (regStart || regEnd) {
      const today = startOfDay(new Date());
      if (regStart && isBefore(today, regStart)) return false;
      if (regEnd && isAfter(today, regEnd)) return false;
      return true;
    }
    // Kein Zeitraum gesetzt -> gespeicherter Status entscheidet (wie bisher)
    return status === 'Anmeldung offen';
  };

  const canUnregisterAusfahrt = (termin) => {
    if (!termin.datum) return false;
    const today = startOfDay(new Date());
    const datum = startOfDay(parseISO(termin.datum));
    return differenceInDays(datum, today) >= 3;
  };

  const handleDownloadFeed = async (feedTyp) => {
    setDownloadingFeed(true);
    try {
      // mitglied_id wird serverseitig über den authentifizierten User ermittelt – nicht vom Frontend übergeben
      const res = await base44.functions.invoke('kalenderFeed', {
        feed_typ: feedTyp,
      });
      const blob = new Blob([res.data], { type: 'text/calendar' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${feedTyp}-kalender.ics`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Kalender-Download fehlgeschlagen:', e);
    }
    setDownloadingFeed(false);
  };

  const tage = eachDayOfInterval({ start: startOfMonth(monat), end: endOfMonth(monat) });

  // Pull-to-Refresh (leise: ohne Full-Screen-Skeleton) + Monats-Wischen
  const loadDataRef = useRef(loadData);
  loadDataRef.current = loadData;
  const { pullDistance, refreshing } = usePullToRefresh(useCallback(async () => {
    clearEntityCache();
    await loadDataRef.current({ leise: true });
  }, []));

  const monatSwipe = useSwipe({
    onSwipeLeft: () => setMonat(m => addMonths(m, 1)),
    onSwipeRight: () => setMonat(m => subMonths(m, 1)),
    enabled: ansicht === 'monat',
  });

  if (error) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <AlertCircle size={32} className="text-red-400" />
      <p className="text-sm text-muted-foreground">Kalender konnte nicht geladen werden</p>
      <button onClick={() => { setError(null); loadData(); }} className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors">
        Erneut versuchen
      </button>
    </div>
  );

  if (loading) return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="flex flex-col items-center gap-3">
        <div className="w-9 h-9 border-[3px] border-border border-t-primary rounded-full animate-spin" />
        <p className="text-xs text-muted-foreground">Kalender wird geladen…</p>
      </div>
    </div>
  );

  // ── Filter-Status (kompakt: alles Laeuftzeichen steckt im Filter-Sheet) ──
  const QUELL_OPTIONEN = [
    { key: 'alle', label: 'Alle' },
    { key: 'veranstaltung', label: 'Veranstaltungen' },
    { key: 'ausfahrt', label: 'Bus' },
  ];
  const quelleLabel = (key) => (QUELL_OPTIONEN.find(q => q.key === key) || {}).label || key;
  const hatAktiveFilter = filterArt !== 'alle' || terminUmfang !== 'alle' || suche.trim() !== '' || quelle !== nur;
  const heuteStr = format(new Date(), 'yyyy-MM-dd');
  const kommendCount = gefilterteTermine.filter(t => (t.datum || '') >= heuteStr).length;
  const vergangeneCount = gefilterteTermine.length - kommendCount;
  const resetAlleFilter = () => {
    setFilterArt('alle');
    setTerminUmfang('alle');
    setListLimit(30);
    setSuche('');
    setQuelle(nur);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('filter');
      next.delete('umfang');
      return next;
    });
  };

  return (
    <div className="px-3 sm:px-4 lg:px-6 py-4 sm:py-6 max-w-3xl mx-auto">
      <PullToRefreshIndicator pullDistance={pullDistance} refreshing={refreshing} />
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-2xl font-oswald font-semibold text-foreground tracking-wide">
            {quelle === 'ausfahrt' ? 'Bus & Ausfahrten' : quelle === 'veranstaltung' ? 'Veranstaltungen' : 'Kalender'}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">{gefilterteTermine.length} Termine · {format(new Date(), 'MMMM yyyy', { locale: de })}</p>
        </div>
        <div className="flex items-center gap-2">
          {/* Narrenfahrplan drucken: fest fuer den Vorstand, jedes Jahr neu (Vorgabe Pierre 14.12.) */}
          {quelle === 'ausfahrt' && admin && (
            <Link
              to="/narrenfahrplan"
              className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-secondary text-muted-foreground hover:text-foreground transition-colors"
              title="Narrenfahrplan drucken"
            >
              <Printer size={18} />
            </Link>
          )}
          <div className="relative">
            <button
              onClick={() => { setShowFeedMenu(v => !v); setShowNeuDropdown(false); }}
              disabled={downloadingFeed}
              className={`p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg transition-colors ${showFeedMenu ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground hover:text-foreground'}`}
              title="Kalender abonnieren oder herunterladen"
            >
              <Download size={18} />
            </button>
            {showFeedMenu && (
              <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-xl shadow-lg z-30 min-w-[240px] overflow-hidden">
                <button onClick={() => { setShowFeedMenu(false); handleDownloadFeed('mitglieder'); }}
                  className="w-full flex items-center gap-3 px-4 py-3 text-sm text-foreground hover:bg-secondary transition-colors border-b border-border">
                  <Download size={15} className="text-primary shrink-0" />
                  <div className="text-left">
                    <p className="font-medium">ICS herunterladen</p>
                    <p className="text-xs text-muted-foreground">Einmaliger Schnappschuss als Datei</p>
                  </div>
                </button>
                <button onClick={() => { setShowFeedMenu(false); setShowAboModal(true); }}
                  className="w-full flex items-center gap-3 px-4 py-3 text-sm text-foreground hover:bg-secondary transition-colors">
                  <Link2 size={15} className="text-primary shrink-0" />
                  <div className="text-left">
                    <p className="font-medium">Live-Kalender abonnieren</p>
                    <p className="text-xs text-muted-foreground">Hält sich automatisch aktuell</p>
                  </div>
                </button>
              </div>
            )}
          </div>
          <button
            onClick={() => setShowFilter(!showFilter)}
            className={`relative p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg transition-colors ${showFilter || hatAktiveFilter ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground hover:text-foreground'}`}
          >
            <Filter size={18} />
          </button>
          {admin && (
            <div className="relative">
              <button
                onClick={() => { setShowNeuDropdown(v => !v); setShowFeedMenu(false); }}
                className="flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors"
              >
                <Plus size={16} /> <span className="hidden sm:inline">Neu</span> <ChevronRight size={12} className={`transition-transform ${showNeuDropdown ? 'rotate-90' : ''}`} />
              </button>
              {showNeuDropdown && (
                <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-xl shadow-lg z-30 min-w-[220px] overflow-hidden">
                  <button onClick={() => { setShowNeuDropdown(false); setEditTermin(null); setShowModal(true); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-foreground hover:bg-secondary transition-colors border-b border-border">
                    <Calendar size={15} className="text-primary shrink-0" />
                    <div className="text-left">
                      <p className="font-medium">Kalendertermin</p>
                      <p className="text-xs text-muted-foreground">Sitzung, Arbeitsdienst, intern…</p>
                    </div>
                  </button>
                  <button onClick={() => { setShowNeuDropdown(false); navigate('/veranstaltungen/neu'); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-foreground hover:bg-secondary transition-colors border-b border-border">
                    <Calendar size={15} className="text-purple-400 shrink-0" />
                    <div className="text-left">
                      <p className="font-medium">Eigene Veranstaltung</p>
                      <p className="text-xs text-muted-foreground">Intern, Fest, Arbeitsdienst…</p>
                    </div>
                  </button>
                  <button onClick={() => { setShowNeuDropdown(false); navigate('/ausfahrten/neu'); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-foreground hover:bg-secondary transition-colors border-b border-border">
                    <Calendar size={15} className="text-orange-400 shrink-0" />
                    <div className="text-left">
                      <p className="font-medium">Ausfahrt</p>
                      <p className="text-xs text-muted-foreground">Umzug / Veranstaltung mit Bus</p>
                    </div>
                  </button>
                  <button onClick={() => { setShowNeuDropdown(false); setShowVorlagen(true); }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm text-foreground hover:bg-secondary transition-colors">
                    <LayoutTemplate size={15} className="text-muted-foreground shrink-0" />
                    <div className="text-left">
                      <p className="font-medium">Vorlagen verwalten</p>
                      <p className="text-xs text-muted-foreground">Veranstaltungsvorlagen</p>
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Fahrplan drucken: Einstieg zur Taschenkarte (Verwaltung und Busverantwortliche) */}
      {quelle === 'ausfahrt' && (admin || busVerantwortlich) && (
        <Link
          to="/fahrplan-druck"
          className="inline-flex items-center gap-2 mb-3 px-3 py-2.5 min-h-[44px] rounded-lg bg-secondary border border-border text-foreground text-sm font-semibold hover:border-primary/40 transition-colors"
        >
          <Printer size={16} className="text-primary" /> Fahrplan drucken
        </Link>
      )}

      {/* Aktive Filter als kompakte, abwaehlbare Chips */}
      {hatAktiveFilter && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          {quelle !== nur && (
            <button onClick={() => setQuelle(nur)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 text-primary text-xs font-medium border border-primary/30 hover:bg-primary/25 transition-colors">
              <X size={11} /> {quelleLabel(quelle)}
            </button>
          )}
          {terminUmfang !== 'alle' && (
            <button onClick={() => { setTerminUmfang('alle'); setListLimit(30); setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('umfang'); return next; }); }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 text-primary text-xs font-medium border border-primary/30 hover:bg-primary/25 transition-colors">
              <X size={11} /> {terminUmfang === 'meine' ? 'Meine Termine' : 'Familie'}
            </button>
          )}
          {filterArt !== 'alle' && (
            <button onClick={() => { setFilterArt('alle'); setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('filter'); return next; }); }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 text-primary text-xs font-medium border border-primary/30 hover:bg-primary/25 transition-colors">
              <X size={11} /> {filterArt}
            </button>
          )}
          {suche.trim() !== '' && (
            <button onClick={() => setSuche('')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 text-primary text-xs font-medium border border-primary/30 hover:bg-primary/25 transition-colors max-w-[200px]">
              <X size={11} /> <span className="truncate">„{suche}"</span>
            </button>
          )}
        </div>
      )}

      {/* Filter-Sheet: Suche, Quelle, Umfang, Terminart */}
      {showFilter && (
        <div className="bg-card border border-border rounded-xl p-4 mb-4 space-y-4">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              value={suche}
              onChange={e => setSuche(e.target.value)}
              placeholder="Suchen (Titel / Ort)…"
              className="w-full pl-9 pr-8 py-2.5 min-h-[44px] rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
            />
            {suche && (
              <button onClick={() => setSuche('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground">
                <X size={14} />
              </button>
            )}
          </div>

          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Quelle</p>
            <div className="flex gap-1.5 p-1 bg-secondary rounded-lg">
              {QUELL_OPTIONEN.map(q => (
                <button key={q.key} onClick={() => setQuelle(q.key)}
                  className={`flex-1 px-3 py-2 min-h-[40px] rounded-md text-xs font-semibold transition-all ${quelle === q.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          {/* Nur aktive eigene bzw. direkt verknuepfte Familienanmeldungen anzeigen. */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Umfang</p>
            <div className="flex gap-1.5 p-1 bg-secondary rounded-lg" role="group" aria-label="Terminumfang">
              {[
                { key: 'alle', label: 'Alle' },
                { key: 'meine', label: 'Meine' },
                ...(familienMitglieder.length || terminUmfang === 'familie' ? [{ key: 'familie', label: 'Familie' }] : []),
              ].map(option => (
                <button key={option.key} type="button" aria-pressed={terminUmfang === option.key}
                  onClick={() => {
                    setTerminUmfang(option.key);
                    setListLimit(30);
                    setSearchParams(prev => {
                      const next = new URLSearchParams(prev);
                      if (option.key === 'alle') next.delete('umfang');
                      else next.set('umfang', option.key);
                      return next;
                    });
                  }}
                  className={`flex-1 px-2 py-2 min-h-[40px] rounded-md text-xs font-semibold transition-all ${terminUmfang === option.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Terminart</p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => { setFilterArt('alle'); setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('filter'); return next; }); }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all border ${filterArt === 'alle' ? 'bg-primary text-white border-primary' : 'bg-secondary text-muted-foreground border-border hover:border-primary/40'}`}
              >
                Alle
              </button>
              {ALLE_TERMINARTEN.map(art => (
                <button
                  key={art}
                  onClick={() => { setFilterArt(art); setSearchParams(prev => { const next = new URLSearchParams(prev); next.set('filter', art); return next; }); }}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all border ${filterArt === art ? 'bg-primary text-white border-primary' : `${TERMINART_FARBEN[art]} border`}`}
                >
                  {art}
                </button>
              ))}
            </div>
          </div>

          {hatAktiveFilter && (
            <button onClick={resetAlleFilter}
              className="w-full py-2.5 min-h-[44px] rounded-lg bg-secondary text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
              Alle Filter zurücksetzen
            </button>
          )}
        </div>
      )}

      {/* Kompakte Segmentleiste: Ansicht + Zeitraum */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex gap-1 p-1 bg-secondary rounded-lg">
          <button
            onClick={() => { setAnsicht('liste'); setSearchParams(prev => { const next = new URLSearchParams(prev); next.set('ansicht', 'liste'); return next; }); }}
            className={`flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-md text-xs sm:text-sm font-semibold transition-all ${ansicht === 'liste' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <List size={14} /> Liste
          </button>
          <button
            onClick={() => { setAnsicht('monat'); setSearchParams(prev => { const next = new URLSearchParams(prev); next.set('ansicht', 'monat'); return next; }); }}
            className={`flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-md text-xs sm:text-sm font-semibold transition-all ${ansicht === 'monat' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <Calendar size={14} /> Monat
          </button>
        </div>
        {ansicht === 'liste' && (
          <div className="flex gap-1 p-1 bg-secondary rounded-lg">
            <button
              onClick={() => setZeigeVergangene(false)}
              className={`px-3 py-1.5 min-h-[38px] rounded-md text-xs sm:text-sm font-semibold transition-all ${!zeigeVergangene ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              Kommend ({kommendCount})
            </button>
            <button
              onClick={() => setZeigeVergangene(true)}
              className={`px-3 py-1.5 min-h-[38px] rounded-md text-xs sm:text-sm font-semibold transition-all ${zeigeVergangene ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              Vergangen ({vergangeneCount})
            </button>
          </div>
        )}
      </div>

      {/* MONATSANSICHT */}
      {ansicht === 'monat' && (
        <div {...monatSwipe} className="bg-card border border-border rounded-xl overflow-hidden mb-4 touch-pan-y">
          {/* Monat-Navigation */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <button onClick={() => setMonat(subMonths(monat, 1))} className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-secondary transition-colors text-muted-foreground">
              <ChevronLeft size={18} />
            </button>
            <h2 className="font-oswald font-semibold text-foreground text-lg">
              {format(monat, 'MMMM yyyy', { locale: de })}
            </h2>
            <button onClick={() => setMonat(addMonths(monat, 1))} className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-secondary transition-colors text-muted-foreground">
              <ChevronRight size={18} />
            </button>
          </div>

          {/* Wochentage */}
          <div className="grid grid-cols-7 border-b border-border">
            {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => (
              <div key={d} className="text-center text-xs text-muted-foreground py-2 font-medium">{d}</div>
            ))}
          </div>

          {/* Tage */}
          <div className="grid grid-cols-7">
            {/* Lücke für Wochenstart */}
            {Array.from({ length: (new Date(format(startOfMonth(monat), 'yyyy-MM-dd')).getDay() + 6) % 7 }).map((_, i) => (
              <div key={`empty-${i}`} className="h-16 border-b border-r border-border/50" />
            ))}
            {tage.map(day => {
              const dayTermine = getTermineForDay(day);
              const heute = isToday(day);
              const gleichesMonat = isSameMonth(day, monat);
              return (
                <button
                  key={day.toISOString()}
                  onClick={() => dayTermine.length > 0 && setSelectedTermin({ day, termine: dayTermine })}
                  title={dayTermine.length > 0 ? `${dayTermine.length} Termin(e) — Details anzeigen` : undefined}
                  className={`h-16 border-b border-r border-border/50 p-1 text-left relative transition-colors ${
                    selectedTermin && isSameDay(selectedTermin.day, day) ? 'bg-secondary ring-1 ring-inset ring-primary/60'
                      : heute ? 'bg-primary/10 hover:bg-primary/15'
                      : dayTermine.length > 0 ? 'hover:bg-secondary/50 active:bg-secondary'
                      : ''
                  } ${!gleichesMonat ? 'opacity-30' : ''}`}
                >
                  <span className={`text-xs font-medium block text-center w-6 h-6 rounded-full flex items-center justify-center mx-auto mb-1 ${heute ? 'bg-primary text-white' : 'text-foreground'}`}>
                    {format(day, 'd')}
                  </span>
                  <div className="flex flex-wrap gap-1 justify-center">
                    {dayTermine.slice(0, 3).map(t => (
                      <span key={t.id} className={`w-2 h-2 rounded-full ${TERMINART_DOT[t.terminart] || 'bg-primary'}`} />
                    ))}
                    {dayTermine.length > 3 && <span className="text-[10px] text-muted-foreground leading-none">+{dayTermine.length - 3}</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Tages-Popup */}
          {selectedTermin && (
            <div className="border-t border-border p-4 space-y-2">
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-semibold text-foreground">
                  {format(selectedTermin.day, 'EEEE, d. MMMM', { locale: de })}
                </p>
                <button onClick={() => setSelectedTermin(null)} className="p-2 rounded text-muted-foreground hover:text-foreground">
                  <X size={14} />
                </button>
              </div>
              {selectedTermin.termine.map(t => (
                <TerminKarte
                  key={t.id}
                  termin={t}
                  anmeldung={meineAnmeldung(t.id)}
                  teilnahme={t._veranstaltung_id ? (meineTeilnahmen.find(x => x.veranstaltung_id === t._veranstaltung_id && !['Abgesagt'].includes(x.status)) || null) : null}
                  onAnmelden={() => handleAnmelden(t)}
                  submittingKalender={submittingKalenderId === t.id}
                  myMitglied={myMitglied}
                  angemeldetePersonen={terminUmfang === 'familie' ? angemeldetePersonen(t) : []}
                  anmeldeKurzInfo={anmeldeKurzInfo(t)}
                  onEdit={admin ? () => { setEditTermin(t); setShowModal(true); } : null}
                  onEditVeranstaltung={admin ? (v) => { setEditVeranstaltung(v); setShowVeranstaltungModal(true); } : null}
                  ausfahrtAnmeldung={t._quelle === 'ausfahrt' ? getAusfahrtAnmeldeStatus(t._ausfahrt_id) : null}
                  onShowQR={t._quelle === 'ausfahrt' ? () => setQrTermin(t) : null}
                  hatQR={t._quelle === 'ausfahrt' && qrEintraegeFuer(t).length > 0}
                  ausfahrtAnmeldeCount={t._quelle === 'ausfahrt' ? getAusfahrtAnmeldeCount(t._ausfahrt_id) : 0}
                  ausfahrtTransportSplit={t._quelle === 'ausfahrt' ? getAusfahrtTransportSplit(t._ausfahrt_id) : null}
                  isAusfahrtOpen={t._quelle === 'ausfahrt' ? isAusfahrtRegistrationOpen(t) : false}
                  canUnregisterAusfahrt={t._quelle === 'ausfahrt' ? canUnregisterAusfahrt(t) : false}
                  onAusfahrtRegister={t._quelle === 'ausfahrt' ? (transport, ids) => handleAusfahrtRegister(t._ausfahrt_id, transport, ids ? (familieOptionenFuer(t) || []).filter(o => ids.includes(o.id)) : null) : null}
                  familieOptionen={t._quelle === 'ausfahrt' ? familieOptionenFuer(t) : []}
                  onAusfahrtUnregister={t._quelle === 'ausfahrt' ? () => {
                    const anm = getAusfahrtAnmeldeStatus(t._ausfahrt_id);
                    if (anm) handleAusfahrtUnregister(anm.id, t._ausfahrt_id);
                  } : null}
                  submittingAusfahrt={submittingAusfahrtId}
                  compact
                />
              ))}
            </div>
          )}

          {/* Monatsübersicht */}
          <div className="p-4 border-t border-border">
            <p className="text-xs text-muted-foreground mb-3">{termineImMonat.length} Termine diesen Monat</p>
            <div className="space-y-2">
              {termineImMonat.map(t => (
                <TerminKarte
                  key={t.id}
                  termin={t}
                  anmeldung={meineAnmeldung(t.id)}
                  teilnahme={t._veranstaltung_id ? (meineTeilnahmen.find(x => x.veranstaltung_id === t._veranstaltung_id && !['Abgesagt'].includes(x.status)) || null) : null}
                  onAnmelden={() => handleAnmelden(t)}
                  submittingKalender={submittingKalenderId === t.id}
                  myMitglied={myMitglied}
                  angemeldetePersonen={terminUmfang === 'familie' ? angemeldetePersonen(t) : []}
                  anmeldeKurzInfo={anmeldeKurzInfo(t)}
                  onEdit={admin ? () => { setEditTermin(t); setShowModal(true); } : null}
                  onEditVeranstaltung={admin ? (v) => { setEditVeranstaltung(v); setShowVeranstaltungModal(true); } : null}
                  ausfahrtAnmeldung={t._quelle === 'ausfahrt' ? getAusfahrtAnmeldeStatus(t._ausfahrt_id) : null}
                  onShowQR={t._quelle === 'ausfahrt' ? () => setQrTermin(t) : null}
                  hatQR={t._quelle === 'ausfahrt' && qrEintraegeFuer(t).length > 0}
                  ausfahrtAnmeldeCount={t._quelle === 'ausfahrt' ? getAusfahrtAnmeldeCount(t._ausfahrt_id) : 0}
                  ausfahrtTransportSplit={t._quelle === 'ausfahrt' ? getAusfahrtTransportSplit(t._ausfahrt_id) : null}
                  isAusfahrtOpen={t._quelle === 'ausfahrt' ? isAusfahrtRegistrationOpen(t) : false}
                  canUnregisterAusfahrt={t._quelle === 'ausfahrt' ? canUnregisterAusfahrt(t) : false}
                  onAusfahrtRegister={t._quelle === 'ausfahrt' ? (transport, ids) => handleAusfahrtRegister(t._ausfahrt_id, transport, ids ? (familieOptionenFuer(t) || []).filter(o => ids.includes(o.id)) : null) : null}
                  familieOptionen={t._quelle === 'ausfahrt' ? familieOptionenFuer(t) : []}
                  onAusfahrtUnregister={t._quelle === 'ausfahrt' ? () => {
                    const anm = getAusfahrtAnmeldeStatus(t._ausfahrt_id);
                    if (anm) handleAusfahrtUnregister(anm.id, t._ausfahrt_id);
                  } : null}
                  submittingAusfahrt={submittingAusfahrtId}
                  compact
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* LISTENANSICHT */}
      {ansicht === 'liste' && (() => {
        const today = format(new Date(), 'yyyy-MM-dd');
        const listeKommend = gefilterteTermine.filter(t => t.datum >= today);
        const listeVergangen = gefilterteTermine.filter(t => t.datum < today).reverse();
        const listeAnzeigen = zeigeVergangene ? listeVergangen : listeKommend;
        return (
          <div className="space-y-3">
            {listeAnzeigen.length === 0 ? (
              <div className="text-center py-16 bg-card border border-border rounded-xl">
                <Calendar size={36} className="text-muted-foreground/40 mx-auto mb-3" />
                <p className="text-muted-foreground">{terminUmfang !== 'alle' ? 'Keine passenden Anmeldungen gefunden' : zeigeVergangene ? 'Keine vergangenen Termine' : 'Keine bevorstehenden Termine'}</p>
                {admin && terminUmfang === 'alle' && !zeigeVergangene && (
                  <button onClick={() => { setEditTermin(null); setShowModal(true); }} className="mt-3 text-sm text-primary hover:underline">
                    Ersten Termin erstellen
                  </button>
                )}
              </div>
            ) : (
              listeAnzeigen.slice(0, listLimit).map(t => (
                <TerminKarte
                  key={t.id}
                  termin={t}
                  anmeldung={meineAnmeldung(t.id)}
                  teilnahme={t._veranstaltung_id ? (meineTeilnahmen.find(x => x.veranstaltung_id === t._veranstaltung_id && !['Abgesagt'].includes(x.status)) || null) : null}
                  onAnmelden={() => handleAnmelden(t)}
                  submittingKalender={submittingKalenderId === t.id}
                  myMitglied={myMitglied}
                  angemeldetePersonen={terminUmfang === 'familie' ? angemeldetePersonen(t) : []}
                  anmeldeKurzInfo={anmeldeKurzInfo(t)}
                  onEdit={admin ? () => { setEditTermin(t); setShowModal(true); } : null}
                  onEditVeranstaltung={admin ? (v) => { setEditVeranstaltung(v); setShowVeranstaltungModal(true); } : null}
                  ausfahrtAnmeldung={t._quelle === 'ausfahrt' ? getAusfahrtAnmeldeStatus(t._ausfahrt_id) : null}
                  onShowQR={t._quelle === 'ausfahrt' ? () => setQrTermin(t) : null}
                  hatQR={t._quelle === 'ausfahrt' && qrEintraegeFuer(t).length > 0}
                  ausfahrtAnmeldeCount={t._quelle === 'ausfahrt' ? getAusfahrtAnmeldeCount(t._ausfahrt_id) : 0}
                  ausfahrtTransportSplit={t._quelle === 'ausfahrt' ? getAusfahrtTransportSplit(t._ausfahrt_id) : null}
                  isAusfahrtOpen={t._quelle === 'ausfahrt' ? isAusfahrtRegistrationOpen(t) : false}
                  canUnregisterAusfahrt={t._quelle === 'ausfahrt' ? canUnregisterAusfahrt(t) : false}
                  onAusfahrtRegister={t._quelle === 'ausfahrt' ? (transport, ids) => handleAusfahrtRegister(t._ausfahrt_id, transport, ids ? (familieOptionenFuer(t) || []).filter(o => ids.includes(o.id)) : null) : null}
                  familieOptionen={t._quelle === 'ausfahrt' ? familieOptionenFuer(t) : []}
                  onAusfahrtUnregister={t._quelle === 'ausfahrt' ? () => {
                    const anm = getAusfahrtAnmeldeStatus(t._ausfahrt_id);
                    if (anm) handleAusfahrtUnregister(anm.id, t._ausfahrt_id);
                  } : null}
                  submittingAusfahrt={submittingAusfahrtId}
                />
              ))
            )}
            {listeAnzeigen.length > listLimit && (
              <button
                onClick={() => setListLimit(l => l + 30)}
                className="w-full py-3 rounded-lg bg-secondary text-sm text-foreground hover:bg-border transition-colors"
              >
                Mehr laden ({listeAnzeigen.length - listLimit} weitere)
              </button>
            )}
          </div>
        );
      })()}

      {/* Modal KalenderTermin */}
      {showModal && (
        <KalenderTerminModal
          termin={editTermin}
          onClose={() => { setShowModal(false); setEditTermin(null); }}
          onSaved={() => { clearEntityCache('KalenderTermine'); setShowModal(false); setEditTermin(null); loadData(); }}
        />
      )}

      {/* Modal Veranstaltung (auswärtig) */}
      {showVeranstaltungModal && (
        <VeranstaltungBearbeitenModal
          veranstaltung={editVeranstaltung}
          onClose={() => { setShowVeranstaltungModal(false); setEditVeranstaltung(null); }}
          onSaved={() => { clearEntityCache('KalenderTermine'); setShowVeranstaltungModal(false); setEditVeranstaltung(null); loadData(); }}
        />
      )}

      {/* Vorlagen Modal */}
      {showVorlagen && <VeranstaltungsvorlagenModal onClose={() => { setShowVorlagen(false); clearEntityCache('KalenderTermine'); loadData(); }} />}

      {/* Dropdown schließen bei Klick außerhalb */}
      {showNeuDropdown && <div className="fixed inset-0 z-20" onClick={() => setShowNeuDropdown(false)} />}
      {showAboModal && <KalenderAboModal onClose={() => setShowAboModal(false)} />}

      {/* QR-Karussell der angemeldeten Familie */}
      <QrKarussell
        open={!!qrTermin}
        onClose={() => setQrTermin(null)}
        eintraege={qrTermin ? qrEintraegeFuer(qrTermin) : []}
        titel={qrTermin ? `${qrTermin.titel || 'Ausfahrt'}${qrTermin.datum ? ` · ${String(qrTermin.datum).slice(0, 10).split('-').reverse().join('.')}` : ''}` : ''}
      />

      {/* U18-Begleitperson nach Anmeldung einer U18-Person */}
      {u18Offen && (
        <U18BegleitungModal
          typ="kalender"
          terminId={u18Offen.terminId}
          u18MitgliedId={u18Offen.mitgliedId}
          u18Name={u18Offen.name}
          onClose={() => setU18Offen(null)}
          onAngelegt={() => loadData()}
        />
      )}

    </div>
  );
}

function TerminKarte({ termin, anmeldung, teilnahme, onAnmelden, onEdit, onEditVeranstaltung, ausfahrtAnmeldung, ausfahrtAnmeldeCount, ausfahrtTransportSplit = null, isAusfahrtOpen, canUnregisterAusfahrt, onAusfahrtRegister, onAusfahrtUnregister, submittingAusfahrt, submittingKalender = false, angemeldetePersonen = [], anmeldeKurzInfo = [], myMitglied = null, onShowQR = null, hatQR = false, familieOptionen = [] }) {
  const farbeClass = TERMINART_FARBEN[termin.terminart] || TERMINART_FARBEN['Sonstiges'];
  const isAngemeldet = anmeldung?.status === 'Angemeldet';
  const istVonVeranstaltung = termin._quelle === 'veranstaltung';
  const istVonAusfahrt = termin._quelle === 'ausfahrt';
  const istTeilnahme = istVonVeranstaltung && teilnahme && !['Abgesagt', 'Abgemeldet'].includes(teilnahme.status);
  const [offen, setOffen] = useState(false);

  // Auswahl fuer die Schnellanmeldung: standardmaessig ich selbst, sofern noch nicht angemeldet.
  const [auswahl, setAuswahl] = useState([]);
  const initialisiertFuer = useRef(null);
  useEffect(() => {
    const key = termin._ausfahrt_id || termin.id;
    if (initialisiertFuer.current === key) return;
    initialisiertFuer.current = key;
    const ich = (familieOptionen || []).find(o => o.istIch && !o.bereitsAngemeldet);
    setAuswahl(ich ? [ich.id] : []);
  });

  const hatDetails = istVonVeranstaltung && (
    termin._busparkplatz_adresse || termin._busparkplatz_treffzeit ||
    termin._umzugsaufstellung_ort || termin._festakt_ort ||
    termin._veranstaltungsort_adresse || termin._einlass_zeit ||
    termin._dresscode || termin._hinweise
  );

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      {/* Kopf: Datum, Titel, Art und Uhrzeit bewusst gross — gut lesbar auch
          für aeltere Mitglieder (Vorgabe Vorstand 23.11.2026). */}
      <button
        onClick={() => setOffen(v => !v)}
        className="w-full flex items-center gap-3 p-3.5 text-left hover:bg-secondary/50 transition-colors"
      >
        <div className="w-14 h-14 rounded-lg bg-primary/10 flex flex-col items-center justify-center shrink-0">
          <span className="text-[11px] font-medium text-muted-foreground leading-none capitalize">
            {format(parseISO(termin.datum), 'EEE', { locale: de })}
          </span>
          <span className="text-xl font-bold text-primary leading-none mt-0.5">
            {format(parseISO(termin.datum), 'd')}
          </span>
          <span className="text-[10px] text-muted-foreground leading-none mt-0.5">
            {format(parseISO(termin.datum), 'MMM', { locale: de })}
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-foreground text-base leading-snug break-words">{termin.titel}</p>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1">
            <span className={`inline-flex items-center text-[11px] px-2 py-0.5 rounded-full border font-medium ${farbeClass}`}>
              {termin.terminart}
            </span>
            <span className="text-[13px] text-foreground/80 leading-snug">
              {format(parseISO(termin.datum), 'dd.MM.yyyy', { locale: de })}
              {(termin.startzeit || termin.endzeit) && (
                <> · {termin.startzeit
                  ? `${termin.startzeit}${termin.endzeit ? ` – ${termin.endzeit}` : ''} Uhr`
                  : `bis ${termin.endzeit} Uhr`}</>
              )}
            </span>
          </div>
          {/* Anmeldestatus direkt im zugeklappten Kopf: man sieht auf einen Blick,
              wo man (oder die Familie) angemeldet ist, ohne den Termin zu oeffnen. */}
          {(() => {
            const personen = anmeldeKurzInfo.length > 0 ? anmeldeKurzInfo
              : (isAngemeldet || istTeilnahme ? ['Du'] : []);
            if (personen.length > 0) {
              const nurIch = personen.length === 1 && personen[0] === 'Du';
              return (
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-green-400">
                  <span aria-hidden>✓</span>
                  {nurIch ? 'Angemeldet' : `Angemeldet: ${personen.join(', ')}`}
                </p>
              );
            }
            if (anmeldung?.status === 'Warteliste') {
              return <p className="mt-1.5 text-[12px] font-medium text-yellow-400">Warteliste</p>;
            }
            return null;
          })()}
        </div>
        <ChevronDown size={18} className={`shrink-0 text-muted-foreground transition-transform ${offen ? 'rotate-180' : ''}`} />
      </button>

      {/* Aufgeklappt: alle Details + Anmeldungen */}
      {offen && (
        <div className="px-4 pb-4 pt-3 border-t border-border space-y-3">
          <div className="flex flex-wrap gap-3 text-[13px] text-muted-foreground">
            {(termin.startzeit || termin.endzeit) && (
              <span className="flex items-center gap-1.5">
                <Clock size={13} />
                {termin.startzeit}{termin.endzeit ? ` – ${termin.endzeit}` : ''} Uhr
              </span>
            )}
            {termin.ort && (
              <span className="flex items-center gap-1.5">
                <MapPin size={13} /> {termin.ort}
              </span>
            )}
            {termin._bus && <span className="text-blue-400">🚌 Bus</span>}
          </div>

          {(anmeldung?.status === 'Warteliste' || isAngemeldet || istTeilnahme) && (
            <div className="flex flex-wrap gap-2">
              {anmeldung?.status === 'Warteliste' && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-muted-foreground">Warteliste</span>
              )}
              {(isAngemeldet || istTeilnahme) && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/20 text-green-400">✓ Angemeldet</span>
              )}
            </div>
          )}

          {angemeldetePersonen.length > 0 && (
            <p className="text-xs text-primary">Mit Anmeldung: {angemeldetePersonen.join(', ')}</p>
          )}

          {/* Training: Anwesenheit + Push-Abfrage für Verantwortliche */}
          {termin.terminart === 'Training' && (
            <TrainingAnwesenheit termin={termin} myMitglied={myMitglied} />
          )}
          {termin.beschreibung && (
            <p className="text-xs text-muted-foreground whitespace-pre-line">{termin.beschreibung}</p>
          )}

          {/* Veranstaltungs-Details */}
          {hatDetails && (
            <div className="space-y-2">
              {(termin._busparkplatz_treffzeit || termin._busparkplatz_adresse) && (
                <DetailBlock emoji="🅿️" title="Bus / Heimatpunkt">
                  {termin._busparkplatz_treffzeit && <p className="text-xs text-foreground">Abfahrt: {termin._busparkplatz_treffzeit} Uhr</p>}
                  {termin._busparkplatz_adresse && <p className="text-xs text-muted-foreground">{termin._busparkplatz_adresse}</p>}
                </DetailBlock>
              )}
              {(termin._umzugsaufstellung_ort || termin._umzugsaufstellung_zeit) && (
                <DetailBlock emoji="📋" title="Aufstellung">
                  {termin._umzugsaufstellung_zeit && <p className="text-xs text-foreground">{termin._umzugsaufstellung_zeit} Uhr</p>}
                  {termin._umzugsaufstellung_ort && <p className="text-xs text-muted-foreground">{termin._umzugsaufstellung_ort}</p>}
                </DetailBlock>
              )}
              {termin._festakt_ort && (
                <DetailBlock emoji="🎉" title="Festakt">
                  {termin._festakt_zeit && <p className="text-xs text-foreground">{termin._festakt_zeit} Uhr</p>}
                  <p className="text-xs text-muted-foreground">{termin._festakt_ort}</p>
                </DetailBlock>
              )}
              {termin._veranstaltungsort_adresse && (
                <DetailBlock emoji="📍" title="Veranstaltungsort">
                  <p className="text-xs text-muted-foreground">{termin._veranstaltungsort_adresse}</p>
                </DetailBlock>
              )}
              {(termin._einlass_zeit || termin._beginn_zeit) && (
                <DetailBlock emoji="🕐" title="Zeiten">
                  {termin._einlass_zeit && <p className="text-xs text-foreground">Einlass: {termin._einlass_zeit} Uhr</p>}
                  {termin._beginn_zeit && <p className="text-xs text-foreground">Beginn: {termin._beginn_zeit} Uhr</p>}
                </DetailBlock>
              )}
              {termin._dresscode && (
                <DetailBlock emoji="👗" title="Dresscode">
                  <p className="text-xs text-foreground">{termin._dresscode}</p>
                </DetailBlock>
              )}
              {termin._hinweise && (
                <DetailBlock emoji="📝" title="Hinweise">
                  <p className="text-xs text-muted-foreground whitespace-pre-line">{termin._hinweise}</p>
                </DetailBlock>
              )}
            </div>
          )}

          {/* Navigation + Bearbeiten */}
          {(istVonVeranstaltung || istVonAusfahrt || onEdit || onEditVeranstaltung) && (
            <div className="flex flex-wrap items-center gap-2">
              {istVonVeranstaltung && (
                <Link
                  to={`/veranstaltungen/${termin._veranstaltung_id}`}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors"
                >
                  Zur Veranstaltung →
                </Link>
              )}
              {istVonAusfahrt && (
                <Link
                  to={`/ausfahrten/${termin._ausfahrt_id}`}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors"
                >
                  Zur Ausfahrt →
                </Link>
              )}
              {onEditVeranstaltung && istVonVeranstaltung && ['Umzug', 'Abendveranstaltung'].includes(termin.terminart) && (
                <button
                  onClick={() => onEditVeranstaltung({ id: termin._veranstaltung_id, ...termin, typ: termin.terminart })}
                  className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                  title="Bearbeiten"
                >
                  <Edit size={13} />
                </button>
              )}
              {onEdit && !istVonVeranstaltung && !istVonAusfahrt && (
                <button onClick={onEdit} className="p-2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors" title="Bearbeiten">
                  <Edit size={13} />
                </button>
              )}
            </div>
          )}

          {/* Anmeldung: reiner Termin */}
          {termin.anmeldbar && !istVonVeranstaltung && !istVonAusfahrt && onAnmelden && (
            <button
              onClick={onAnmelden}
              disabled={submittingKalender || anmeldung?.status === 'Warteliste'}
              className={`w-full py-2.5 min-h-[44px] rounded-lg text-sm font-semibold transition-colors ${
                isAngemeldet
                  ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20'
                  : 'bg-primary text-white hover:bg-primary/90'
              }`}
            >
              {anmeldung?.status === 'Warteliste' ? 'Warteliste' : submittingKalender ? 'Bitte warten…' : isAngemeldet ? 'Absagen' : 'Anmelden'}
            </button>
          )}

          {/* Anmeldung: Veranstaltung */}
          {termin.anmeldbar && istVonVeranstaltung && (
            <Link
              to={`/veranstaltungen/${termin._veranstaltung_id}`}
              className="block w-full py-2.5 min-h-[44px] rounded-lg text-sm font-semibold text-center bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
            >
              Zur Anmeldung →
            </Link>
          )}

          {/* Ausfahrt: Anmeldestand + An-/Abmelden */}
          {istVonAusfahrt && (
            <div className="space-y-2">
              {(ausfahrtAnmeldeCount !== undefined || ausfahrtAnmeldung || (termin._bus && termin._startnummer)) && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {ausfahrtAnmeldeCount !== undefined && (
                    <span className="flex items-center gap-1">
                      {termin._bus ? <Bus size={11} /> : null}
                      {ausfahrtAnmeldeCount} angemeldet
                    </span>
                  )}
                  {ausfahrtTransportSplit && (ausfahrtTransportSplit.bus > 0 || ausfahrtTransportSplit.privat > 0) && (
                    <span className="text-[11px] text-muted-foreground">
                      · {ausfahrtTransportSplit.bus} Bus · {ausfahrtTransportSplit.privat} privat
                    </span>
                  )}
                  {termin._bus && termin._startnummer && (
                    <span>· Startnr. {termin._startnummer}</span>
                  )}
                  {termin._pendelbus && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold">
                      Pendelbus
                    </span>
                  )}
                  {ausfahrtAnmeldung && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-green-500/20 text-green-400">
                      ✓ {ausfahrtAnmeldung.status}
                    </span>
                  )}
                </div>
              )}
              {hatQR && onShowQR && (
                <button
                  onClick={onShowQR}
                  className="w-full py-2 min-h-[40px] rounded-lg text-xs font-semibold bg-secondary text-foreground border border-border hover:border-primary/60 transition-colors flex items-center justify-center gap-1.5"
                >
                  <QrCode size={13} /> QR-Codes der Familie
                </button>
              )}
              {onAusfahrtRegister && isAusfahrtOpen && familieOptionen.length > 1 && (
                <div className="rounded-lg border border-border bg-secondary/30 p-2.5">
                  <p className="text-[11px] font-semibold text-foreground mb-1">Wer fährt mit?</p>
                  <div className="space-y-0.5">
                    {familieOptionen.map(o => {
                      const gewaehlt = auswahl.includes(o.id);
                      return (
                        <label
                          key={o.id}
                          className={`flex items-center gap-2 min-h-[36px] px-1 rounded ${o.bereitsAngemeldet || o.ohneGeburtsdatum ? 'opacity-60' : 'cursor-pointer'}`}
                        >
                          <input
                            type="checkbox"
                            className="w-4 h-4 shrink-0"
                            style={{ accentColor: '#EA2525' }}
                            checked={o.bereitsAngemeldet || gewaehlt}
                            disabled={o.bereitsAngemeldet || o.ohneGeburtsdatum}
                            onChange={() => setAuswahl(prev => prev.includes(o.id) ? prev.filter(x => x !== o.id) : [...prev, o.id])}
                          />
                          <span className="text-xs text-foreground flex-1 min-w-0 truncate">
                            {o.name}{o.istIch ? ' (Ich)' : ''}
                          </span>
                          {o.ohneGeburtsdatum && (
                            <span className="text-[10px] text-destructive shrink-0">Geburtsdatum fehlt</span>
                          )}
                          {o.istU18 && !o.bereitsAngemeldet && (
                            <span className="text-[10px] text-muted-foreground shrink-0">Kind</span>
                          )}
                          {o.bereitsAngemeldet && (
                            <span className="text-[10px] text-green-400 shrink-0">angemeldet</span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              {onAusfahrtRegister && ausfahrtAnmeldung && isAusfahrtOpen && auswahl.length > 0 && (
                <button
                  onClick={() => onAusfahrtRegister(ausfahrtAnmeldung.transport || 'Bus', auswahl)}
                  disabled={submittingAusfahrt === termin._ausfahrt_id}
                  className="w-full py-2.5 min-h-[44px] rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary/90 transition-colors"
                >
                  {submittingAusfahrt === termin._ausfahrt_id ? '...' : `Auswahl anmelden (${auswahl.length})`}
                </button>
              )}
              {onAusfahrtRegister && !ausfahrtAnmeldung && (
                isAusfahrtOpen ? (
                  <div className="flex gap-2">
                    {termin._bus_benoetigt !== false && (
                    <button
                      onClick={() => onAusfahrtRegister('Bus', auswahl)}
                      disabled={submittingAusfahrt === termin._ausfahrt_id}
                      className="flex-1 py-2.5 min-h-[44px] rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
                    >
                      <Bus size={15} /> {submittingAusfahrt === termin._ausfahrt_id ? '...' : 'Mit Bus'}
                    </button>
                    )}
                    <button
                      onClick={() => onAusfahrtRegister('Privat', auswahl)}
                      disabled={submittingAusfahrt === termin._ausfahrt_id}
                      className="flex-1 py-2.5 min-h-[44px] rounded-lg text-sm font-semibold bg-secondary text-foreground border border-border hover:border-primary/60 transition-colors flex items-center justify-center gap-2"
                    >
                      <Car size={15} /> {submittingAusfahrt === termin._ausfahrt_id ? '...' : 'Privat'}
                    </button>
                  </div>
                ) : (
                  <button
                    disabled
                    className="w-full py-2.5 min-h-[44px] rounded-lg text-sm font-semibold bg-secondary text-muted-foreground border border-border cursor-not-allowed"
                  >
                    Anmeldung geschlossen
                  </button>
                )
              )}
              {onAusfahrtUnregister && ausfahrtAnmeldung && (
                <button
                  onClick={onAusfahrtUnregister}
                  disabled={!canUnregisterAusfahrt || submittingAusfahrt === termin._ausfahrt_id}
                  className={`w-full py-2.5 min-h-[44px] rounded-lg text-sm font-semibold border transition-colors ${
                    canUnregisterAusfahrt
                      ? 'border-red-500/40 text-red-400 hover:bg-red-500/10'
                      : 'border-border text-muted-foreground cursor-not-allowed'
                  }`}
                  title={!canUnregisterAusfahrt ? 'Abmeldung nur bis 3 Tage vor der Ausfahrt möglich' : ''}
                >
                  {submittingAusfahrt === termin._ausfahrt_id ? 'Abmeldung...' : 'Abmelden'}
                </button>
              )}
              <Link
                to={`/ausfahrten/${termin._ausfahrt_id}`}
                className="block text-xs text-muted-foreground hover:text-primary text-center"
              >
                Details ansehen →
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DetailBlock({ emoji, title, children }) {
  return (
    <div className="flex gap-2.5">
      <span className="text-sm shrink-0">{emoji}</span>
      <div>
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">{title}</p>
        {children}
      </div>
    </div>
  );
}