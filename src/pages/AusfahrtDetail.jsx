import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { meldeAnAusfahrtSicher } from '@/lib/ausfahrtAnmeldung';
import { istU18 } from '@/lib/u18Begleitung';
import { U18BegleitungKarte, U18BegleitungModal } from '@/components/veranstaltung/U18Begleitung';
import { useAuth } from '@/lib/AuthContext';
import { isAdmin, kannAusschussSehn, kannAusfahrtCheckin } from '@/lib/roles';
import { Bus, MapPin, Clock, Calendar, Users, ArrowLeft, UserPlus, CheckCircle2, Download, X, Pencil, Trash2, Ban, AlertTriangle, QrCode, ScanLine, Search, ChevronLeft, ChevronRight, ClipboardList, FileSignature } from 'lucide-react';
import { clearEntityCache } from '../lib/entityCache';
import AusfahrtEditModal from '@/components/ausfahrt/AusfahrtEditModal';
import { format, parseISO, differenceInDays } from 'date-fns';
import { de } from 'date-fns/locale';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmProvider';
import MobileSelect from '@/components/MobileSelect';

export default function AusfahrtDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [ausfahrt, setAusfahrt] = useState(null);
  const [u18Offen, setU18Offen] = useState(null); // { mitgliedId, name } wenn Begleitperson fehlt
  const [anmeldungen, setAnmeldungen] = useState([]);
  const [u18Eintraege, setU18Eintraege] = useState([]);
  const [mitglieder, setMitglieder] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sparten, setSparten] = useState([]);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [qrIndex, setQrIndex] = useState(0);
  const swipeStartX = useRef(null);

  // Reset der Karussell-Position beim Öffnen
  useEffect(() => { if (showQR) setQrIndex(0); }, [showQR]);
  const [showBusVwModal, setShowBusVwModal] = useState(false);
  const [selectedBusVw, setSelectedBusVw] = useState([]);
  const [busVwSearch, setBusVwSearch] = useState('');

  // Inline Fremdanmeldung form states
  const [showFremdForm, setShowFremdForm] = useState(false);
  const [verwandtschaften, setVerwandtschaften] = useState([]);
  const [ausgewaehlteFamilienmitglieder, setAusgewaehlteFamilienmitglieder] = useState([]);
  // Eigene Teilnahme ist in der Häkchenliste eine Zeile wie jede andere.
  const [ichMit, setIchMit] = useState(true);
  // Erziehungsauftrag: gewählte Begleitperson je Kind + Suchtexte + Kandidatenliste
  const [begleiterWahl, setBegleiterWahl] = useState({});
  const [begleiterSuche, setBegleiterSuche] = useState({});
  const [erwachsene, setErwachsene] = useState([]);
  const anzahlGewaehlt = (ichMit ? 1 : 0) + ausgewaehlteFamilienmitglieder.length;

  const [fremdName, setFremdName] = useState('');
  const [fremdTransport, setFremdTransport] = useState('Bus');
  // siehe busBenoetigt: bei Ausfahrten ohne Bus wird auf 'Privat' korrigiert
  const [fremdAnzahlBegleitpersonen, setFremdAnzahlBegleitpersonen] = useState(0);
  const [fremdBegleitpersonen, setFremdBegleitpersonen] = useState([]);
  const [kindAnmeldungen, setKindAnmeldungen] = useState({}); // { kindId: { transport, angemeldet } }
  const [checkinSuche, setCheckinSuche] = useState('');
  const [umzugAbschlussLaeuft, setUmzugAbschlussLaeuft] = useState(false);

  useEffect(() => {
    fetchData();
  }, [id]);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Load Ausfahrt, Anmeldungen, and Mitglieder in parallel
      const [ausfahrtRes, anmeldungenRes, spartenRes] = await Promise.all([
        base44.entities.Ausfahrt.get(id),
        base44.entities.AusfahrtAnmeldung.filter({ ausfahrt_id: id }),
        base44.entities.Haesgruppe.list('name', 200)
      ]);

      // Find current member first
      let currentMitgliedData = null;
      if (user?.id) {
        const mitgliedRes = await base44.entities.Mitglied.filter({ user_id: user.id });
        currentMitgliedData = mitgliedRes[0] || null;
      }

      // Verwandtschaft des aktuellen Mitglieds — BEIDE Richtungen
      // (Beziehung kann auch vom Kind aus als 'Elternteil' eingetragen sein)
      let verwandt = [];
      if (currentMitgliedData) {
        try {
          const [direkt, umgekehrt] = await Promise.all([
            base44.entities.Verwandtschaft.filter({ mitglied_id: currentMitgliedData.id }),
            base44.entities.Verwandtschaft.filter({ verwandter_id: currentMitgliedData.id }),
          ]);
          verwandt = [...(direkt || []), ...(umgekehrt || [])];
        } catch (e) {
          console.error('Verwandtschaft laden:', e);
        }
      }

      // Load all mitglieder for Ausschuss/Vorstand (needed for check-in, names, etc.)
      let mitgliederRes = [];
      if (kannAusschussSehn(user)) {
        mitgliederRes = await base44.entities.Mitglied.list('-nachname', 500);
      } else if (currentMitgliedData) {
        // For non-admins: load self + family member records.
        // Ohne das zeigte die 'Familienmitglieder'-Sektion für reguläre Nutzer
        // jeden Verwandten als 'Unbekannt' (Owner-Report: Holgers Kinder).
        mitgliederRes = [currentMitgliedData];
        const famIds = [...new Set(
          verwandt.map(v => v.mitglied_id === currentMitgliedData.id ? v.verwandter_id : v.mitglied_id).filter(Boolean)
        )];
        if (famIds.length > 0) {
          try {
            const famRes = await base44.entities.Mitglied.filter({ id: { $in: famIds } });
            mitgliederRes = [...mitgliederRes, ...(famRes || [])];
          } catch (e) {
            console.error('Familienmitglieder laden:', e);
          }
        }
      }

      if (!ausfahrtRes) {
        setError('Ausfahrt nicht gefunden.');
      } else {
        setAusfahrt(ausfahrtRes);
      }

      setAnmeldungen(anmeldungenRes || []);
      // Aufsicht je Kind (Erziehungsauftrag) für die Check-in-Liste
      if (ausfahrtRes) {
        base44.functions.invoke('getU18BegleitungenSicher', { termin_id: id })
          .then(res => setU18Eintraege(((res?.data?.eintraege) || []).filter(x => x.typ === 'ausfahrt')))
          .catch(() => setU18Eintraege([]));
      }

      setMitglieder(mitgliederRes || []);
      setSparten(spartenRes || []);
      setVerwandtschaften(verwandt || []);
    } catch (err) {
      console.error('Error fetching Ausfahrt detail data:', err);
      setError('Fehler beim Laden der Ausfahrtdetails.');
    } finally {
      setLoading(false);
    }
  };

  const handleFremdBegleitpersonenChange = (index, field, value) => {
    const updated = [...fremdBegleitpersonen];
    if (!updated[index]) updated[index] = { name: '', alter: '' };
    updated[index][field] = value;
    setFremdBegleitpersonen(updated);
  };

  const handleFremdAnzahlChange = (val) => {
    const num = Math.max(0, parseInt(val) || 0);
    setFremdAnzahlBegleitpersonen(num);
    setFremdBegleitpersonen(Array.from({ length: num }, (_, i) => fremdBegleitpersonen[i] || { name: '', alter: '' }));
  };

  // Find membership registration
  const currentMitglied = mitglieder.find(m => m.user_id === user?.id || m.email === user?.email);
  const myRegistration = currentMitglied 
    ? anmeldungen.find(a => a.mitglied_id === currentMitglied.id && a.status !== 'Abgemeldet')
    : null;

  // Bus nur anbieten, wenn für diese Ausfahrt überhaupt ein Bus fährt.
  // bus_benoetigt === false -> Mitglieder können sich nur als Privatfahrt anmelden.
  const busBenoetigt = ausfahrt?.bus_benoetigt !== false;

  // Ist aktueller User Busverantwortlicher?
  const isBusverantwortlicher = ausfahrt?.bus_verantwortliche?.includes(currentMitglied?.id);
  const kannScannen = kannAusfahrtCheckin(user) || isBusverantwortlicher;

  // Familienmitglieder des aktuellen Mitglieds: Ehepartner/in, Kinder UND Eltern
  // (Vorstand: auch Kinder über 18 dürfen ihre Eltern an- und abmelden)
  // Normalisiert auf die Sicht des Mitglieds: Beziehungen können in beide
  // Richtungen eingetragen sein (Kind→Elternteil gespiegelt), Dedupe pro Person.
  const familienmitglieder = currentMitglied
    ? verwandtschaften
        .map(v => {
          if (v.mitglied_id === currentMitglied.id) {
            return { andererId: v.verwandter_id, beziehung: v.beziehung };
          }
          const gespiegelt = { 'Kind': 'Elternteil', 'Elternteil': 'Kind' }[v.beziehung] || v.beziehung;
          return { andererId: v.mitglied_id, beziehung: gespiegelt };
        })
        .filter(b => b.andererId && ['Ehepartner/in', 'Kind', 'Elternteil'].includes(b.beziehung))
        .filter((b, i, arr) => arr.findIndex(x => x.andererId === b.andererId) === i)
        .map(b => {
          const verwandtesMitglied = mitglieder.find(m => m.id === b.andererId);
          return {
            id: b.andererId,
            name: verwandtesMitglied ? `${verwandtesMitglied.vorname || ''} ${verwandtesMitglied.nachname || ''}`.trim() : 'Unbekannt',
            beziehung: b.beziehung,
            alter: verwandtesMitglied?.geburtsdatum ? (() => {
              try {
                const bd = new Date(verwandtesMitglied.geburtsdatum);
                const diff = Date.now() - bd.getTime();
                return Math.floor(diff / (365.25 * 24 * 60 * 60 * 1000));
              } catch { return null; }
            })() : null
          };
        })
    : [];

  // Wer fährt mit? (für die Begleit-Logik)
  const u18Kinder = familienmitglieder.filter(fm => ausgewaehlteFamilienmitglieder.includes(fm.id) && fm.alter != null && fm.alter < 18);
  const erwachsenerDabei =
    (ichMit && currentMitglied && !istU18(currentMitglied.geburtsdatum, ausfahrt?.datum)) ||
    familienmitglieder.some(fm => ausgewaehlteFamilienmitglieder.includes(fm.id) && fm.alter != null && fm.alter >= 18);
  // Nur wenn ausschließlich Kinder mitfahren, braucht es den Erziehungsauftrag.
  const brauchtBegleiter = u18Kinder.length > 0 && !erwachsenerDabei;

  // Fährt ein Erwachsener aus der Familie mit, braucht es keinen Erziehungsauftrag.
  const erwachsenerAngemeldet = anmeldungen.some(a => {
    if (a.status === 'Abgemeldet' || !a.mitglied_id) return false;
    if (currentMitglied && a.mitglied_id === currentMitglied.id) {
      return !istU18(currentMitglied.geburtsdatum, ausfahrt?.datum);
    }
    const fm = familienmitglieder.find(x => x.id === a.mitglied_id);
    return !!fm && fm.alter != null && fm.alter >= 18;
  });

  // Kinder, die bereits angemeldet sind, aber noch keinen Auftrag haben.
  // Ohne diese Liste könnte man eine bestehende Anmeldung nie nachrüsten.
  const kinderOhneAuftrag = erwachsenerAngemeldet ? [] : familienmitglieder.filter(fm => {
    if (fm.alter == null || fm.alter >= 18) return false;
    const reg = anmeldungen.find(a => a.mitglied_id === fm.id && a.status !== 'Abgemeldet');
    if (!reg) return false;
    return !u18Eintraege.some(e => e.u18_mitglied_id === fm.id);
  });
  const nachruestenNoetig = kinderOhneAuftrag.length > 0;

  useEffect(() => {
    if (!(brauchtBegleiter || nachruestenNoetig) || erwachsene.length > 0) return;
    base44.entities.Mitglied.list('nachname', 1000)
      .then(m => setErwachsene((m || []).filter(x => !x.archiviert && !istU18(x.geburtsdatum, ausfahrt?.datum))))
      .catch(() => setErwachsene([]));
  }, [brauchtBegleiter, ausfahrt?.datum, erwachsene.length]);

  const toggleFamilienmitglied = (mitgliedId) => {
    setAusgewaehlteFamilienmitglieder(prev =>
      prev.includes(mitgliedId)
        ? prev.filter(id => id !== mitgliedId)
        : [...prev, mitgliedId]
    );
  };

  const handleRegister = async (transportTypeRaw) => {
    // Doppelschutz: ohne Bus gibt es keine Bus-Anmeldung, egal woher der Aufruf kommt.
    const transportType = busBenoetigt ? transportTypeRaw : 'Privat';
    if (!currentMitglied) {
      toast.error('Kein verknüpftes Mitgliedsprofil gefunden.');
      return;
    }

    try {
      const selectedFamily = familienmitglieder
        .filter(fm => ausgewaehlteFamilienmitglieder.includes(fm.id));

      if (!ichMit && selectedFamily.length === 0) {
        toast.error('Bitte mindestens eine Person anhaken.');
        return;
      }

      // 1. Eigene Anmeldung — nur wenn ich angehakt bin
      if (ichMit) {
        const eigen = await meldeAnAusfahrtSicher({
          ausfahrtId: id,
          mitgliedId: currentMitglied.id,
          transport: transportType,
        });
        if (eigen.bereitsAngemeldet) {
          toast.info('Du bist für diese Ausfahrt bereits angemeldet.');
        }
      }

      // 2. Für jede angehakte Person eine EIGENE Anmeldung erstellen

      for (const fm of selectedFamily) {
        await meldeAnAusfahrtSicher({
          ausfahrtId: id,
          mitgliedId: fm.id,
          transport: transportType,
          durchAdminName: `${currentMitglied.vorname || ''} ${currentMitglied.nachname || ''}`.trim(),
        });
      }

      setAusgewaehlteFamilienmitglieder([]);
      toast.success('Anmeldung erfolgreich');
      // U18-Begleitbestätigung: erste betroffene U18-Person nachtragen
      if (ausfahrt) {
        const u18s = [
          ...(ichMit && istU18(currentMitglied.geburtsdatum, ausfahrt.datum) ? [{ mitgliedId: currentMitglied.id, name: `${currentMitglied.vorname} ${currentMitglied.nachname}`.trim() }] : []),
          ...selectedFamily.filter(fm => fm.alter != null && fm.alter < 18).map(fm => ({ mitgliedId: fm.id, name: fm.name })),
        ];
        // Gewählte Begleitperson sofort als Erziehungsauftrag anlegen (Status Ausstehend),
        // damit niemand sie nachträglich suchen muss. Ohne Wahl: Modal als Rückfallebene.
        const ohneBegleiter = [];
        for (const u of u18s) {
          const gewaehlt = begleiterWahl[u.mitgliedId];
          if (!gewaehlt) { ohneBegleiter.push(u); continue; }
          try {
            await base44.functions.invoke('verwalteU18Begleitung', {
              aktion: 'anlegen',
              typ: 'ausfahrt',
              termin_id: id,
              u18_mitglied_id: u.mitgliedId,
              begleit_mitglied_id: gewaehlt.id,
            });
          } catch (e) {
            console.error('Erziehungsauftrag anlegen:', e);
            ohneBegleiter.push(u);
          }
        }
        setBegleiterWahl({});
        setBegleiterSuche({});
        if (ohneBegleiter.length > 0) setU18Offen(ohneBegleiter[0]);
      }
      fetchData();
    } catch (err) {
      console.error('Error during registration:', err);
      toast.error('Registrierung fehlgeschlagen.');
    }
  };

  const handleRegisterChild = async (kindId, transportType) => {
    try {
      const res = await meldeAnAusfahrtSicher({
        ausfahrtId: id,
        mitgliedId: kindId,
        transport: transportType,
        durchAdminName: `${currentMitglied?.vorname || ''} ${currentMitglied?.nachname || ''}`.trim() || 'Elternkonto',
      });
      if (res.bereitsAngemeldet) {
        toast.warning('Diese Person ist bereits angemeldet.');
        return;
      }
      toast.success(`${familienmitglieder.find(x => x.id === kindId)?.vorname || 'Familienmitglied'} angemeldet`);
      const kind = familienmitglieder.find(fm => fm.id === kindId);
      if (kind) {
        setU18Offen({ mitgliedId: kindId, name: kind.name });
      }
      fetchData();
    } catch (err) {
      console.error('Familien-Anmeldung fehlgeschlagen:', err);
      toast.error('Anmeldung für das Familienmitglied fehlgeschlagen.');
    }
  };

  /** Nachmelden aus der Familienliste, wenn man selbst schon angemeldet ist. */
  /** Auftrag für ein bereits angemeldetes Kind sofort anlegen (ohne erneute Anmeldung). */
  const auftragSofortAnlegen = async (kind, begleiter) => {
    try {
      const res = await base44.functions.invoke('verwalteU18Begleitung', {
        aktion: 'anlegen',
        typ: 'ausfahrt',
        termin_id: id,
        u18_mitglied_id: kind.id,
        begleit_mitglied_id: begleiter.id,
      });
      if (res?.data?.error) throw new Error(res.data.error);
      toast.success(`Aufsicht für ${kind.name} gespeichert.`);
      await fetchData();
    } catch (e) {
      console.error('Auftrag anlegen:', e);
      toast.error(e.message || 'Auftrag konnte nicht gespeichert werden.');
    }
  };

  const handleRegisterAuswahl = async (transportTypeRaw) => {
    const transportType = busBenoetigt ? transportTypeRaw : 'Privat';
    const gewaehlt = familienmitglieder.filter(fm => ausgewaehlteFamilienmitglieder.includes(fm.id));
    if (gewaehlt.length === 0) {
      toast.error('Bitte mindestens eine Person anhaken.');
      return;
    }
    try {
      for (const fm of gewaehlt) {
        await meldeAnAusfahrtSicher({
          ausfahrtId: id,
          mitgliedId: fm.id,
          transport: transportType,
          durchAdminName: `${currentMitglied?.vorname || ''} ${currentMitglied?.nachname || ''}`.trim() || 'Elternkonto',
        });
      }
      setAusgewaehlteFamilienmitglieder([]);
      toast.success(gewaehlt.length === 1 ? 'Person angemeldet' : `${gewaehlt.length} Personen angemeldet`);
      const erstesU18 = gewaehlt.find(fm => fm.alter != null && fm.alter < 18);
      if (erstesU18) {
        setU18Offen({ mitgliedId: erstesU18.id, name: erstesU18.name });
      }
      fetchData();
    } catch (err) {
      console.error('Nachmeldung fehlgeschlagen:', err);
      toast.error('Anmeldung fehlgeschlagen.');
    }
  };

  const handleDeregisterChild = async (kindId) => {
    const childReg = anmeldungen.find(a => a.mitglied_id === kindId && a.status !== 'Abgemeldet');
    if (!childReg) return;

    const ausfahrtDate = ausfahrt?.datum ? parseISO(ausfahrt.datum) : new Date();
    const diffDays = differenceInDays(ausfahrtDate, new Date());
    if (diffDays < 3) {
      toast.error('Abmeldung nur bis 3 Tage vor der Ausfahrt möglich.');
      return;
    }
    if (!(await confirmDialog('Dieses Familienmitglied wirklich von der Ausfahrt abmelden?'))) return;

    try {
      // Läuft über die gesicherte Function: erlaubt Kind↔Eltern-Abmeldungen
      // auch dann, wenn die Anmeldung von der anderen Person erstellt wurde.
      const res = await base44.functions.invoke('meldeAbAusfahrtSicher', {
        anmeldung_id: childReg.id,
      });
      if (res?.data?.erfolg === false) throw new Error(res.data.fehler || 'Abmeldung nicht möglich.');
      toast.success('Familienmitglied abgemeldet');
      fetchData();
    } catch (err) {
      console.error('Familien-Abmeldung fehlgeschlagen:', err);
      toast.error('Abmeldung fehlgeschlagen.');
    }
  };

  // Transport (Bus ↔ Privat) einer bereits angemeldeten Person umstellen.
  // Die Function prüft die Berechtigung serverseitig.
  const handleWechsleTransport = async (mitgliedId, transport) => {
    try {
      await base44.functions.invoke('wechsleTransportSicher', {
        ausfahrt_id: ausfahrt.id,
        mitglied_id: mitgliedId,
        transport,
      });
      toast.success(`Transport auf ${transport} geändert`);
      fetchData();
    } catch (err) {
      console.error('Transportwechsel fehlgeschlagen:', err);
      toast.error(err?.message || 'Transportwechsel fehlgeschlagen.');
    }
  };

  const handleDeregister = async () => {
    if (!myRegistration) return;

    const ausfahrtDate = ausfahrt?.datum ? parseISO(ausfahrt.datum) : new Date();
    const diffDays = differenceInDays(ausfahrtDate, new Date());

    if (diffDays < 3) {
      toast.error('Abmeldung nur bis 3 Tage vor der Ausfahrt möglich.');
      return;
    }

    if (!(await confirmDialog('Wirklich von dieser Ausfahrt abmelden?'))) {
      return;
    }

    try {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      await base44.entities.AusfahrtAnmeldung.update(myRegistration.id, {
          status: 'Abgemeldet',
          abgemeldet_am: todayStr
        });
      toast.success('Abmeldung erfolgreich');
      fetchData();
    } catch (err) {
      console.error('Error during deregistration:', err);
      toast.error('Abmeldung fehlgeschlagen.');
    }
  };

  const handleFremdanmeldung = async (e) => {
    e.preventDefault();
    if (!fremdName.trim()) {
      toast.error('Bitte geben Sie einen Namen ein.');
      return;
    }

    try {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const filteredFremdBegleitpersonen = fremdBegleitpersonen.slice(0, fremdAnzahlBegleitpersonen).map(bp => ({
        name: bp.name,
        alter: parseInt(bp.alter) || null
      }));

      await base44.entities.AusfahrtAnmeldung.create({
          ausfahrt_id: id,
          mitglied_id: null,
          transport: busBenoetigt ? fremdTransport : 'Privat',
          status: 'Angemeldet',
          angemeldet_am: todayStr,
          anzahl_begleitpersonen: fremdAnzahlBegleitpersonen,
          begleitpersonen: filteredFremdBegleitpersonen,
          is_fremdangemeldet: true,
          fremdname: fremdName,
          durch_admin_angemeldet: true,
          durch_admin_name: user?.full_name || user?.email || 'Admin'
        });

      // Reset form and refresh
      setFremdName('');
      setFremdTransport(ausfahrt?.bus_benoetigt === false ? 'Privat' : 'Bus');
      setFremdAnzahlBegleitpersonen(0);
      setFremdBegleitpersonen([]);
      setShowFremdForm(false);
      toast.success('Fremdanmeldung erfolgreich');
      fetchData();
    } catch (err) {
      console.error('Error during Fremdanmeldung:', err);
      toast.error('Fremdanmeldung fehlgeschlagen.');
    }
  };

  // Prüft das Check-in-Zeitfenster; gibt true/false und zeigt bei Missachtung einen Toast
  const pruefeCheckinFenster = () => {
    if (!kannEinchecken) {
      toast.error('Check-in nur für Vorstand, Admin und Busverantwortliche möglich.');
      return false;
    }
    if (istVorDemTag) {
      toast.error(`Check-in ist erst am ${(ausfahrt.datum || '').split('-').reverse().join('.')} möglich.`);
      return false;
    }
    if (!istAmAusfahrtstag && !hatKorrekturRecht) {
      toast.error('Nachträglicher Check-in nur für Vorstand und Admin möglich.');
      return false;
    }
    return true;
  };

  // Optimistisches Lokal-Update ohne fetchData: kein Ladebildschirm, kein Scroll-Sprung
  const applyAnmeldungPatch = (anmeldungId, patch) => {
    setAnmeldungen(prev => prev.map(a => (a.id === anmeldungId ? { ...a, ...patch } : a)));
  };

  const handleCheckIn = async (registration) => {
    if (!pruefeCheckinFenster()) return;
    const name = registration?.name || 'Person';
    const nowIso = new Date().toISOString();
    const vorher = anmeldungen.find(a => a.id === registration.id);
    const patch = {
      status: 'Eingecheckt',
      eingecheckt_am: nowIso,
      eingecheckt_von: user?.full_name || user?.email || 'Admin'
    };
    applyAnmeldungPatch(registration.id, patch);
    try {
      await base44.entities.AusfahrtAnmeldung.update(registration.id, patch);
      toast.success(`${name} eingecheckt`);
    } catch (err) {
      console.error('Error during check-in:', err);
      applyAnmeldungPatch(registration.id, vorher || {});
      toast.error('Check-in fehlgeschlagen.');
    }
  };

  // Check-in rückgängig machen (Korrektur) — am Tag für alle Berechtigten, danach nur Führung
  const handleCheckOut = async (registration) => {
    if (!kannEinchecken) {
      toast.error('Korrektur nur für Vorstand, Admin und Busverantwortliche möglich.');
      return;
    }
    if (!istAmAusfahrtstag && !hatKorrekturRecht) {
      toast.error('Nachträgliche Korrektur nur für Vorstand und Admin möglich.');
      return;
    }
    const name = registration?.name || 'Person';
    const vorher = anmeldungen.find(a => a.id === registration.id);
    const patch = { status: 'Angemeldet', eingecheckt_am: null, eingecheckt_von: null };
    applyAnmeldungPatch(registration.id, patch);
    try {
      await base44.entities.AusfahrtAnmeldung.update(registration.id, patch);
      toast.info(`${name} ausgecheckt`);
    } catch (err) {
      console.error('Error during check-out:', err);
      applyAnmeldungPatch(registration.id, vorher || {});
      toast.error('Auschecken fehlgeschlagen.');
    }
  };

  const handleBegleitpersonCheckIn = async (parentId, begleitIndex) => {
    const parent = anmeldungen.find(a => a.id === parentId);
    if (!parent || !parent.begleitpersonen) return;
    const bp = parent.begleitpersonen[begleitIndex];
    if (!bp) return;
    // Einschalten unterliegt dem Zeitfenster, Ausschalten (Korrektur) nicht
    if (!bp.eingecheckt && !pruefeCheckinFenster()) return;
    const updatedBp = [...parent.begleitpersonen];
    updatedBp[begleitIndex] = {
      ...updatedBp[begleitIndex],
      eingecheckt: !updatedBp[begleitIndex].eingecheckt,
      eingecheckt_am: updatedBp[begleitIndex].eingecheckt ? null : new Date().toISOString(),
      eingecheckt_von: updatedBp[begleitIndex].eingecheckt ? null : (user?.full_name || user?.email || 'Admin')
    };
    applyAnmeldungPatch(parentId, { begleitpersonen: updatedBp });
    try {
      await base44.entities.AusfahrtAnmeldung.update(parentId, { begleitpersonen: updatedBp });
      toast.success(`${updatedBp[begleitIndex].name || 'Begleitperson'} ${updatedBp[begleitIndex].eingecheckt ? 'eingecheckt' : 'ausgecheckt'}`);
    } catch (err) {
      console.error('Error during Begleitperson check-in:', err);
      applyAnmeldungPatch(parentId, { begleitpersonen: parent.begleitpersonen });
      toast.error('Check-in fehlgeschlagen.');
    }
  };

  // Bulk-Check-in: mehrere Personen (Haupt + Begleitpersonen) ohne Ladebildschirm einchecken
  const handleBulkCheckIn = async (entries) => {
    if (!entries.length) return;
    if (!pruefeCheckinFenster()) return;
    if (!(await confirmDialog(`${entries.length} Personen wirklich einchecken?`))) return;
    const nowIso = new Date().toISOString();
    const von = user?.full_name || user?.email || 'Admin';
    // Gruppieren: pro Anmelde-Datensatz (Hauptperson + deren Begleitpersonen)
    const byParent = {};
    entries.forEach(e => {
      if (!byParent[e.parentId]) byParent[e.parentId] = { main: false, bps: [] };
      if (e.isBegleitperson) byParent[e.parentId].bps.push(e.begleitIndex);
      else byParent[e.parentId].main = true;
    });
    const parentIds = Object.keys(byParent);
    const alteAnmeldungen = [...anmeldungen];
    // Optimistisch lokal
    setAnmeldungen(prev => prev.map(a => {
      const grp = byParent[a.id];
      if (!grp) return a;
      return {
        ...a,
        status: grp.main ? 'Eingecheckt' : a.status,
        eingecheckt_am: grp.main ? nowIso : a.eingecheckt_am,
        eingecheckt_von: grp.main ? von : a.eingecheckt_von,
        begleitpersonen: (a.begleitpersonen || []).map((bp, i) =>
          grp.bps.includes(i) ? { ...bp, eingecheckt: true, eingecheckt_am: nowIso, eingecheckt_von: von } : bp
        ),
      };
    }));
    toast.success(`${entries.length} Personen eingecheckt`);
    // Hintergrund-Sync in Chunks ohne Spinner; Fehler zählen
    let fehler = 0;
    const chunkGroesse = 8;
    for (let i = 0; i < parentIds.length; i += chunkGroesse) {
      const results = await Promise.allSettled(parentIds.slice(i, i + chunkGroesse).map(async pid => {
        const grp = byParent[pid];
        const original = alteAnmeldungen.find(a => a.id === pid);
        if (!original) return;
        const patch = {};
        if (grp.main) Object.assign(patch, { status: 'Eingecheckt', eingecheckt_am: nowIso, eingecheckt_von: von });
        if (grp.bps.length > 0 && Array.isArray(original.begleitpersonen)) {
          patch.begleitpersonen = original.begleitpersonen.map((bp, idx) =>
            grp.bps.includes(idx) ? { ...bp, eingecheckt: true, eingecheckt_am: nowIso, eingecheckt_von: von } : bp
          );
        }
        await base44.entities.AusfahrtAnmeldung.update(pid, patch);
      }));
      fehler += results.filter(r => r.status === 'rejected').length;
    }
    if (fehler > 0) toast.error(`${fehler} Check-ins fehlgeschlagen — bitte Liste prüfen.`);
  };

  // Person jederzeit aus der Liste entfernen (z. B. bei anderweitiger Abmeldung)
  // Nur für Vorstand/Ausschuss – bewusst OHNE die 3-Tage-Frist.
  const handleRemoveRegistration = async (entry) => {
    const name = entry.name || 'Diese Person';
    if (!(await confirmDialog(`${name} wirklich von dieser Ausfahrt entfernen?\n\nDie Abmeldung wird dokumentiert.`))) return;
    try {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      if (entry.isBegleitperson) {
        // Einzelne Begleitperson aus dem Eltern-Datensatz entfernen
        const parent = anmeldungen.find(a => a.id === entry.parentId);
        if (!parent || !Array.isArray(parent.begleitpersonen)) return;
        const updatedBp = parent.begleitpersonen.filter((_, i) => i !== entry.begleitIndex);
        setAnmeldungen(prev => prev.map(a => a.id === entry.parentId
          ? { ...a, begleitpersonen: updatedBp, anzahl_begleitpersonen: updatedBp.length }
          : a));
        await base44.entities.AusfahrtAnmeldung.update(parent.id, {
          begleitpersonen: updatedBp,
          anzahl_begleitpersonen: updatedBp.length,
        });
      } else {
        // Gesamte Anmeldung (Mitglied/Extern inkl. Begleitungen) auf 'Abgemeldet' setzen
        setAnmeldungen(prev => prev.map(a => a.id === entry.parentId
          ? { ...a, status: 'Abgemeldet', abgemeldet_am: todayStr }
          : a));
        await base44.entities.AusfahrtAnmeldung.update(entry.parentId, {
          status: 'Abgemeldet',
          abgemeldet_am: todayStr,
        });
        // Erziehungsauftrag zu genau dieser Ausfahrt und diesem Kind erlischt mit
        // der Abmeldung — sonst bliebe die Aufsicht als offener Auftrag stehen.
        if (entry.mitgliedId) {
          try {
            await base44.entities.U18Begleitung.deleteMany({
              typ: 'ausfahrt',
              termin_id: id,
              u18_mitglied_id: entry.mitgliedId,
            });
          } catch (e) {
            console.error('Erziehungsauftrag löschen:', e);
          }
        }
      }
      toast.success(`${name} entfernt`);
    } catch (err) {
      console.error('Error removing registration:', err);
      toast.error('Entfernen fehlgeschlagen.');
    }
  };

  // Umzug abschließen & Umzugsteilnahmen für die Ehrungs-Zählung erfassen
  const handleUmzugAbschliessen = async () => {
    if (!(await confirmDialog(
      `Umzug "${ausfahrt.titel}" abschließen und Umzugsteilnahmen zählen?\n\nAlle Eingecheckten werden für die Ehrungs-Zählung (3 Jugend-Umzüge / 5 / 10 / 25 Umzüge) berücksichtigt.`
    ))) return;
    setUmzugAbschlussLaeuft(true);
    try {
      const res = await base44.functions.invoke('umzugAbschliessen', { ausfahrt_id: ausfahrt.id });
      const d = res?.data || res;
      if (d?.erfolg) {
        setAusfahrt(prev => ({ ...prev, status: 'Abgeschlossen' }));
        toast.success(
          `Umzug abgeschlossen — ${d.statistik.anwesendBestaetigt} Teilnahme(n) gezählt` +
          (d.neueFaelligeEhrungen > 0 ? `, ${d.neueFaelligeEhrungen} neue Ehrung(en) fällig` : '')
        );
      } else {
        toast.error(d?.error || 'Abschließen fehlgeschlagen.');
      }
    } catch (err) {
      console.error('UmzugAbschliessen:', err);
      toast.error('Abschließen fehlgeschlagen.');
    }
    setUmzugAbschlussLaeuft(false);
  };

  const handleExportCSV = () => {
    let csvContent = 'data:text/csv;charset=utf-8,';
    csvContent += 'Name,Typ,Transport,Status,Angemeldet Am\n';

    sortedRegistrations.forEach(entry => {
      const typeLabel = entry.isFremd ? 'Extern' : entry.isBegleitperson ? 'Begleitung' : 'Mitglied';
      const transport = entry.transport || 'Bus';
      const status = entry.status || 'Angemeldet';
      const parent = anmeldungen.find(a => a.id === entry.parentId);
      const angemeldetAm = parent?.angemeldet_am || '';
      const line = `"${entry.name.replace(/"/g, '""')}","${typeLabel}","${transport}","${status}","${angemeldetAm}"`;
      csvContent += line + '\n';
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Anmeldungen_Ausfahrt_${id}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleAbsagen = async () => {
    if (!(await confirmDialog('Soll diese Ausfahrt wirklich abgesagt werden? Alle Anmeldungen bleiben erhalten, aber die Ausfahrt wird als abgesagt markiert.'))) return;
    try {
      await base44.entities.Ausfahrt.update(id, { status: 'Abgesagt' });
      clearEntityCache('Ausfahrt');
      fetchData();
    } catch (err) {
      toast.error('Absagen fehlgeschlagen: ' + (err?.message || 'Unbekannt'));
    }
  };

  const saveBusVerantwortliche = async () => {
    try {
      await base44.entities.Ausfahrt.update(id, { bus_verantwortliche: selectedBusVw });
      clearEntityCache('Ausfahrt');
      setShowBusVwModal(false);
      fetchData();
    } catch (err) {
      toast.error('Speichern fehlgeschlagen: ' + (err?.message || 'Unbekannt'));
    }
  };

  const handleDelete = async () => {
    try {
      // Zuerst alle verknüpften Anmeldungen löschen
      const relatedAnmeldungen = await base44.entities.AusfahrtAnmeldung.filter({ ausfahrt_id: id });
      if (relatedAnmeldungen && relatedAnmeldungen.length > 0) {
        await base44.entities.AusfahrtAnmeldung.deleteMany({ ausfahrt_id: id });
      }
      await base44.entities.Ausfahrt.delete(id);
      clearEntityCache('Ausfahrt');
      navigate('/ausfahrten');
    } catch (err) {
      toast.error('Löschen fehlgeschlagen: ' + (err?.message || 'Unbekannt'));
      setShowDeleteConfirm(false);
    }
  };

  // Compute effective status — auto-transition if dates warrant it
  const computeEffectiveStatus = (a) => {
    if (!a) return 'Geplant';
    if (a.status === 'Abgesagt' || a.status === 'Abgeschlossen') return a.status;
    if (a.anmeldung_start && a.anmeldung_ende) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const start = new Date(a.anmeldung_start); start.setHours(0, 0, 0, 0);
      const end = new Date(a.anmeldung_ende); end.setHours(0, 0, 0, 0);
      if (today >= start && today <= end) return 'Anmeldung offen';
      if (today > end) return 'Anmeldung geschlossen';
    }
    return a.status || 'Geplant';
  };

  const effectiveStatus = computeEffectiveStatus(ausfahrt);

  // Auto-update status in backend if it changed
  React.useEffect(() => {
    if (ausfahrt && effectiveStatus !== ausfahrt.status && (ausfahrt.status === 'Geplant' || effectiveStatus === 'Anmeldung offen' || ausfahrt.status === 'Anmeldung geschlossen')) {
      base44.entities.Ausfahrt.update(ausfahrt.id, { status: effectiveStatus }).catch((e) => { console.error('Update:', e); });
    }
  }, [ausfahrt, effectiveStatus]);

  // Aufsicht für bereits angemeldete Kinder ohne Auftrag nachtragen.
  // Wird in beiden Anmeldezustaenden angezeigt (angemeldet / nicht angemeldet).
  const renderNachruesten = () => {
    if (!nachruestenNoetig) return null;
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
          Erziehungsauftrag fehlt
        </p>
        <p className="text-[11px] text-muted-foreground -mt-1">
          Diese Kinder sind angemeldet, aber ohne Aufsichtsperson. Bitte eintragen.
        </p>
        {kinderOhneAuftrag.map(kind => {
          const gewaehlt = begleiterWahl[kind.id];
          const text = begleiterSuche[kind.id] || '';
          const treffer = text.trim().length >= 2
            ? erwachsene.filter(m => `${m.vorname || ''} ${m.nachname || ''}`.toLowerCase().includes(text.trim().toLowerCase())).slice(0, 5)
            : [];
          return (
            <div key={kind.id} className="rounded-lg border border-border bg-background p-2.5">
              <p className="text-xs font-semibold text-foreground mb-1.5">Aufsicht für {kind.name}</p>
              {gewaehlt ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-foreground flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-green-500" /> {gewaehlt.name}
                  </span>
                  <button type="button"
                    onClick={() => setBegleiterWahl(p => { const n = { ...p }; delete n[kind.id]; return n; })}
                    className="text-[11px] text-muted-foreground hover:text-foreground underline">
                    ändern
                  </button>
                </div>
              ) : (
                <>
                  <input
                    value={text}
                    onChange={e => setBegleiterSuche(p => ({ ...p, [kind.id]: e.target.value }))}
                    placeholder="Aufsichtsperson suchen…"
                    className="w-full px-2.5 py-2 rounded-md bg-secondary border border-border text-xs text-foreground focus:outline-none focus:border-primary"
                  />
                  {treffer.length > 0 && (
                    <div className="mt-1 space-y-1">
                      {treffer.map(m => (
                        <button key={m.id} type="button"
                          onClick={() => {
                            const wahl = { id: m.id, name: `${m.vorname} ${m.nachname}`.trim() };
                            setBegleiterWahl(p => ({ ...p, [kind.id]: wahl }));
                            setBegleiterSuche(p => ({ ...p, [kind.id]: '' }));
                            auftragSofortAnlegen(kind, wahl);
                          }}
                          className="w-full text-left px-2 py-1.5 rounded-md bg-secondary hover:bg-border text-xs text-foreground">
                          {m.vorname} {m.nachname}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col justify-center items-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mb-4"></div>
        <p className="text-muted-foreground font-medium">Ausfahrt wird geladen…</p>
      </div>
    );
  }

  if (error || !ausfahrt) {
    return (
      <div className="min-h-[60vh] p-6">
        <div className="max-w-4xl mx-auto">
          <Link to="/ausfahrten" className="inline-flex items-center text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft className="w-4 h-4 mr-2" /> Zurück zur Übersicht
          </Link>
          <div className="bg-card border border-border rounded-xl p-8 text-center">
            <p className="text-red-500 font-medium mb-4">{error || 'Ausfahrt nicht gefunden.'}</p>
            <Link to="/ausfahrten" className="bg-primary hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg transition-colors">
              Zurück zu den Ausfahrten
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Active registrations calculations
  const activeRegistrations = anmeldungen.filter(a => a.status !== 'Abgemeldet');
  const busPassengersCount = activeRegistrations
    .filter(a => a.transport === 'Bus')
    .reduce((sum, current) => sum + 1 + (current.anzahl_begleitpersonen || 0), 0);

  // Keine feste Kapazitätsgrenze mehr - reine Teilnehmerzahl.

  const formatDisplayDate = (dateStr) => {
    if (!dateStr) return '';
    try {
      return format(parseISO(dateStr), 'EEEE, d. MMMM yyyy', { locale: de });
    } catch {
      return dateStr;
    }
  };

  const getMitgliedName = (mitgliedId) => {
    const mitglied = mitglieder.find(m => m.id === mitgliedId);
    return mitglied ? `${mitglied.vorname || ''} ${mitglied.nachname || ''}`.trim() : 'Unbekanntes Mitglied';
  };

  // Flatten registrations: Hauptmitglied + jede Begleitperson als eigener Eintrag
  const flatRegistrations = [];
  activeRegistrations.forEach(reg => {
    const mainName = reg.is_fremdangemeldet
      ? (reg.fremdname || 'Fremder Name')
      : getMitgliedName(reg.mitglied_id);
    // Hauptperson
    flatRegistrations.push({
      id: reg.id,
      parentId: reg.id,
      name: mainName,
      isFremd: reg.is_fremdangemeldet,
      isBegleitperson: false,
      begleitIndex: -1,
      transport: reg.transport,
      status: reg.status,
      durchAdmin: reg.durch_admin_angemeldet,
      durchAdminName: reg.durch_admin_name,
      beziehung: null,
      mitgliedId: reg.mitglied_id || null
    });
    // Begleitpersonen als eigene Einträge
    if (reg.begleitpersonen && Array.isArray(reg.begleitpersonen)) {
      reg.begleitpersonen.forEach((bp, idx) => {
        flatRegistrations.push({
          id: `${reg.id}_bp_${idx}`,
          parentId: reg.id,
          name: bp.name || 'Unbekannt',
          isFremd: reg.is_fremdangemeldet,
          isBegleitperson: true,
          begleitIndex: idx,
          transport: reg.transport,
          status: bp.eingecheckt ? 'Eingecheckt' : reg.status,
          durchAdmin: reg.durch_admin_angemeldet,
          durchAdminName: reg.durch_admin_name,
          beziehung: bp.beziehung || null,
          alter: bp.alter || null
        });
      });
    }
  });

  // Sort by name
  const sortedRegistrations = flatRegistrations.sort((a, b) =>
    a.name.localeCompare(b.name, 'de')
  );

  // Suchfilter für die Check-in-Liste (bei vielen Teilnehmern)
  const angezeigteRegistrations = (() => {
    const q = checkinSuche.trim().toLowerCase();
    if (!q) return sortedRegistrations;
    return sortedRegistrations.filter(e => e.name.toLowerCase().includes(q));
  })();

  // Bulk-Zähler (ungefiltert, über alle aktiven Anmeldungen)
  // Aufsicht zu einer Person: Name + Status des Erziehungsauftrags
  const aufsichtZeile = (mitgliedId) => {
    const e = u18Eintraege.find(x => x.u18_mitglied_id === mitgliedId);
    if (!e) return null;
    const status = e.status === 'Bestätigt' ? 'bestätigt'
      : e.status === 'Abgelehnt' ? 'ABGELEHNT'
      : 'noch nicht bestätigt';
    return { name: e.begleit_name || '–', status, bestaetigt: e.status === 'Bestätigt', abgelehnt: e.status === 'Abgelehnt' };
  };

  const offeneZumEinchecken = sortedRegistrations.filter(e => e.status !== 'Eingecheckt');
  const offeneBus = offeneZumEinchecken.filter(e => e.transport === 'Bus');
  const offenePrivat = offeneZumEinchecken.filter(e => e.transport === 'Privat');

  const isDeregisterAvailable = myRegistration && (
    ausfahrt.datum ? differenceInDays(parseISO(ausfahrt.datum), new Date()) >= 3 : false
  );

  // ── Check-in-Zeitfenster ──
  const heuteStr = new Date().toISOString().split('T')[0];
  const istAmAusfahrtstag = ausfahrt?.datum === heuteStr;
  const istVorDemTag = ausfahrt?.datum && ausfahrt.datum > heuteStr;
  // Check-in bei Ausfahrten: nur Vorstand, Stellv. Vorstand, Admin und die
  // Busverantwortlichen dieser Ausfahrt (Spartenleiter bewusst NICHT mehr).
  const hatKorrekturRecht = kannAusfahrtCheckin(user);
  const kannEinchecken = hatKorrekturRecht || isBusverantwortlicher;
  // Am Tag selbst: Vorstand/Admin/Busverantwortliche. Danach: nur Vorstand/Stellv./Admin (Korrektur).
  const darfJetztChecken = !istVorDemTag && kannEinchecken && (istAmAusfahrtstag || hatKorrekturRecht);

  // Eigene Familien-Anmeldungen (für QR-Anzeige)
  const meineFamilienAnmeldungen = familienmitglieder
    .map(fm => anmeldungen.find(a => a.mitglied_id === fm.id && a.status !== 'Abgemeldet'))
    .filter(Boolean);

  return (
    <div className="min-h-[60vh] pb-12">
      {u18Offen && (
        <U18BegleitungModal
          typ="ausfahrt"
          terminId={id}
          u18MitgliedId={u18Offen.mitgliedId}
          u18Name={u18Offen.name}
          onClose={() => setU18Offen(null)}
          onAngelegt={fetchData}
        />
      )}
      <div className="max-w-5xl mx-auto px-4 pt-8">
        {/* Back Link */}
        <Link to="/ausfahrten" className="inline-flex items-center text-muted-foreground hover:text-foreground mb-6 transition-colors">
          <ArrowLeft className="w-4 h-4 mr-2" /> Zurück zu allen Ausfahrten
        </Link>

        {/* Hero Card */}
        <div className="bg-card border border-border rounded-xl p-6 md:p-8 mb-8 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-2 h-full bg-primary" />
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="inline-block bg-primary/20 text-primary border border-primary/30 text-xs font-semibold px-2.5 py-1 rounded-full mb-3 uppercase tracking-wider">
                {ausfahrt.typ || 'Ausfahrt'}
              </span>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold font-oswald tracking-wide uppercase text-foreground mb-2 break-words">
                {ausfahrt.titel}
              </h1>
              <p className="text-muted-foreground flex items-center text-sm md:text-base">
                <Calendar className="w-4 h-4 mr-2 text-primary" />
                {formatDisplayDate(ausfahrt.datum)}
              </p>
              {ausfahrt.ort && (
                <p className="text-muted-foreground flex items-center text-sm md:text-base mt-1">
                  <MapPin className="w-4 h-4 mr-2 text-primary" />
                  {ausfahrt.ort}
                </p>
              )}
            </div>
            
            {/* Bus-Teilnehmerzahl — only when bus is needed */}
            {ausfahrt.bus_benoetigt !== false && (
            <div className="bg-card border border-border p-3 sm:p-4 rounded-xl w-full sm:w-auto sm:min-w-[200px] flex items-center justify-between gap-3">
              <span className="text-muted-foreground text-sm font-medium">Bus-Teilnehmer:</span>
              <span className="text-foreground text-xl font-bold font-oswald">{busPassengersCount}</span>
            </div>
            )}
          </div>

          {/* Admin Action Buttons */}
          {isAdmin(user) && (
            <div className="flex flex-wrap items-center gap-2 mt-6 pt-6 border-t border-border">
              <button
                onClick={() => setShowEditModal(true)}
                className="inline-flex items-center gap-2 bg-secondary hover:bg-border text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
              >
                <Pencil size={14} /> Bearbeiten
              </button>
              {effectiveStatus !== 'Abgesagt' && (
                <button
                  onClick={handleAbsagen}
                  className="inline-flex items-center gap-2 bg-yellow-900/30 hover:bg-yellow-900/50 text-yellow-400 border border-yellow-700/40 font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
                >
                  <Ban size={14} /> Absagen
                </button>
              )}
              <button
                onClick={() => {
                  setSelectedBusVw(ausfahrt.bus_verantwortliche || []);
                  setShowBusVwModal(true);
                }}
                className="inline-flex items-center gap-2 bg-secondary hover:bg-border text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
              >
                <Users size={14} /> Busverantwortliche
              </button>
              {kannScannen && (
                <a
                  href={`/ausfahrten/${id}/scanner`}
                  className="inline-flex items-center gap-2 bg-primary hover:bg-red-700 text-white font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
                >
                  <ScanLine size={14} /> QR-Scanner
                </a>
              )}
              <Link
                to={`/ausfahrten/${id}/aufsicht`}
                className="inline-flex items-center gap-2 bg-secondary hover:bg-border text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
              >
                <ClipboardList size={14} /> Aufsichtsliste
              </Link>
              <Link
                to={`/ausfahrten/${id}/unterschriften`}
                className="inline-flex items-center gap-2 bg-secondary hover:bg-border text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
              >
                <FileSignature size={14} /> Unterschriftenliste
              </Link>
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex items-center gap-2 bg-red-900/20 hover:bg-red-900/40 text-red-400 border border-red-700/40 font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
              >
                <Trash2 size={14} /> Löschen
              </button>
            </div>
          )}

          {/* Busverantwortliche ohne Verwaltungsrolle: Zugriff auf die Aufsichtsliste */}
          {!isAdmin(user) && isBusverantwortlicher && (
            <div className="flex flex-wrap items-center gap-2 mt-6 pt-6 border-t border-border">
              <Link
                to={`/ausfahrten/${id}/aufsicht`}
                className="inline-flex items-center gap-2 bg-secondary hover:bg-border text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
              >
                <ClipboardList size={14} /> Aufsichtsliste
              </Link>
              <Link
                to={`/ausfahrten/${id}/unterschriften`}
                className="inline-flex items-center gap-2 bg-secondary hover:bg-border text-foreground border border-border font-semibold px-4 py-2 rounded-lg text-sm transition-colors"
              >
                <FileSignature size={14} /> Unterschriftenliste
              </Link>
            </div>
          )}
        </div>

        {/* Abgesagt Banner */}
        {ausfahrt.status === 'Abgesagt' && (
          <div className="bg-red-900/20 border border-red-700/40 rounded-xl p-4 mb-6 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <div>
              <p className="text-red-400 font-semibold text-sm">Diese Ausfahrt wurde abgesagt.</p>
              <p className="text-red-300/60 text-xs mt-0.5">Alle Anmeldungen bleiben bestehen, aber die Ausfahrt findet nicht statt.</p>
            </div>
          </div>
        )}

        {/* Info Grid & Registration Column */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 lg:gap-8 mb-8">
          {/* Main Info Box */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-card border border-border rounded-xl p-6">
              <h2 className="text-xl font-bold font-oswald uppercase tracking-wider border-b border-border pb-3 mb-4">
                Ablauf & Details
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {ausfahrt.bus_benoetigt !== false && (
                <div>
                  <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Abfahrt</h3>
                  <p className="text-foreground font-medium flex items-center">
                    <Clock className="w-4 h-4 mr-2 text-primary shrink-0" />
                    {ausfahrt.abfahrt_zeit || '--- Uhr'}
                  </p>
                  <p className="text-muted-foreground text-sm ml-6 mt-0.5">
                    {ausfahrt.abfahrt_ort || '---'}
                  </p>
                </div>
                )}

                <div>
                  <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Veranstaltungsbeginn</h3>
                  <p className="text-foreground font-medium flex items-center">
                    <Clock className="w-4 h-4 mr-2 text-primary shrink-0" />
                    {ausfahrt.veranstaltungsbeginn || '--- Uhr'}
                  </p>
                </div>

                {ausfahrt.bus_benoetigt !== false && (
                <div>
                  <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Rückfahrt</h3>
                  <p className="text-foreground font-medium flex items-center">
                    <Clock className="w-4 h-4 mr-2 text-primary shrink-0" />
                    {ausfahrt.rueckfahrt_zeit || '--- Uhr'}
                  </p>
                </div>
                )}

                {ausfahrt.aufstellung && (
                  <div>
                    <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Aufstellung</h3>
                    <p className="text-foreground font-medium">
                      {ausfahrt.aufstellung}
                    </p>
                  </div>
                )}

                {ausfahrt.startnummer && (
                  <div>
                    <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Startnummer</h3>
                    <p className="text-foreground font-medium bg-secondary/50 inline-block px-3 py-1 rounded border border-border text-sm">
                      #{ausfahrt.startnummer}
                    </p>
                  </div>
                )}

                {ausfahrt.busparkplatz && ausfahrt.bus_benoetigt !== false && (
                  <div>
                    <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Busparkplatz</h3>
                    <p className="text-foreground font-medium flex items-center">
                      <MapPin className="w-4 h-4 mr-2 text-primary shrink-0" />
                      {ausfahrt.busparkplatz}
                    </p>
                  </div>
                )}
              </div>

              {(ausfahrt.sparte_auftritt || ausfahrt.pendelbus === true) && (
                <div className="mt-6 pt-6 border-t border-border">
                  {ausfahrt.sparte_auftritt && (
                    <>
                      <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block mb-2">Sparte mit Auftritt</span>
                      <div className="flex flex-wrap gap-2">
                        {(() => {
                          const ids = (ausfahrt.sparte_ids?.length ? ausfahrt.sparte_ids : [ausfahrt.sparte_id]).filter(Boolean);
                          return (ids.length ? ids : [null]).map(sid => (
                            <span key={sid || 'auftritt'} className="inline-block bg-primary/10 border border-primary/20 text-primary px-3 py-1.5 rounded-lg text-sm font-semibold">
                              🎭 {sparten.find(s => s.id === sid)?.name || 'Auftritt'}
                            </span>
                          ));
                        })()}
                      </div>
                    </>
                  )}
                  {ausfahrt.pendelbus === true && (
                    <div className="mt-2">
                      <span className="inline-block bg-secondary border border-border text-foreground px-3 py-1.5 rounded-lg text-sm font-semibold">
                        🚌 Pendelbus
                      </span>
                    </div>
                  )}
                </div>
              )}

              {ausfahrt.notizen && (
                <div className="mt-6 pt-6 border-t border-border">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block mb-2">Zusatzinformationen</span>
                  <p className="text-muted-foreground leading-relaxed text-sm whitespace-pre-wrap">
                    {ausfahrt.notizen}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Registration Section */}
          <div className="space-y-6 order-first lg:order-none">
            <div className="bg-card border border-border rounded-xl p-6">
              <h2 className="text-xl font-bold font-oswald uppercase tracking-wider border-b border-border pb-3 mb-4">
                Anmeldung
              </h2>

              {/* U18-Begleitbestätigungen — die Karte zeigt sich selbst nur bei vorhandenen Einträgen */}
              <U18BegleitungKarte typ="ausfahrt" terminId={id} myMitglied={currentMitglied} />

              {myRegistration ? (
                // Already registered
                <div className="space-y-4">
                  <div className="bg-green-950/20 border border-green-800/40 p-4 rounded-xl">
                    <p className="text-sm text-green-400 font-semibold mb-1 flex items-center">
                      <CheckCircle2 className="w-4 h-4 mr-1.5" /> Du bist angemeldet!
                    </p>
                    <p className="text-xs text-muted-foreground mt-2">
                      <span className="font-medium text-muted-foreground">Transport:</span> {myRegistration.transport === 'Bus' ? '🚌 Mit dem Bus' : '🚗 Privat'}
                    </p>
                  </div>

                  {/* Familienmitglieder-Anmeldungen anzeigen */}
                  {familienmitglieder.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Familienmitglieder</p>
                      {familienmitglieder.map(fm => {
                        const fmReg = anmeldungen.find(a => a.mitglied_id === fm.id && a.status !== 'Abgemeldet');
                        return (
                          <div key={fm.id} className="flex items-center justify-between gap-2 p-2.5 bg-background border border-border rounded-lg">
                            <div className="min-w-0">
                              <p className="text-sm text-foreground font-medium truncate">{fm.name}</p>
                              <p className="text-xs text-muted-foreground">{fm.beziehung}{fm.alter ? ` · ${fm.alter} Jahre` : ''}</p>
                            </div>
                            {fmReg ? (
                              <span className="flex items-center gap-2 shrink-0">
                                <span className="text-xs text-green-400 font-medium flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> {fmReg.transport === 'Bus' ? 'Bus' : 'Privat'}
                                </span>
                                <button
                                  onClick={() => handleDeregisterChild(fm.id)}
                                  className="text-xs px-2 py-1 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/10 hover:border-red-500 transition-colors"
                                >
                                  Abmelden
                                </button>
                              </span>
                            ) : (
                              <label className="flex items-center gap-2 shrink-0 cursor-pointer">
                                <span className="text-[11px] text-muted-foreground">mit</span>
                                <input
                                  type="checkbox"
                                  checked={ausgewaehlteFamilienmitglieder.includes(fm.id)}
                                  onChange={() => toggleFamilienmitglied(fm.id)}
                                  className="w-4 h-4 rounded accent-primary"
                                />
                              </label>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {ausgewaehlteFamilienmitglieder.length > 0 && (
                    <div className="grid grid-cols-1 gap-2">
                      {busBenoetigt && (
                        <button
                          onClick={() => handleRegisterAuswahl('Bus')}
                          className="w-full bg-primary hover:bg-red-700 text-white font-semibold py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 text-sm"
                        >
                          <Bus className="w-4 h-4" /> Auswahl mit Bus anmelden ({ausgewaehlteFamilienmitglieder.length})
                        </button>
                      )}
                      <button
                        onClick={() => handleRegisterAuswahl('Privat')}
                        className="w-full bg-secondary hover:bg-border text-foreground border border-border font-semibold py-2.5 px-4 rounded-lg transition-colors text-sm"
                      >
                        Auswahl privat anmelden ({ausgewaehlteFamilienmitglieder.length})
                      </button>
                    </div>
                  )}

                  {renderNachruesten()}

                  {/* QR Code Button */}
                  <button
                    onClick={() => setShowQR(true)}
                    className="w-full bg-secondary hover:bg-border text-foreground border border-border font-semibold py-2.5 px-4 rounded-lg transition-colors text-sm flex items-center justify-center gap-2"
                  >
                    <QrCode className="w-4 h-4 text-primary" /> Mein QR-Code anzeigen
                  </button>

                  {isDeregisterAvailable ? (
                    <button
                      onClick={handleDeregister}
                      className="w-full bg-transparent hover:bg-secondary border border-red-500/50 hover:border-red-500 text-red-500 font-semibold py-2.5 px-4 rounded-lg transition-colors text-sm"
                    >
                      Abmelden
                    </button>
                  ) : (
                    <p className="text-xs text-muted-foreground text-center italic">
                      Abmeldung ist nur bis 3 Tage vor der Ausfahrt möglich.
                    </p>
                  )}
                </div>
              ) : (
                // Not registered yet
                <div className="space-y-4">
                  {effectiveStatus !== 'Anmeldung offen' ? (
                    <div className="bg-secondary border border-border rounded-xl p-4 text-center">
                      <p className="text-muted-foreground text-sm font-medium">Die Anmeldung ist für diese Ausfahrt geschlossen.</p>
                    </div>
                  ) : (
                    <>
                      {renderNachruesten()}

                      {/* Wer fährt mit? Eine Liste, ein Häkchen je Person — ich selbst ist auch eine Zeile. */}
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                          Wer fährt mit?
                        </label>
                        <p className="text-[11px] text-muted-foreground mb-2 -mt-1">
                          Alle anhaken, die mitfahren. Auch dich selbst — willst du nur dein Kind anmelden, nimm dein Häkchen raus.
                        </p>
                        <div className="space-y-2">
                          {/* Ich selbst */}
                          <label className="flex items-center gap-3 p-3 bg-background border border-border rounded-lg cursor-pointer hover:border-primary/40 transition-colors">
                            <input
                              type="checkbox"
                              checked={ichMit}
                              onChange={() => setIchMit(v => !v)}
                              className="w-4 h-4 rounded accent-primary shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-foreground font-semibold">
                                {currentMitglied?.vorname} {currentMitglied?.nachname}
                              </p>
                              <p className="text-xs text-muted-foreground">Ich</p>
                            </div>
                          </label>
                          {familienmitglieder.length > 0 && (
                          <div className="space-y-2">
                            {familienmitglieder.map(fm => {
                              const fmReg = anmeldungen.find(a => a.mitglied_id === fm.id && a.status !== 'Abgemeldet');
                              if (fmReg) {
                                return (
                                  <div key={fm.id} className="flex items-center gap-3 p-3 bg-green-950/20 border border-green-800/30 rounded-lg">
                                    <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
                                    <div className="flex-1 min-w-0">
                                      <p className="text-sm text-foreground font-medium">{fm.name}</p>
                                      <p className="text-xs text-green-400">
                                        {fm.beziehung} · Bereits angemeldet ({fmReg.transport === 'Bus' ? 'Bus' : 'Privat'})
                                      </p>
                                    </div>
                                    {/* Transport umstellen: der aktive Transport ist ausgegraut.
                                        Ohne Bus (bus_benoetigt === false) nur "Privat" anbieten. */}
                                    <div className="shrink-0 flex items-center gap-1">
                                      {ausfahrt.bus_benoetigt !== false && (
                                        <button
                                          onClick={() => fmReg.transport !== 'Bus' && handleWechsleTransport(fm.id, 'Bus')}
                                          disabled={fmReg.transport === 'Bus'}
                                          className={`text-xs px-2 py-1 rounded-md border transition-colors ${
                                            fmReg.transport === 'Bus'
                                              ? 'border-border/60 text-muted-foreground/40 cursor-default'
                                              : 'border-border text-foreground hover:bg-secondary hover:border-primary/40'
                                          }`}
                                        >
                                          Bus
                                        </button>
                                      )}
                                      <button
                                        onClick={() => fmReg.transport !== 'Privat' && handleWechsleTransport(fm.id, 'Privat')}
                                        disabled={fmReg.transport === 'Privat'}
                                        className={`text-xs px-2 py-1 rounded-md border transition-colors ${
                                          fmReg.transport === 'Privat'
                                            ? 'border-border/60 text-muted-foreground/40 cursor-default'
                                            : 'border-border text-foreground hover:bg-secondary hover:border-primary/40'
                                        }`}
                                      >
                                        Privat
                                      </button>
                                    </div>
                                    {/* Abmelden je Familienmitglied: die Function meldeAbAusfahrtSicher
                                        prüft die Verwandtschaft serverseitig (Kind/Elternteil/Ehepartner). */}
                                    <button
                                      onClick={() => handleDeregisterChild(fm.id)}
                                      className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/10 hover:border-red-500 transition-colors"
                                    >
                                      Abmelden
                                    </button>
                                  </div>
                                );
                              }
                              return (
                                <label
                                  key={fm.id}
                                  className="flex items-center gap-3 p-3 bg-background border border-border rounded-lg cursor-pointer hover:border-primary/40 transition-colors"
                                >
                                  <input
                                    type="checkbox"
                                    checked={ausgewaehlteFamilienmitglieder.includes(fm.id)}
                                    onChange={() => toggleFamilienmitglied(fm.id)}
                                    className="w-4 h-4 rounded accent-primary shrink-0"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-foreground font-medium">{fm.name}</p>
                                    <p className="text-xs text-muted-foreground">
                                      {fm.beziehung}
                                      {fm.alter ? ` · ${fm.alter} Jahre` : ''}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                          )}
                        </div>
                        {/* Erziehungsauftrag: nur Kinder unterwegs -> Begleitperson direkt hier wählen */}
                        {brauchtBegleiter && (
                          <div className="mt-3 space-y-2">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                              Erziehungsauftrag nötig
                            </p>
                            <p className="text-[11px] text-muted-foreground -mt-1">
                              Kein Erwachsener aus der Familie fährt mit. Bitte für jedes Kind die Aufsichtsperson eintragen.
                            </p>
                            {u18Kinder.map(kind => {
                              const gewaehlt = begleiterWahl[kind.id];
                              const text = begleiterSuche[kind.id] || '';
                              const treffer = text.trim().length >= 2
                                ? erwachsene.filter(m => `${m.vorname || ''} ${m.nachname || ''}`.toLowerCase().includes(text.trim().toLowerCase())).slice(0, 5)
                                : [];
                              return (
                                <div key={kind.id} className="rounded-lg border border-primary/30 bg-primary/5 p-2.5">
                                  <p className="text-xs font-semibold text-foreground mb-1.5">
                                    Aufsicht für {kind.name}
                                  </p>
                                  {gewaehlt ? (
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs text-foreground flex items-center gap-1.5">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-green-500" /> {gewaehlt.name}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setBegleiterWahl(p => { const n = { ...p }; delete n[kind.id]; return n; })}
                                        className="text-[11px] text-muted-foreground hover:text-foreground underline"
                                      >
                                        ändern
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <input
                                        value={text}
                                        onChange={e => setBegleiterSuche(p => ({ ...p, [kind.id]: e.target.value }))}
                                        placeholder="Aufsichtsperson suchen (min. 2 Zeichen)…"
                                        className="w-full px-2.5 py-2 rounded-md bg-background border border-border text-xs text-foreground focus:outline-none focus:border-primary"
                                      />
                                      {treffer.length > 0 && (
                                        <div className="mt-1 space-y-1">
                                          {treffer.map(m => (
                                            <button
                                              key={m.id}
                                              type="button"
                                              onClick={() => {
                                                setBegleiterWahl(p => ({ ...p, [kind.id]: { id: m.id, name: `${m.vorname} ${m.nachname}`.trim() } }));
                                                setBegleiterSuche(p => ({ ...p, [kind.id]: '' }));
                                              }}
                                              className="w-full text-left px-2 py-1.5 rounded-md bg-secondary hover:bg-border text-xs text-foreground"
                                            >
                                              {m.vorname} {m.nachname}
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                      {text.trim().length >= 2 && treffer.length === 0 && (
                                        <p className="text-[11px] text-muted-foreground mt-1">Niemand gefunden.</p>
                                      )}
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <p className="text-[11px] text-muted-foreground mt-2 italic">
                          {anzahlGewaehlt === 0
                            ? 'Noch niemand ausgewählt.'
                            : `${anzahlGewaehlt} ${anzahlGewaehlt === 1 ? 'Person wird' : 'Personen werden'} angemeldet.`}
                        </p>
                      </div>

                      <div className="pt-2 grid grid-cols-1 gap-2.5">
                        {busBenoetigt ? (
                          <button
                            onClick={() => handleRegister('Bus')}
                            disabled={anzahlGewaehlt === 0}
                            className="w-full bg-primary hover:bg-red-700 disabled:opacity-40 text-white font-semibold py-2.5 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 text-sm"
                          >
                            <Bus className="w-4 h-4" /> Mit Bus fahren{anzahlGewaehlt > 0 ? ` (${anzahlGewaehlt})` : ''}
                          </button>
                        ) : (
                          <p className="text-xs text-muted-foreground bg-secondary border border-border rounded-lg px-3 py-2">
                            Für diese Ausfahrt ist kein Bus geplant – die Anmeldung ist nur als Privatfahrt möglich.
                          </p>
                        )}
                        <button
                          onClick={() => handleRegister('Privat')}
                          disabled={anzahlGewaehlt === 0}
                          className="w-full bg-secondary hover:bg-border disabled:opacity-40 text-foreground border border-border font-semibold py-2.5 px-4 rounded-lg transition-colors text-sm"
                        >
                          Privat fahren{anzahlGewaehlt > 0 ? ` (${anzahlGewaehlt})` : ''}
                        </button>
                      </div>
                    </>
                  )}
                  {meineFamilienAnmeldungen.length > 0 && (
                    <button
                      onClick={() => setShowQR(true)}
                      className="w-full bg-secondary hover:bg-border text-foreground border border-border font-semibold py-2.5 px-4 rounded-lg transition-colors text-sm flex items-center justify-center gap-2"
                    >
                      <QrCode className="w-4 h-4 text-primary" /> QR-Codes der angemeldeten Familie anzeigen
                    </button>
                  )}
                </div>
              )}


            </div>
          </div>
        </div>

        {/* Mitgliederverwaltung: Vorstand & Ausschuss */}
        {kannAusschussSehn(user) && (
          <div className="bg-card border border-border rounded-xl p-4 sm:p-6 mt-6 sm:mt-8">
            <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between border-b border-border pb-4 mb-5 sm:mb-6 gap-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold font-oswald uppercase tracking-wider text-foreground">
                  Mitgliederverwaltung & Check-in
                </h2>
                <p className="text-muted-foreground text-xs mt-1">
                  Verwalte Anmeldungen, trage externe Personen ein und exportiere Listen.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto">
                <button
                  onClick={() => setShowFremdForm(!showFremdForm)}
                  className="bg-secondary hover:bg-border text-foreground border border-border font-semibold px-4 py-2.5 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 w-full sm:w-auto min-h-[44px]"
                >
                  <UserPlus className="w-4 h-4" /> Fremdperson anmelden
                </button>
                <button
                  onClick={handleExportCSV}
                  className="bg-primary hover:bg-red-700 text-white font-semibold px-4 py-2.5 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 w-full sm:w-auto min-h-[44px]"
                >
                  <Download className="w-4 h-4" /> CSV Export
                </button>
                {ausfahrt.typ === 'Umzug' && isAdmin(user) && (
                  <button
                    onClick={handleUmzugAbschliessen}
                    disabled={umzugAbschlussLaeuft}
                    className="bg-green-600 hover:bg-green-500 disabled:opacity-60 text-white font-semibold px-4 py-2.5 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 w-full sm:w-auto min-h-[44px]"
                    title="Eingecheckte als Umzugsteilnahmen für die Ehrungs-Zählung erfassen"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {umzugAbschlussLaeuft ? 'Zähle…' : ausfahrt.status === 'Abgeschlossen' ? 'Umzugszählung aktualisieren' : 'Umzug abschließen & zählen'}
                  </button>
                )}
              </div>
            </div>

            {/* Inline Fremdanmeldung form */}
            {showFremdForm && (
              <form onSubmit={handleFremdanmeldung} className="bg-card border border-border rounded-xl p-5 mb-6 space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-2.5">
                  <span className="font-semibold text-sm">Fremdperson hinzufügen (Nicht-App-User)</span>
                  <button type="button" onClick={() => setShowFremdForm(false)} className="text-muted-foreground hover:text-foreground">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">Voller Name</label>
                    <input
                      type="text"
                      value={fremdName}
                      onChange={(e) => setFremdName(e.target.value)}
                      placeholder="z.B. Max Mustermann"
                      className="w-full bg-card border border-border text-foreground text-sm rounded-lg p-2.5 focus:ring-1 focus:ring-primary focus:outline-none"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">Transportart</label>
                    <MobileSelect
                      value={busBenoetigt ? fremdTransport : 'Privat'}
                      onChange={(v) => setFremdTransport(v)}
                      options={busBenoetigt
                        ? [{ label: 'Busfahrt', value: 'Bus' }, { label: 'Privatfahrt', value: 'Privat' }]
                        : [{ label: 'Privatfahrt', value: 'Privat' }]}
                      label="Transportart" />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">Begleitpersonen Anzahl</label>
                    <MobileSelect
                      value={fremdAnzahlBegleitpersonen}
                      onChange={(v) => handleFremdAnzahlChange(v)}
                      options={[
                        { label: 'Keine', value: '0' }, { label: '1 Person', value: '1' },
                        { label: '2 Personen', value: '2' }, { label: '3 Personen', value: '3' },
                      ]}
                      label="Begleitpersonen" />
                  </div>
                </div>

                {fremdBegleitpersonen.map((bp, idx) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-4 p-3 bg-secondary border border-border rounded-lg">
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">Begleitung #{idx+1} Name</label>
                      <input
                        type="text"
                        placeholder="Name"
                        value={bp.name || ''}
                        onChange={(e) => handleFremdBegleitpersonenChange(idx, 'name', e.target.value)}
                        className="w-full bg-card border border-border text-foreground text-sm rounded-lg p-2 focus:ring-1 focus:ring-primary focus:outline-none"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">Begleitung #{idx+1} Alter</label>
                      <input
                        type="number"
                        placeholder="Alter"
                        value={bp.alter || ''}
                        onChange={(e) => handleFremdBegleitpersonenChange(idx, 'alter', e.target.value)}
                        className="w-full bg-card border border-border text-foreground text-sm rounded-lg p-2 focus:ring-1 focus:ring-primary focus:outline-none"
                      />
                    </div>
                  </div>
                ))}

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowFremdForm(false)}
                    className="bg-secondary hover:bg-border text-foreground font-semibold py-2 px-4 rounded-lg text-sm transition-colors"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    className="bg-primary hover:bg-red-700 text-white font-semibold py-2 px-4 rounded-lg text-sm transition-colors"
                  >
                    Eintragen
                  </button>
                </div>
              </form>
            )}

            {/* Check-in-Werkzeuge: Zeitfenster-Hinweis, Suche, Bulk-Check-in */}
            <div className="mb-5 space-y-3">
              {istVorDemTag && (
                <p className="text-xs text-yellow-500 flex items-center gap-1.5">
                  <Clock className="w-3 h-3 shrink-0" /> Check-in öffnet am {(ausfahrt.datum || '').split('-').reverse().join('.')}.
                </p>
              )}
              {!istAmAusfahrtstag && !istVorDemTag && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Clock className="w-3 h-3 shrink-0" /> Ausfahrt ist vorbei — nachträgliches Ein-/Auschecken für Vorstand & Spartenleiter möglich.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input
                    type="text"
                    value={checkinSuche}
                    onChange={e => setCheckinSuche(e.target.value)}
                    placeholder="Teilnehmer suchen…"
                    className="w-full bg-secondary border border-border rounded-lg pl-9 pr-3 py-2.5 min-h-[44px] text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none transition-colors"
                  />
                </div>
                {darfJetztChecken && offeneZumEinchecken.length > 0 && (
                  <>
                    <button
                      onClick={() => handleBulkCheckIn(offeneZumEinchecken)}
                      className="bg-primary hover:bg-red-700 text-white font-semibold px-3 py-2 rounded-lg text-xs transition-colors flex items-center gap-1.5 justify-center flex-1 sm:flex-none min-h-[44px]"
                      title="Alle noch nicht Eingecheckten einchecken"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Alle einchecken ({offeneZumEinchecken.length})
                    </button>
                    <button
                      onClick={() => handleBulkCheckIn(offeneBus)}
                      className="bg-secondary hover:bg-border text-foreground border border-border font-semibold px-3 py-2 rounded-lg text-xs transition-colors justify-center flex-1 sm:flex-none min-h-[44px]"
                      title="Nur Busfahrer einchecken"
                    >
                      🚌 Bus ({offeneBus.length})
                    </button>
                    <button
                      onClick={() => handleBulkCheckIn(offenePrivat)}
                      className="bg-secondary hover:bg-border text-foreground border border-border font-semibold px-3 py-2 rounded-lg text-xs transition-colors justify-center flex-1 sm:flex-none min-h-[44px]"
                      title="Nur Privatfahrer einchecken"
                    >
                      🚗 Privat ({offenePrivat.length})
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Registrations List / Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted-foreground text-xs font-semibold uppercase tracking-wider">
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Anmeldetyp</th>
                    <th className="py-3 px-4">Transport</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Aktion</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {angezeigteRegistrations.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="py-6 text-center text-muted-foreground">
                        {checkinSuche.trim() ? 'Keine Treffer für die Suche.' : 'Keine aktiven Anmeldungen für diese Ausfahrt gefunden.'}
                      </td>
                    </tr>
                  ) : (
                    angezeigteRegistrations.map((entry) => {
                      return (
                        <tr key={entry.id} className="hover:bg-secondary/30 transition-colors">
                          <td className="py-3.5 px-4 font-medium text-foreground">
                            {entry.name}
                            {entry.isBegleitperson && entry.beziehung && (
                              <span className="ml-2 text-xs text-muted-foreground font-normal">
                                ({entry.beziehung}{entry.alter ? `, ${entry.alter} J.` : ''})
                              </span>
                            )}
                            {(() => {
                              const a = aufsichtZeile(entry.mitgliedId || entry.id);
                              if (!a) return null;
                              return (
                                <span className={`block text-[10px] font-normal mt-0.5 ${
                                  a.abgelehnt ? 'text-red-400' : a.bestaetigt ? 'text-green-500' : 'text-amber-500'
                                }`}>
                                  Aufsicht: {a.name} · {a.status}
                                </span>
                              );
                            })()}
                            {entry.durchAdmin && (
                              <span className="block text-[10px] text-muted-foreground font-normal mt-0.5">
                                Hinzugefügt von: {entry.durchAdminName || 'Admin'}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs">
                            {entry.isFremd ? (
                              <span className="bg-yellow-950/40 text-yellow-500 border border-yellow-800/30 px-2 py-0.5 rounded-full font-medium">
                                Extern
                              </span>
                            ) : entry.isBegleitperson ? (
                              <span className="bg-purple-950/40 text-purple-400 border border-purple-800/30 px-2 py-0.5 rounded-full font-medium">
                                Begleitung
                              </span>
                            ) : (
                              <span className="bg-blue-950/40 text-blue-400 border border-blue-800/30 px-2 py-0.5 rounded-full font-medium">
                                Mitglied
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-medium">
                            {entry.transport === 'Bus' ? '🚌 Bus' : '🚗 Privat'}
                          </td>
                          <td className="py-3.5 px-4 text-xs">
                            {entry.status === 'Eingecheckt' ? (
                              <span className="bg-green-950/40 text-green-400 border border-green-800/30 px-2.5 py-1 rounded-full font-semibold flex items-center w-fit gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Eingecheckt
                              </span>
                            ) : (
                              <span className="bg-secondary text-muted-foreground border border-border px-2.5 py-1 rounded-full font-medium">
                                Angemeldet
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {entry.status === 'Eingecheckt' ? (
                                <button
                                  onClick={() => entry.isBegleitperson
                                    ? handleBegleitpersonCheckIn(entry.parentId, entry.begleitIndex)
                                    : handleCheckOut({ id: entry.parentId, name: entry.name })}
                                  className="bg-transparent hover:bg-secondary text-yellow-500 border border-yellow-500/40 font-semibold px-3 py-1.5 rounded-lg text-xs transition-colors"
                                >
                                  Auschecken
                                </button>
                              ) : (
                                <button
                                  onClick={() => entry.isBegleitperson
                                    ? handleBegleitpersonCheckIn(entry.parentId, entry.begleitIndex)
                                    : handleCheckIn({ id: entry.parentId, name: entry.name })}
                                  disabled={!darfJetztChecken}
                                  className={`${darfJetztChecken ? 'bg-primary hover:bg-red-700 text-white' : 'bg-secondary text-muted-foreground border border-border cursor-not-allowed'} font-semibold px-3 py-1.5 rounded-lg text-xs transition-colors`}
                                  title={!darfJetztChecken ? 'Check-in erst am Tag der Ausfahrt' : ''}
                                >
                                  Einchecken
                                </button>
                              )}
                              <button
                                onClick={() => handleRemoveRegistration(entry)}
                                title="Person entfernen (z. B. bei anderweitiger Abmeldung)"
                                className="bg-transparent hover:bg-red-500/10 text-red-500/70 hover:text-red-500 border border-red-500/30 font-semibold p-1.5 rounded-lg text-xs transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="md:hidden space-y-2">
              {angezeigteRegistrations.length === 0 ? (
                <p className="py-6 text-center text-muted-foreground text-sm">{checkinSuche.trim() ? 'Keine Treffer für die Suche.' : 'Keine aktiven Anmeldungen.'}</p>
              ) : angezeigteRegistrations.map((entry) => (
                <div key={entry.id} className="bg-secondary/30 border border-border rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-foreground truncate flex-1">{entry.name}</p>
                    {entry.status === 'Eingecheckt' ? (
                      <span className="bg-green-950/40 text-green-400 border border-green-800/30 px-2.5 py-1 rounded-full font-semibold flex items-center gap-1 text-xs shrink-0">&#10003; Eingecheckt</span>
                    ) : (
                      <span className="bg-secondary text-muted-foreground border border-border px-2.5 py-1 rounded-full font-medium text-xs shrink-0">Angemeldet</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex gap-2 items-center">
                      {entry.isFremd ? <span className="text-xs text-yellow-500">Extern</span> : entry.isBegleitperson ? <span className="text-xs text-purple-400">Begleitung</span> : <span className="text-xs text-blue-400">Mitglied</span>}
                      <span className="text-xs text-muted-foreground">{entry.transport === 'Bus' ? '🚌' : '🚗'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {entry.status !== 'Eingecheckt' ? (
                        <button
                          onClick={() => entry.isBegleitperson ? handleBegleitpersonCheckIn(entry.parentId, entry.begleitIndex) : handleCheckIn({ id: entry.parentId, name: entry.name })}
                          disabled={!darfJetztChecken}
                          className={`${darfJetztChecken ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground border border-border'} font-semibold px-4 py-2.5 rounded-lg text-xs min-h-[44px]`}
                        >Einchecken</button>
                      ) : (
                        <button
                          onClick={() => entry.isBegleitperson ? handleBegleitpersonCheckIn(entry.parentId, entry.begleitIndex) : handleCheckOut({ id: entry.parentId, name: entry.name })}
                          className="border border-yellow-500/40 text-yellow-500 font-semibold px-4 py-2.5 rounded-lg text-xs min-h-[44px]"
                        >Auschecken</button>
                      )}
                      <button
                        onClick={() => handleRemoveRegistration(entry)}
                        title="Person entfernen"
                        className="border border-red-500/30 hover:bg-red-500/10 text-red-500/70 hover:text-red-500 p-1.5 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Edit Modal */}
        {showEditModal && (
          <AusfahrtEditModal
            ausfahrt={ausfahrt}
            sparten={sparten}
            onSave={() => { setShowEditModal(false); fetchData(); }}
            onClose={() => setShowEditModal(false)}
          />
        )}

        {/* Delete Confirmation */}
        {showDeleteConfirm && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-card border border-border rounded-2xl p-6 max-w-sm w-full">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-red-900/30 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-red-400" />
                </div>
                <h3 className="font-oswald font-semibold text-foreground text-lg">Ausfahrt löschen?</h3>
              </div>
              <p className="text-sm text-muted-foreground mb-1">
                Möchtest du <strong className="text-foreground">"{ausfahrt.titel}"</strong> unwiderruflich löschen?
              </p>
              <p className="text-xs text-muted-foreground mb-5">
                Alle Anmeldungen ({anmeldungen.length}) werden ebenfalls gelöscht. Diese Aktion kann nicht rückgängig gemacht werden.
              </p>
              <div className="flex gap-3">
                <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 py-2.5 rounded-lg bg-secondary text-muted-foreground text-sm font-medium hover:text-foreground transition-colors">
                  Abbrechen
                </button>
                <button onClick={handleDelete} className="flex-1 py-2.5 rounded-lg bg-destructive text-white text-sm font-semibold hover:bg-destructive/90 transition-colors">
                  Löschen
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* QR Code Modal: großes Karussell, per Wischen navigierbar */}
      {showQR && (myRegistration || meineFamilienAnmeldungen.length > 0) && (() => {
        const qrAnmeldungen = myRegistration ? [myRegistration, ...meineFamilienAnmeldungen] : [...meineFamilienAnmeldungen];
        const idx = Math.min(qrIndex, qrAnmeldungen.length - 1);
        const reg = qrAnmeldungen[idx];
        const istFamilie = reg !== myRegistration;
        const swipeEnd = (clientX) => {
          if (swipeStartX.current === null) return;
          const dx = clientX - swipeStartX.current;
          swipeStartX.current = null;
          if (dx < -45 && idx < qrAnmeldungen.length - 1) setQrIndex(idx + 1);
          else if (dx > 45 && idx > 0) setQrIndex(idx - 1);
        };
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4" onClick={() => setShowQR(false)}>
            <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 max-w-sm w-full" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold font-oswald uppercase tracking-wider text-foreground">Check-in QR{qrAnmeldungen.length > 1 ? 's' : ''}</h3>
                <button onClick={() => setShowQR(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Großer QR mit Wisch-Navigation */}
              <div
                className="relative flex items-center justify-center touch-pan-y select-none"
                onTouchStart={e => { swipeStartX.current = e.touches[0].clientX; }}
                onTouchEnd={e => { swipeEnd(e.changedTouches[0].clientX); }}
              >
                {idx > 0 && (
                  <button
                    onClick={() => setQrIndex(idx - 1)}
                    className="absolute left-0 z-10 p-2 rounded-full bg-secondary/80 border border-border text-foreground active:scale-95 transition-transform"
                    aria-label="Vorheriger QR"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                <div className="bg-white rounded-2xl p-3 shadow-lg">
                  <img
                    key={reg.id}
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=320x320&bgcolor=ffffff&data=${encodeURIComponent(reg.id)}`}
                    alt={`QR ${getMitgliedName(reg.mitglied_id)}`}
                    className="rounded-lg w-[250px] h-[250px] sm:w-[270px] sm:h-[270px] max-w-full"
                    draggable={false}
                  />
                </div>
                {idx < qrAnmeldungen.length - 1 && (
                  <button
                    onClick={() => setQrIndex(idx + 1)}
                    className="absolute right-0 z-10 p-2 rounded-full bg-secondary/80 border border-border text-foreground active:scale-95 transition-transform"
                    aria-label="Nächster QR"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}
              </div>

              {/* Name + Transport */}
              <div className="text-center mt-4">
                <p className="text-base font-semibold text-foreground">{getMitgliedName(reg.mitglied_id)}</p>
                <div className="flex items-center justify-center gap-2 mt-1">
                  {istFamilie && <span className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground bg-secondary border border-border rounded-full px-2 py-0.5">Familie</span>}
                  {reg.transport && (
                    <span className="text-xs text-muted-foreground">{reg.transport === 'Bus' ? '🚌 Bus' : '🚗 Privat'}</span>
                  )}
                </div>
              </div>

              {/* Punkte-Leiste + Zähler */}
              {qrAnmeldungen.length > 1 && (
                <div className="flex items-center justify-center gap-2 mt-4">
                  {qrAnmeldungen.map((r, i) => (
                    <button
                      key={r.id}
                      onClick={() => setQrIndex(i)}
                      aria-label={`QR ${i + 1}`}
                      className={`h-2 rounded-full transition-all ${i === idx ? 'w-6 bg-primary' : 'w-2 bg-border hover:bg-border/70'}`}
                    />
                  ))}
                </div>
              )}
              {qrAnmeldungen.length > 1 && (
                <p className="text-center text-xs text-muted-foreground mt-2">
                  {idx + 1} / {qrAnmeldungen.length} · zum Wechseln wischen
                </p>
              )}
              <p className="text-xs text-muted-foreground mt-4 text-center">
                Zeige {qrAnmeldungen.length > 1 ? 'die Codes nacheinander' : 'diesen Code'} dem Busverantwortlichen beim Einsteigen.
              </p>
            </div>
          </div>
        );
      })()}

      {/* Busverantwortliche Modal */}
      {showBusVwModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4" onClick={() => setShowBusVwModal(false)}>
          <div className="bg-card border border-border rounded-2xl p-6 max-w-md w-full max-h-[80vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-oswald uppercase tracking-wider text-foreground">Busverantwortliche</h3>
              <button onClick={() => setShowBusVwModal(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              Wähle Mitglieder, die den QR-Check-in durchführen dürfen.
            </p>
            {/* Live-Suche */}
            <div className="relative mb-4">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                value={busVwSearch}
                onChange={e => setBusVwSearch(e.target.value)}
                placeholder="Name oder Mitgliedsnummer suchen…"
                className="w-full bg-secondary border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none transition-colors"
                autoFocus
              />
            </div>
            {/* Ausgewählte Mitglieder (Chips) */}
            {selectedBusVw.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-3">
                {selectedBusVw.map(bvId => {
                  const m = mitglieder.find(x => x.id === bvId);
                  if (!m) return null;
                  return (
                    <span key={bvId} className="inline-flex items-center gap-1.5 bg-primary/20 border border-primary/40 text-white text-xs px-2.5 py-1 rounded-full">
                      {m.vorname || ''} {m.nachname || ''}
                      <button
                        onClick={() => setSelectedBusVw(prev => prev.filter(id => id !== bvId))}
                        className="hover:text-primary p-1 touch-manipulation"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            {/* Gefilterte Mitglieder-Liste */}
            <div className="flex-1 overflow-y-auto space-y-1.5 mb-4 min-h-0">
              {(() => {
                const search = busVwSearch.trim().toLowerCase();
                const aktive = mitglieder
                  .filter(m => m.mitgliedsstatus === 'Aktiv')
                  .filter(m => {
                    if (!search) return true;
                    const name = `${(m.vorname || '').toLowerCase()} ${(m.nachname || '').toLowerCase()}`;
                    const nummer = (m.mitgliedsnummer || '').toString().toLowerCase();
                    return name.includes(search) || nummer.includes(search) || `#${nummer}`.includes(search);
                  })
                  .sort((a, b) => (a.nachname || '').localeCompare(b.nachname || ''));
                if (aktive.length === 0) {
                  return (
                    <p className="text-center text-muted-foreground py-6 text-sm">
                      Keine Mitglieder für „{busVwSearch}" gefunden.
                    </p>
                  );
                }
                return aktive.map(m => (
                  <label
                    key={m.id}
                    className={`flex items-center gap-3 p-2.5 border rounded-lg cursor-pointer transition-colors ${
                      selectedBusVw.includes(m.id)
                        ? 'bg-primary/15 border-primary/50'
                        : 'bg-secondary border-border hover:border-primary/40'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedBusVw.includes(m.id)}
                      onChange={() => setSelectedBusVw(prev =>
                        prev.includes(m.id) ? prev.filter(x => x !== m.id) : [...prev, m.id]
                      )}
                      className="w-4 h-4 accent-primary shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <span className="text-sm text-foreground">{m.vorname || ''} {m.nachname || ''}</span>
                      {m.mitgliedsnummer && (
                        <span className="text-xs text-muted-foreground ml-2">#{m.mitgliedsnummer}</span>
                      )}
                    </div>
                    {m.sparte && (
                      <span className="text-xs text-muted-foreground shrink-0">{m.sparte}</span>
                    )}
                  </label>
                ));
              })()}
            </div>
            <button
              onClick={saveBusVerantwortliche}
              className="w-full bg-primary hover:bg-red-700 text-white font-semibold py-2.5 px-4 rounded-lg transition-colors"
            >
              {selectedBusVw.length} {selectedBusVw.length === 1 ? 'Verantwortlicher' : 'Verantwortliche'} speichern
            </button>
          </div>
        </div>
      )}
    </div>
  );
}