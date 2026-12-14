import { useState, useEffect, useRef } from 'react';
import DateSelect from '../components/ui/DateSelect';
import { useParams, useNavigate, useLocation, Link, useSearchParams } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { waEinladungsLink } from '@/lib/whatsappEinladung';
import { ladeBankdaten, speichereBankdaten, BANK_FELDER } from '@/lib/bankverbindung';
import { useAuth } from '@/lib/AuthContext';
import {
  ArrowLeft, Edit, Save, X, Phone, Mail, MapPin,
  User, Shirt, CreditCard, AlertTriangle, Shield, Send, ChevronRight, Plus, Search, MessageCircle,
  Archive, RotateCcw, Lock, Check, ClipboardList, Wallet, Crown, AlertCircle, Heart, LogOut
} from 'lucide-react';
import { format, differenceInYears } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import { de } from 'date-fns/locale';
import { isAdmin, kannBankdatenSehn, istNurMitglied, kannMitgliedProfilSehn, kannMitgliederlisteSehn } from '@/lib/roles';
import { useSwipe } from '@/hooks/useSwipe';
import { ChevronLeft } from 'lucide-react';
import { syncVerantwortliche } from '@/lib/spartenSync';
import EhrungsStatus from '@/components/mitglied/EhrungsStatus';
import AdresseAutocomplete from '@/components/AdresseAutocomplete';
import AktivitaetTab from '@/components/mitglied/AktivitaetTab';
import ArbeitsdiensteMitgliedTab from '@/components/mitglied/ArbeitsdiensteMitgliedTab';
import FamilieTab from '@/components/mitglied/FamilieTab';
import AntragTab from '@/components/mitglied/AntragTab';
import NeuEinladenModal from '@/components/mitglied/NeuEinladenModal';
import MitgliedVerlauf from '@/components/mitglied/MitgliedVerlauf';
import MitgliedDokumente from '@/components/mitglied/MitgliedDokumente';
import { SelbstpflegeAntrag } from '@/components/mitglied/Aenderungsantraege';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmProvider';
import { startFlow } from '@/lib/frictionLog';
import MobileSelect from '@/components/MobileSelect';
import BottomModal from '@/components/ui/BottomModal';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import PullToRefreshIndicator from '@/components/PullToRefreshIndicator';

const ALLE_STATUS = ['Aktiv', 'Passiv', 'Passiv mit Häs', 'Leihäs', 'Jugendliche 11-14', 'Jungaktive 15-17', 'Kinder 4-10', 'Kleinkind 0-3', 'Ehrenmitglied'];

function getVerfuegbareStatus(geburtsdatum) {
  if (!geburtsdatum) return ALLE_STATUS;
  const alter = differenceInYears(new Date(), new Date(geburtsdatum));
  return ALLE_STATUS.filter(s => {
    if (s === 'Kleinkind 0-3') return alter <= 3;
    if (s === 'Kinder 4-10') return alter >= 4 && alter <= 10;
    if (s === 'Jugendliche 11-14') return alter >= 11 && alter <= 14;
    if (s === 'Jungaktive 15-17') return alter >= 15 && alter <= 17;
    return true;
  });
}

const STATUS_BADGE_COLORS = {
  'Aktiv':'bg-green-900/20 text-green-400 border border-green-700/30',
  'Passiv':'bg-yellow-900/20 text-yellow-400 border border-yellow-700/30',
  'Passiv mit Häs':'bg-primary/20 text-primary border border-primary/30',
  'Ehrenmitglied':'bg-purple-900/20 text-purple-400 border border-purple-700/30',
  'Jugendliche 11-14':'bg-blue-900/20 text-blue-400 border border-blue-700/30',
  'Jungaktive 15-17':'bg-cyan-900/20 text-cyan-400 border border-cyan-700/30',
  'Kinder 4-10':'bg-pink-900/20 text-pink-400 border border-pink-700/30',
  'Kleinkind 0-3':'bg-rose-900/20 text-rose-400 border border-rose-700/30',
  'Verstorben':'bg-border text-muted-foreground',
};

const HAES_STATUS_COLORS = {
  'Aktiv':'bg-green-900/20 text-green-400 border border-green-700/30',
  'Frei':'bg-yellow-900/20 text-yellow-400 border border-yellow-700/30',
  'Verliehen':'bg-blue-900/20 text-blue-400 border border-blue-700/30',
  'Stillgelegt':'bg-border text-muted-foreground',
  'Verkauft':'bg-red-900/20 text-red-400 border border-red-700/30',
};

const ROLE_TILES = [
  { value: 'mitglied', label: 'Mitglied', desc: 'Grundzugang', icon: User },
  { value: 'spartenleiter', label: 'Spartenleiter', desc: 'Dienste & Check-In', icon: ClipboardList },
  { value: 'kassierer', label: 'Kassierer', desc: 'Finanzen & Beiträge', icon: Wallet },
  { value: 'kassenpruefer', label: 'Kassenprüfer', desc: 'Liest Kassenbuch & Kassenstürze', icon: Shield },
  { value: 'stellv_vorstand', label: 'Stv. Vorstand', desc: 'Vollzugriff (ohne Admin)', icon: Shield },
  { value: 'vorstand', label: 'Vorstand', desc: 'Vollzugriff', icon: Crown },
];

function Field({ label, value, field, type = 'text', options, editing, mitglied, onChange }) {
  const rawVal = mitglied[field];
  const displayVal = value || (type === 'date' && rawVal
    ? format(new Date(rawVal), 'dd.MM.yyyy', { locale: de })
    : rawVal) || '–';

  return (
    <div>
      <label className="text-xs text-muted-foreground font-medium block mb-1">{label}</label>
      {editing ? (
        options ? (
          <MobileSelect
            value={rawVal || ''}
            onChange={v => onChange(field, v)}
            options={options}
          />
        ) : (
          <input
            type={type}
            value={rawVal || ''}
            onChange={e => onChange(field, e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
          />
        )
      ) : (
        <p className="text-sm text-foreground py-1">{displayVal}</p>
      )}
    </div>
  );
}

export default function MitgliedDetail() {
  const { id } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isNew = id === 'neu';
  const admin = isAdmin(user);

  const kannBank = kannBankdatenSehn(user);

  const [mitglied, setMitglied] = useState({
    vorname: '', nachname: '', strasse: '', plz: '', ort: '',
    telefon: '', email: '', geburtsdatum: '', eintrittsdatum: '',
    austrittsdatum: '', mitgliedsstatus: 'Aktiv', notizen: '',
    iban: '', kontoinhaber: '', sepa_mandatnummer: '', bankname: ''
  });
  const [editing, setEditing] = useState(isNew);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  // Reibungs-Log: Ablauf "Mitglied bearbeiten" (Start beim Bearbeiten, Ende beim Speichern)
  const bearbeitenFlow = useRef(null);
  useEffect(() => () => { bearbeitenFlow.current?.abandon(); bearbeitenFlow.current = null; }, []);
  const [accessDenied, setAccessDenied] = useState(false);
  const [haes, setHaes] = useState([]);
  const [ehrungen, setEhrungen] = useState([]);
  const [linkedUser, setLinkedUser] = useState(null);
  const [haesgruppen, setHaesgruppen] = useState([]);
  const [splatHistorie, setSplatHistorie] = useState([]);
  const [splatHistorieGeladen, setSplatHistorieGeladen] = useState(false);

  // Spartenleiter-Historie des Mitglieds laden (nur wenn er je Leiter war/ist)
  const zeigeSplatSektion = mitglied?.app_rolle === 'spartenleiter' || linkedUser?.role === 'spartenleiter'
    || (mitglied?.spartenleiter_haesgruppen_ids?.length || 0) > 0 || (mitglied?.spartenleiter_haesgruppe_id || '') !== '';
  // Wisch-Navigation: Reihenfolge wie Mitgliederliste (Nachname A-Z), ohne Archiv
  const kannNav = !isNew && kannMitgliederlisteSehn(user);
  const [navIds, setNavIds] = useState(null);
  useEffect(() => {
    if (!kannNav) return;
    let aktiv = true;
    base44.entities.Mitglied.list('nachname', 2000).then(list => {
      if (!aktiv) return;
      const ids = (list || [])
        .filter(m => !m.archiviert)
        .sort((a, b) => (a.nachname || '').localeCompare(b.nachname || '') || (a.vorname || '').localeCompare(b.vorname || ''))
        .map(m => m.id);
      setNavIds(ids);
    }).catch(() => {});
    return () => { aktiv = false; };
  }, [kannNav]);

  const navIndex = navIds ? navIds.indexOf(id) : -1;
  const geheZuMitglied = (delta) => {
    if (navIndex < 0) return;
    const ziel = navIds[navIndex + delta];
    if (ziel && ziel !== id) navigate(`/mitglieder/${ziel}`);
  };


  useEffect(() => {
    if (!mitglied?.id || !zeigeSplatSektion || splatHistorieGeladen) return;
    base44.entities.SpartenleiterHistorie.filter({ mitglied_id: mitglied.id })
      .then(h => setSplatHistorie((h || []).sort((a, b) => (b.von_datum || '').localeCompare(a.von_datum || ''))))
      .catch(() => {})
      .finally(() => setSplatHistorieGeladen(true));
  }, [mitglied?.id, zeigeSplatSektion, splatHistorieGeladen]);

  const [roleSaving, setRoleSaving] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [inviteSent, setInviteSent] = useState(false);
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'profil');

  // Wischgeste: links = nächster, rechts = vorheriger Unterpunkt (Profil, Antrag, Familie ...).
  // Das Wechseln zum nächsten/vorherigen Mitglied läuft nur noch über die Pfeile oben,
  // damit ein Wisch im Profil nicht versehentlich ein anderes Mitglied öffnet (Rückmeldung Flo 26.11.).
  const tabIds = ['profil', 'antrag', 'familie', 'aktivitaet', 'arbeitsdienste', 'ehrungen',
    ...(isAdmin(user) ? ['verlauf'] : []),
    ...(['admin', 'vorstand'].includes(user?.role) ? ['dokumente'] : []),
  ];
  const geheZuTab = (delta) => {
    const i = tabIds.indexOf(activeTab);
    const ziel = tabIds[i + delta];
    if (i >= 0 && ziel) setActiveTab(ziel);
  };
  const mitgliedSwipe = useSwipe({
    onSwipeLeft: () => geheZuTab(1),
    onSwipeRight: () => geheZuTab(-1),
    enabled: !editing && !loading,
  });
  const [istKindVonMir, setIstKindVonMir] = useState(false);
  // Spartenleiter/Verantwortliche dürfen Profile ihrer eigenen Gruppe pflegen.
  const [istGruppenVerantwortlicherVon, setIstGruppenVerantwortlicherVon] = useState(false);
  const [showHaesModal, setShowHaesModal] = useState(false);
  const [allHaes, setAllHaes] = useState([]);
  const [haessuche, setHaessuche] = useState('');
  const [assigningHaes, setAssigningHaes] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [showAustrittModal, setShowAustrittModal] = useState(false);
  const [showTodesfallModal, setShowTodesfallModal] = useState(false);
  const [austrittDatum, setAustrittDatum] = useState();
  const [todesfallDatum, setTodesfallDatum] = useState();
  const [haeFreigeben, setHaeFreigeben] = useState(true);
  const [processingExit, setProcessingExit] = useState(false);
  const [haesError, setHaesError] = useState(null);
  const [showNeuEinladen, setShowNeuEinladen] = useState(false);

  useEffect(() => {
    if (!isNew) loadMitglied();
    // Only load Haes data for admins (needed for Häs-Zuweisung modal)
    if (admin) {
      base44.entities.Haesgruppe.list('name', 50).then(setHaesgruppen).catch((e) => { console.error('Load:', e); });
      base44.entities.Haes.list('haesnummer', 500).then(setAllHaes).catch((e) => { console.error('Load:', e); });
    }
  }, [id, admin]);

  const loadMitglied = async () => {
    setLoading(true);
    setError(null);
    let istMeinKind = false;
    try {
      const [m, h, e] = await Promise.all([
        base44.entities.Mitglied.filter({ id }),
        base44.entities.Haes.filter({ aktueller_besitzer_id: id }),
        base44.entities.Ehrung.filter({ mitglied_id: id }),
      ]);
      if (m[0]) {
        // Prüfe ob aktuelles Mitglied ein Kind des eingeloggten Nutzers ist (für alle Rollen).
        // Wird VOR dem Access-Check benötigt, damit Eltern (role=mitglied/user) ihre Kinder
        // sehen dürfen — kannMitgliedProfilSehn braucht dafür die meineKinder-Liste.
        let meineKinderIds = [];
        if (user?.id) {
          try {
            const meinMitglied = await base44.entities.Mitglied.filter({ user_id: user.id });
            if (meinMitglied && meinMitglied.length > 0) {
              const meineKinder = await base44.entities.Verwandtschaft.filter({
                mitglied_id: meinMitglied[0].id,
                beziehung: 'Kind',
              });
              meineKinderIds = meineKinder.map(v => v.verwandter_id);
              istMeinKind = meineKinderIds.includes(m[0].id);
              setIstKindVonMir(istMeinKind);

              // Gruppenverantwortung: Verantwortliche einer Häsgruppe pflegen die
              // Profile ihrer eigenen Gruppe (gleiche Feld-Whitelist wie Eltern).
              try {
                const meins = meinMitglied[0];
                const meineGruppen = new Set(
                  [meins.spartenleiter_haesgruppe_id, ...(meins.spartenleiter_haesgruppen_ids || [])].filter(Boolean)
                );
                const zielGruppe = m[0].haesgruppe_id;
                let verantwortlich = !!(zielGruppe && meineGruppen.has(zielGruppe));
                if (!verantwortlich && zielGruppe) {
                  const g = await base44.entities.Haesgruppe.filter({ id: zielGruppe });
                  const verant = g?.[0]?.verantwortliche_ids || [];
                  verantwortlich = verant.includes(meins.id);
                }
                setIstGruppenVerantwortlicherVon(verantwortlich);
              } catch (gerr) {
                console.error('Gruppenverantwortung-Check:', gerr);
              }
            }
          } catch (verr) {
            console.error('Verwandtschaft-Check:', verr);
          }
        }
        if (istNurMitglied(user)) {
          const myM = await base44.entities.Mitglied.filter({ user_id: user?.id });
          if (!kannMitgliedProfilSehn(user, myM[0], m[0], meineKinderIds)) {
            setAccessDenied(true);
            setLoading(false);
            return;
          }
        }
        setMitglied(m[0]);
        // Adresse, Telefon, Notizen und Bankdaten sind auf der Mitglied-Entity
        // nur noch für Ersteller und Admin lesbar (Feld-Schutz). Für berechtigte
        // Rollen (Vorstand, Stellv., Kassierer) über die gesicherte Function
        // nachladen — ohne Berechtigung kommt ein Fehler, dann bleibt es dabei.
        try {
          const detail = await base44.functions.invoke('getMitgliedDetailSicher', { mitglied_id: m[0].id });
          const dm = detail?.data?.mitglied;
          if (dm) setMitglied(prev => ({ ...prev, ...dm }));
        } catch (dErr) {
          console.warn('Private Felder nicht nachgeladen:', dErr);
        }
        if (m[0].user_id) {
          const users = await base44.entities.User.filter({ id: m[0].user_id });
          const u = users[0];
          if (u) setLinkedUser(u);
        }
      }
      setHaes(h || []);
      setEhrungen(e || []);
    } catch (e) {
      console.error('Mitglied laden:', e);
      setError('Mitglied konnte nicht geladen werden.');
    }
    setLoading(false);
    // Auto-edit mode from FamilienDashboard link (nur wenn Edit-Berechtigung besteht)
    if (location.search.includes('edit=1') && (isAdmin(user) || istMeinKind)) {
      setEditing(true);
    }
  };

  // Pull-to-Refresh (Vorgabe Pierre 19.11.): fehlte auf dieser Seite.
  const { pullDistance, refreshing } = usePullToRefresh(async () => { await loadMitglied(); });

  const handleInvite = async () => {
    if (!mitglied.email) return;
    setInviting(true);
    try {
      const baseRolle = ['vorstand', 'stellv_vorstand'].includes(mitglied.app_rolle) ? 'admin' : 'user';
      await base44.users.inviteUser(mitglied.email, baseRolle);
      const today = new Date().toISOString().split('T')[0];
      await base44.entities.Mitglied.update(mitglied.id, { einladung_gesendet_am: today });
      setMitglied(p => ({ ...p, einladung_gesendet_am: today }));
      setInviteSent(true);
    } catch (e) {
      console.error('Einladung senden:', e);
      setError('Einladung konnte nicht gesendet werden.');
    }
    setInviting(false);
  };

  const handleAppRolleChange = async (newRole) => {
    const aktuelleRolle = mitglied.app_rolle || 'mitglied';
    if (newRole === aktuelleRolle) return;

    // Aktive Spartenleiter-Zuordnungen ermitteln (Array + Legacy-Single-Feld)
    const spartenGruppenIds = mitglied.spartenleiter_haesgruppen_ids?.length
      ? mitglied.spartenleiter_haesgruppen_ids
      : (mitglied.spartenleiter_haesgruppe_id ? [mitglied.spartenleiter_haesgruppe_id] : []);

    // Konsistenz-Schutz: Spartenleiter-Rolle entziehen, während Gruppen-Zuordnung aktiv ist
    if (newRole !== 'spartenleiter' && spartenGruppenIds.length > 0) {
      const gruppenNamen = spartenGruppenIds
        .map(gid => haesgruppen.find(g => g.id === gid)?.name)
        .filter(Boolean);
      const ok = await confirmDialog(
        `${mitglied.vorname} ${mitglied.nachname} ist noch als Spartenleiter für ${gruppenNamen.join(', ') || 'mind. eine Gruppe'} eingetragen. Mit der Rollen-Änderung werden alle Spartenleiter-Zuständigkeiten automatisch entfernt. Fortfahren?`
      );
      if (!ok) return;
      let syncFehler = false;
      for (const gid of spartenGruppenIds) {
        const g = haesgruppen.find(x => x.id === gid);
        const alteIds = g?.verantwortliche_ids?.length ? g.verantwortliche_ids : (g?.verantwortlicher_id ? [g.verantwortlicher_id] : []);
        if (!alteIds.includes(mitglied.id)) continue;
        try {
          // Zentraler Sync: entfernt aus gruppe.verantwortliche_ids und
          // aktualisiert app_rolle + Login-Rolle (falls letzte Gruppe)
          await syncVerantwortliche({
            gruppeId: gid,
            alteIds,
            neueIds: alteIds.filter(id => id !== mitglied.id),
            mitglieder: [mitglied],
          });
        } catch (e) {
          console.error('Spartenleiter-Gruppe entfernen:', e);
          syncFehler = true;
        }
      }
      if (syncFehler) toast.error('Mindestens eine Gruppe konnte nicht aktualisiert werden — bitte auf der Sparten-Seite prüfen.');
      setMitglied(p => ({ ...p, spartenleiter_haesgruppen_ids: [], spartenleiter_haesgruppe_id: null }));
    }

    // Konsistenz-Hinweis: Spartenleiter-Rolle direkt ohne Gruppe
    if (newRole === 'spartenleiter' && spartenGruppenIds.length === 0) {
      const ok = await confirmDialog(
        'Spartenleiter-Zuständigkeiten werden üblicherweise über die Gruppe zugewiesen (Sparten → Gruppe bearbeiten) — dann werden Rechte und Login-Rolle automatisch synchronisiert. Die Rolle trotzdem direkt ohne Gruppe setzen?'
      );
      if (!ok) return;
    }

    setMitglied(p => ({ ...p, app_rolle: newRole }));
    try {
      await base44.entities.Mitglied.update(mitglied.id, { app_rolle: newRole });
    } catch (e) {
      console.error('Rolle auf Mitglied setzen:', e);
      setError('Rolle konnte nicht gespeichert werden.');
    }
    if (linkedUser) {
      setRoleSaving(true);
      try {
        await base44.entities.User.update(linkedUser.id, { role: newRole });
        setLinkedUser(prev => ({ ...prev, role: newRole }));
      } catch (e) {
        console.error('Rolle auf User setzen:', e);
      }
      setRoleSaving(false);
    }
  };

  const getWhatsAppLink = (telefon) => {
    if (!telefon) return null;
    let nr = telefon.replace(/\s|-|\(|\)/g, '');
    if (nr.startsWith('0')) nr = '+49' + nr.slice(1);
    return `https://wa.me/${nr.replace('+', '')}`;
  };

  // Bankdaten aus der geschützten Entity nachladen (nur admin/vorstand/stv./kassierer).
  // Fallback auf die alten Mitglied-Felder, solange die Migration noch läuft.
  useEffect(() => {
    let abgebrochen = false;
    if (!kannBank || !mitglied?.id || isNew) return undefined;
    ladeBankdaten(mitglied.id, mitglied).then((bank) => {
      if (abgebrochen || !bank || !Object.keys(bank).length) return;
      setMitglied((p) => ({ ...p, ...Object.fromEntries(BANK_FELDER.filter((f) => bank[f] != null).map((f) => [f, bank[f]])) }));
    });
    return () => { abgebrochen = true; };
  }, [kannBank, mitglied?.id, isNew]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      if (isNew) {
        await base44.entities.Mitglied.create(mitglied);
        navigate('/mitglieder');
      } else if (!admin && (istKindVonMir || istGruppenVerantwortlicherVon)) {
        // Eltern bearbeiten das Profil ihres Kindes: Die Mitglied-RLS erlaubt
        // direkte Updates nur für admin/vorstand/den eigenen Datensatz — daher
        // läuft das Speichern über die gesicherte Backend-Function
        // 'aktualisiereKindSicher' (Eltern-Verifikation + Feld-Whitelist).
        await base44.functions.invoke('aktualisiereKindSicher', {
          kind_id: mitglied.id,
          updates: mitglied,
        });
        setEditing(false);
      } else {
        // Bankverbindung gehört in die geschützte Entity, nicht in 'Mitglied'
        const ohneBank = { ...mitglied };
        BANK_FELDER.forEach((f) => delete ohneBank[f]);
        await base44.entities.Mitglied.update(mitglied.id, ohneBank);
        if (kannBank) {
          const bankDaten = Object.fromEntries(BANK_FELDER.filter((f) => mitglied[f] != null).map((f) => [f, mitglied[f]]));
          if (Object.keys(bankDaten).length) {
            await speichereBankdaten(mitglied.id, bankDaten).catch((e) => console.warn('Bankdaten speichern:', e));
          }
        }
        setEditing(false);
      }
      bearbeitenFlow.current?.finish('done');
      bearbeitenFlow.current = null;
    } catch (e) {
      console.error('Speichern:', e);
      bearbeitenFlow.current?.error('save');
      bearbeitenFlow.current = null;
      setError('Speichern fehlgeschlagen.');
      toast.error('Speichern fehlgeschlagen.');
    }
    queryClient.invalidateQueries({ queryKey: ['mitglieder'] });
    setSaving(false);
  };

  const handleArchivieren = async () => {
    setConfirmArchive(false);
    try {
      await base44.entities.Mitglied.update(mitglied.id, {
        archiviert: true,
        archiviert_am: new Date().toISOString().split('T')[0],
        archiviert_grund: 'Archiviert',
      });
      navigate('/mitglieder');
    } catch (e) {
      console.error('Archivieren:', e);
      setError('Archivieren fehlgeschlagen.');
    }
  };


  const handleAustritt = async () => {
    if (!austrittDatum) { setError('Bitte Austrittsdatum angeben.'); return; }
    setProcessingExit(true);
    try {
      // Häs zurücknehmen falls gewünscht
      let haeFreigegeben = 0;
      if (haeFreigeben) {
        const eigeneHaes = await base44.entities.Haes.filter({ aktueller_besitzer_id: mitglied.id });
        for (const h of eigeneHaes) {
          try {
            await base44.functions.invoke('weiseHaesZuSicher', {
              haes_id: h.id,
              aktion: 'zurueckgegeben',
              datum: austrittDatum,
              notiz: 'Zurücknahme bei Austritt',
            });
            haeFreigegeben++;
          } catch (e) { console.error('Häs-Rücknahme fehlgeschlagen:', h.id, e); }
        }
      }
      const updates = {
        austrittsdatum: austrittDatum,
        mitgliedsstatus: 'Passiv',
        archiviert: true,
        archiviert_am: austrittDatum,
        archiviert_grund: 'Ausgetreten',
      };
      await base44.entities.Mitglied.update(mitglied.id, updates);
      setMitglied(p => ({ ...p, ...updates }));
      setShowAustrittModal(false);
      setAustrittDatum('');
      setHaeFreigeben(true);
      setSuccess(haeFreigegeben > 0
        ? `Austritt erfasst. ${haeFreigegeben} Häs zurückgenommen.`
        : 'Austritt erfasst. Alle Daten bleiben erhalten.');
    } catch (e) {
      console.error('Austritt:', e);
      setError('Austritt konnte nicht erfasst werden: ' + e.message);
    }
    setProcessingExit(false);
  };

  const handleTodesfall = async () => {
    if (!todesfallDatum) { setError('Bitte Todesdatum angeben.'); return; }
    setProcessingExit(true);
    try {
      // Häs zurücknehmen falls gewünscht
      let haeFreigegeben = 0;
      if (haeFreigeben) {
        const eigeneHaes = await base44.entities.Haes.filter({ aktueller_besitzer_id: mitglied.id });
        for (const h of eigeneHaes) {
          try {
            await base44.functions.invoke('weiseHaesZuSicher', {
              haes_id: h.id,
              aktion: 'zurueckgegeben',
              datum: todesfallDatum,
              notiz: 'Zurücknahme bei Todesfall',
            });
            haeFreigegeben++;
          } catch (e) { console.error('Häs-Rücknahme fehlgeschlagen:', h.id, e); }
        }
      }
      const updates = {
        todesdatum: todesfallDatum,
        mitgliedsstatus: 'Verstorben',
        archiviert: true,
        archiviert_am: todesfallDatum,
        archiviert_grund: 'Verstorben',
      };
      await base44.entities.Mitglied.update(mitglied.id, updates);
      setMitglied(p => ({ ...p, ...updates }));
      setShowTodesfallModal(false);
      setTodesfallDatum('');
      setHaeFreigeben(true);
      setSuccess(haeFreigegeben > 0
        ? `Todesfall erfasst. ${haeFreigegeben} Häs zurückgenommen.`
        : 'Todesfall erfasst. Alle Daten bleiben erhalten.');
    } catch (e) {
      console.error('Todesfall:', e);
      setError('Todesfall konnte nicht erfasst werden: ' + e.message);
    }
    setProcessingExit(false);
  };

  const handleReaktivieren = async () => {
    try {
      await base44.entities.Mitglied.update(mitglied.id, {
        archiviert: false,
        archiviert_am: null,
        archiviert_grund: null,
      });
      setMitglied(p => ({ ...p, archiviert: false, archiviert_am: null, archiviert_grund: null }));
    } catch (e) {
      console.error('Reaktivieren:', e);
      setError('Reaktivieren fehlgeschlagen.');
    }
  };


  const alter = mitglied.geburtsdatum ? differenceInYears(new Date(), new Date(mitglied.geburtsdatum)) : null;

  const jugendStatus = ['Kleinkind 0-3','Kinder 4-10','Jugendliche 11-14','Jungaktive 15-17'];
  // Ab 18 fuehrt kein Weg automatisch zu 'Aktiv': vollwertig wird man nur mit
  // Antrag (Owner-Regel 12.11.2026). Bis dahin gilt Passiv, damit der Fall sichtbar bleibt.
  const altersStatusVorschlag = alter === null ? null
    : alter < 4 ? 'Kleinkind 0-3'
    : alter < 11 ? 'Kinder 4-10'
    : alter < 15 ? 'Jugendliche 11-14'
    : alter < 18 ? 'Jungaktive 15-17'
    : jugendStatus.includes(mitglied.mitgliedsstatus) ? 'Passiv'
    : null;
  const statusPruefung = altersStatusVorschlag && mitglied.mitgliedsstatus !== altersStatusVorschlag
    && ['Kleinkind 0-3', 'Kinder 4-10', 'Jugendliche 11-14', 'Jungaktive 15-17'].includes(mitglied.mitgliedsstatus);
  const statusAltersWarnung = (() => {
    if (!mitglied.geburtsdatum || !mitglied.mitgliedsstatus || alter === null) return null;
    const s = mitglied.mitgliedsstatus;
    if (s === 'Kleinkind 0-3' && alter > 3) return `Alter ${alter} passt nicht zu „Kleinkind 0–3"`;
    if (s === 'Kinder 4-10' && (alter < 4 || alter > 10)) return `Alter ${alter} passt nicht zu „Kinder 4–10"`;
    if (s === 'Jugendliche 11-14' && (alter < 11 || alter > 14)) return `Alter ${alter} passt nicht zu „Jugendliche 11–14"`;
    if (s === 'Jungaktive 15-17' && (alter < 15 || alter > 17)) return `Alter ${alter} passt nicht zu „Jungaktive 15–17"`;
    if (s === 'Aktiv' && alter < 18) return `Alter ${alter}: Mitglied ist noch nicht 18 Jahre alt`;
    return null;
  })();

  const handleFieldChange = (field, value) => {
    setMitglied(p => {
      const updated = { ...p, [field]: value };
      if (field === 'mitgliedsstatus' && value === 'Verstorben') {
        updated.archiviert = true;
        updated.archiviert_am = new Date().toISOString().split('T')[0];
        updated.archiviert_grund = 'Verstorben';
      }
      return updated;
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-10 h-10 border-[3px] border-border border-t-primary rounded-full animate-spin mb-3" />
        <p className="text-sm text-muted-foreground">Mitglied wird geladen…</p>
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-4 text-center">
        <Lock size={40} className="text-muted-foreground mb-3" />
        <h2 className="text-xl font-bold font-oswald uppercase tracking-wide text-foreground mb-2">Kein Zugriff</h2>
        <p className="text-sm text-muted-foreground mb-4">Du hast keine Berechtigung, dieses Mitgliederprofil zu öffnen.</p>
        <button onClick={() => navigate(-1)} className="px-4 py-2 rounded-lg bg-secondary text-sm text-foreground hover:bg-border transition-colors">
          Zurück
        </button>
      </div>
    );
  }

  return (
    <div {...mitgliedSwipe} className="px-4 lg:px-6 py-6 max-w-3xl mx-auto overflow-x-hidden touch-pan-y">
      <PullToRefreshIndicator pullDistance={pullDistance} refreshing={refreshing} />
      {/* Header */}
      <div className="flex items-center gap-3 mb-6 flex-wrap">
        <button onClick={() => navigate(-1)} className="p-2 rounded-lg hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground">
          <ArrowLeft size={20} />
        </button>
        {navIndex > 0 && (
          <button onClick={() => geheZuMitglied(-1)} title="Vorheriges Mitglied"
            className="p-2 rounded-lg hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground">
            <ChevronLeft size={18} />
          </button>
        )}
        {navIndex >= 0 && navIndex < (navIds?.length || 0) - 1 && (
          <button onClick={() => geheZuMitglied(1)} title="Nächstes Mitglied"
            className="p-2 rounded-lg hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground">
            <ChevronRight size={18} />
          </button>
        )}
        <div className="flex-1">
          <h1 className="text-xl font-bold font-oswald uppercase tracking-wide text-foreground">
            {isNew ? 'Neues Mitglied' : `${mitglied.vorname} ${mitglied.nachname}`}
          </h1>
          {alter !== null && <p className="text-sm text-muted-foreground">{alter} Jahre alt</p>}
          {!isNew && <p className="text-xs text-muted-foreground">{mitglied.mitgliedsnummer ? `#${mitglied.mitgliedsnummer} · ` : ''}{mitglied.user_id ? 'App-Zugang vorhanden' : 'Kein verknüpfter App-Zugang'}{mitglied.familie_id ? ' · Familie zugeordnet' : ''}</p>}
        </div>
        {(admin || istKindVonMir || istGruppenVerantwortlicherVon) && !editing && (
          <button onClick={() => { bearbeitenFlow.current = startFlow('mitglied-bearbeiten'); setEditing(true); }}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-red-700 transition-colors">
            <Edit size={14} /> Bearbeiten
          </button>
        )}
        {(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing && (
          <div className="flex gap-2">
            <button onClick={() => { bearbeitenFlow.current?.abandon(); bearbeitenFlow.current = null; setEditing(false); if (isNew) navigate(-1); }}
              className="p-2 rounded-lg bg-secondary text-muted-foreground hover:text-foreground transition-colors">
              <X size={18} />
            </button>
            <button onClick={handleSave} disabled={saving}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-red-700 transition-colors disabled:opacity-50">
              <Save size={14} /> {saving ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-900/20 border border-red-700/40 text-sm text-red-400 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="shrink-0 ml-2"><AlertCircle size={16} /></button>
        </div>
      )}

      {/* Alters-Warnung */}
      {statusAltersWarnung && (
        <div className="flex items-center gap-2 bg-yellow-900/20 border border-yellow-700/30 rounded-xl px-4 py-3 mb-4">
          <AlertTriangle size={16} className="text-yellow-400 shrink-0" />
          <p className="text-sm text-yellow-400">{statusAltersWarnung}</p>
        </div>
      )}

      {statusPruefung && ['admin', 'vorstand'].includes(user?.role) && <button type="button" className="mb-4 rounded-lg bg-primary px-3 py-2 text-sm text-white"
        onClick={async () => {
          if (!(await confirmDialog(`Status für ${mitglied.vorname} ${mitglied.nachname} auf „${altersStatusVorschlag}“ setzen?`))) return;
          try {
            const res = await base44.functions.invoke('mitgliederBulkSicher', { aktion: 'status_setzen', mitglied_ids: [mitglied.id], mitgliedsstatus: altersStatusVorschlag });
            if (res.data?.ok !== 1) throw new Error(res.data?.results?.[0]?.fehler || 'Statuswechsel fehlgeschlagen');
            setMitglied(prev => ({ ...prev, mitgliedsstatus: altersStatusVorschlag }));
            toast.success('Statuswechsel dokumentiert.');
          } catch (e) { console.error('Statusvorschlag:', e); toast.error('Statuswechsel fehlgeschlagen.'); }
        }}>Vorschlag: {altersStatusVorschlag} übernehmen</button>}
      {/* Avatar */}
      {!isNew && (
        <div className="flex items-center gap-4 mb-4 bg-card border border-border rounded-xl p-5 overflow-hidden">
          <div className="w-16 h-16 rounded-full bg-primary flex items-center justify-center text-white font-bold text-2xl overflow-hidden shrink-0">
            {mitglied.profilbild_url ? (
              <img src={mitglied.profilbild_url} alt="" className="w-full h-full object-cover" />
            ) : (
              `${mitglied.vorname?.[0] || ''}${mitglied.nachname?.[0] || ''}`
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-foreground text-lg">{mitglied.vorname} {mitglied.nachname}</p>
            {alter !== null && <p className="text-sm text-muted-foreground">{alter} Jahre alt</p>}
            {mitglied.mitgliedsnummer && <p className="text-xs text-muted-foreground">Mitglied #{mitglied.mitgliedsnummer}</p>}
            {haes.length > 0 && <p className="text-xs text-muted-foreground">Häs: {haes.map(h => h.haesnummer).filter(Boolean).join(', ')}</p>}
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {mitglied.archiviert && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-900/20 text-yellow-400 border border-yellow-700/30 font-medium flex items-center gap-1">
                  <Archive size={10} /> Archiviert
                </span>
              )}
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_BADGE_COLORS[mitglied.mitgliedsstatus] || 'bg-secondary text-muted-foreground'}`}>
                {mitglied.mitgliedsstatus}
              </span>
              {(mitglied.spartenleiter_haesgruppen_ids || (mitglied.spartenleiter_haesgruppe_id ? [mitglied.spartenleiter_haesgruppe_id] : [])).map(gid => {
                const g = haesgruppen.find(g => g.id === gid);
                return g ? (
                  <span key={gid} className="text-xs px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/40 font-semibold flex items-center gap-1">
                    <Crown size={10} />{' '}
                    {(g.verantwortliche_trainer_ids || []).includes(mitglied.id)
                      ? 'Trainer'
                      : g.typ === 'Tanzgruppe'
                      ? 'Trainer:in'
                      : 'Spartenleiter'}{' '}
                    · {g.name}
                  </span>
                ) : null;
              })}
              {(mitglied.haesgruppen_ids || (mitglied.haesgruppe_id ? [mitglied.haesgruppe_id] : [])).map(gid => {
                const g = haesgruppen.find(g => g.id === gid);
                return g ? <span key={gid} className="text-xs px-2 py-0.5 rounded-full bg-secondary text-muted-foreground flex items-center gap-1"><MapPin size={10} /> {g.name}</span> : null;
              })}
              {mitglied.ort && <span className="text-xs text-muted-foreground">{mitglied.ort}</span>}
              {mitglied.eintrittsdatum && (
                <span className="text-xs text-muted-foreground">seit {format(new Date(mitglied.eintrittsdatum), 'yyyy', { locale: de })}</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      {!isNew && (
        <div data-no-swipe className="flex gap-1.5 overflow-x-auto pb-1 mb-4 scrollbar-hide">
          {[
            { id: 'profil', label: 'Profil' }, { id: 'antrag', label: 'Antrag' },
            { id: 'familie', label: 'Familie' }, { id: 'aktivitaet', label: 'Aktivität' },
            { id: 'arbeitsdienste', label: 'Dienste' }, { id: 'ehrungen', label: 'Ehrungen' },
            ...(admin ? [{ id: 'verlauf', label: 'Verlauf' }] : []),
            ...(['admin', 'vorstand'].includes(user?.role) ? [{ id: 'dokumente', label: 'Dokumente' }] : []),
          ].map(tab => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className={`flex-shrink-0 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab.id ? 'bg-primary text-white shadow-sm' : 'bg-secondary text-muted-foreground hover:text-foreground hover:bg-border'
              }`}>
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'verlauf' && admin && !isNew && <MitgliedVerlauf mitglied={mitglied} />}
      {activeTab === 'dokumente' && ['admin', 'vorstand'].includes(user?.role) && !isNew && <MitgliedDokumente mitglied={mitglied} canDelete />}
      {/* Tab: Antrag */}
      {activeTab === 'antrag' && !isNew && <AntragTab mitglied={mitglied} isAdmin={['admin', 'vorstand'].includes(user?.role)} onOpenDokumente={() => setActiveTab('dokumente')} />}

      {/* Tab: Familie */}
      {activeTab === 'familie' && !isNew && (
        <FamilieTab mitglied={mitglied} isAdmin={admin} onFamilieChanged={(familieId) => setMitglied(p => ({ ...p, familie_id: familieId }))} />
      )}

      {/* Tab: Aktivität */}
      {activeTab === 'aktivitaet' && !isNew && <AktivitaetTab mitgliedId={mitglied.id} />}

      {istKindVonMir && !admin && !isNew && activeTab === 'profil' && !editing && <SelbstpflegeAntrag mitglied={mitglied} />}
      {/* Tab: Arbeitsdienste */}
      {activeTab === 'arbeitsdienste' && !isNew && <ArbeitsdiensteMitgliedTab mitgliedId={mitglied.id} />}

      {/* Tab: Ehrungen */}
      {activeTab === 'ehrungen' && !isNew && <EhrungsStatus mitglied={mitglied} />}

      {/* Tab: Profil */}
      {(activeTab === 'profil' || isNew) && (
      <div>

      {/* Persönliche Daten */}
      <div className="bg-card border border-border rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2 font-oswald uppercase tracking-wide"><User size={16} className="text-primary" /> Persönliche Daten</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Vorname" field="vorname" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
          <Field label="Nachname" field="nachname" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
          <Field label="Geburtsdatum" field="geburtsdatum" type="date" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
          <Field label="Mitgliedsstatus" field="mitgliedsstatus" options={getVerfuegbareStatus(mitglied.geburtsdatum)} editing={admin && editing} mitglied={mitglied} onChange={handleFieldChange} />
          {editing && (
            <>
              <Field label="E-Mail" field="email" type="email" editing={(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing} mitglied={mitglied} onChange={handleFieldChange} />
              <Field label="Telefon" field="telefon" editing={(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing} mitglied={mitglied} onChange={handleFieldChange} />
            </>
          )}
          <Field label="Eintrittsdatum" field="eintrittsdatum" type="date" editing={admin && editing} mitglied={mitglied} onChange={handleFieldChange} />
          <Field label="Austrittsdatum" field="austrittsdatum" type="date" editing={admin && editing} mitglied={mitglied} onChange={handleFieldChange} />
          <Field label="Hochzeitstag" field="hochzeitstag" type="date" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
          {(mitglied.mitgliedsstatus === 'Verstorben' || mitglied.todesdatum) && (
            <Field label="Todesdatum" field="todesdatum" type="date" editing={admin && editing} mitglied={mitglied} onChange={handleFieldChange} />
          )}
          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Gruppen / Sparten</label>
            {admin && editing ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {(mitglied.haesgruppen_ids || (mitglied.haesgruppe_id ? [mitglied.haesgruppe_id] : [])).map(gid => {
                    const g = haesgruppen.find(g => g.id === gid);
                    return g ? (
                      <span key={gid} className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/20 text-primary text-xs font-medium">
                        {g.name}
                        <button type="button" onClick={() => {
                          const aktuell = mitglied.haesgruppen_ids || (mitglied.haesgruppe_id ? [mitglied.haesgruppe_id] : []);
                          handleFieldChange('haesgruppen_ids', aktuell.filter(id => id !== gid));
                        }} className="hover:text-red-400 transition-colors ml-0.5"><X size={10} /></button>
                      </span>
                    ) : null;
                  })}
                </div>
                <MobileSelect value="" placeholder="+ Gruppe hinzufügen…"
                  onChange={v => {
                    if (!v) return;
                    const aktuell = mitglied.haesgruppen_ids || (mitglied.haesgruppe_id ? [mitglied.haesgruppe_id] : []);
                    if (!aktuell.includes(v)) handleFieldChange('haesgruppen_ids', [...aktuell, v]);
                  }}
                  options={haesgruppen
                    .filter(g => !(mitglied.haesgruppen_ids || [mitglied.haesgruppe_id]).includes(g.id))
                    .map(g => ({ label: `${g.name} ${g.typ && g.typ !== 'Häsgruppe' ? `(${g.typ})` : ''}`, value: g.id }))}
                />
              </div>
            ) : (
              <p className="text-sm text-foreground py-1">
                {(mitglied.haesgruppen_ids || (mitglied.haesgruppe_id ? [mitglied.haesgruppe_id] : []))
                  .map(gid => haesgruppen.find(g => g.id === gid)?.name).filter(Boolean).join(', ') || '–'}
              </p>
            )}
          </div>
          <div>
            <label className="text-xs text-muted-foreground font-medium block mb-1">Umzüge vor Digitalisierung</label>
            {admin && editing ? (
              <input type="number" min="0" value={mitglied.umzuege_vor_digitalisierung || 0}
                onChange={e => handleFieldChange('umzuege_vor_digitalisierung', parseInt(e.target.value) || 0)}
                className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary transition-colors" />
            ) : (
              <p className="text-sm text-foreground py-1">{mitglied.umzuege_vor_digitalisierung || 0} Umzüge (historisch)</p>
            )}
            {admin && editing && <p className="text-xs text-muted-foreground mt-1">Anzahl Erwachsenen-Umzüge vor Einführung dieser App</p>}
          </div>
        </div>
      </div>

      {/* Kontakt */}
      {!isNew && !editing && (
        <div className="bg-card border border-border rounded-xl p-5 mb-4">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2 font-oswald uppercase tracking-wide"><Phone size={16} className="text-primary" /> Kontakt</h2>
          <div className="flex flex-col gap-2">
            {mitglied.email && (
              <a href={`mailto:${mitglied.email}`} className="flex items-center gap-3 px-4 py-3 rounded-lg bg-secondary/50 border border-border hover:border-primary/50 hover:bg-primary/10 transition-all">
                <Mail size={18} className="text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-muted-foreground">E-Mail</p>
                  <p className="text-sm font-medium text-foreground truncate">{mitglied.email}</p>
                </div>
                <ChevronRight size={16} className="text-muted-foreground shrink-0" />
              </a>
            )}
            {mitglied.telefon && (
              <>
                <a href={`tel:${mitglied.telefon}`} className="flex items-center gap-3 px-4 py-3 rounded-lg bg-secondary/50 border border-border hover:border-primary/50 hover:bg-primary/10 transition-all">
                  <Phone size={18} className="text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-muted-foreground">Telefon</p>
                    <p className="text-sm font-medium text-foreground truncate">{mitglied.telefon}</p>
                  </div>
                  <ChevronRight size={16} className="text-muted-foreground shrink-0" />
                </a>
                {(() => {
                  const waLink = getWhatsAppLink(mitglied.telefon);
                  return waLink ? (
                    <a href={waLink} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-3 px-4 py-3 rounded-lg bg-green-900/20 border border-green-700/30 hover:border-green-700/50 hover:bg-green-900/30 transition-all">
                      <MessageCircle size={18} className="text-green-400 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-green-400">WhatsApp</p>
                        <p className="text-sm font-medium text-green-400">Direktnachricht</p>
                      </div>
                      <ChevronRight size={16} className="text-green-400 shrink-0" />
                    </a>
                  ) : null;
                })()}
              </>
            )}
            {!mitglied.email && !mitglied.telefon && <p className="text-sm text-muted-foreground text-center py-4">Keine Kontaktdaten hinterlegt</p>}
          </div>
        </div>
      )}

      {/* Adresse */}
      <div className="bg-card border border-border rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2 font-oswald uppercase tracking-wide"><MapPin size={16} className="text-primary" /> Adresse</h2>
        {(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing ? (
          <div className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground font-medium block mb-1">Adresse suchen</label>
              <AdresseAutocomplete value="" onChange={(val, addr) => {
                if (addr) {
                  const strasse = [addr.road, addr.house_number].filter(Boolean).join(' ');
                  handleFieldChange('strasse', strasse || mitglied.strasse);
                  handleFieldChange('plz', addr.postcode || mitglied.plz);
                  handleFieldChange('ort', addr.city || addr.town || addr.village || mitglied.ort);
                }
              }} />
            </div>
            <Field label="Straße" field="strasse" editing={(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing} mitglied={mitglied} onChange={handleFieldChange} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="PLZ" field="plz" editing={(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing} mitglied={mitglied} onChange={handleFieldChange} />
              <Field label="Ort" field="ort" editing={(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing} mitglied={mitglied} onChange={handleFieldChange} />
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            {mitglied.strasse && <p className="text-sm text-foreground">{mitglied.strasse}</p>}
            {(mitglied.plz || mitglied.ort) && <p className="text-sm text-foreground">{[mitglied.plz, mitglied.ort].filter(Boolean).join(' ')}</p>}
            {!mitglied.strasse && !mitglied.ort && <p className="text-sm text-muted-foreground">–</p>}
            {mitglied.strasse && (
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([mitglied.strasse, mitglied.plz, mitglied.ort].filter(Boolean).join(' '))}`}
                target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary hover:text-primary/70 transition-colors mt-1">
                <MapPin size={11} /> Navigation öffnen
              </a>
            )}
          </div>
        )}
      </div>

      {/* Notfallkontakt */}
      <div className="bg-card border border-border rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2 font-oswald uppercase tracking-wide"><AlertTriangle size={16} className="text-red-400" /> Notfallkontakt</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Name" field="notfallkontakt_name" editing={(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing} mitglied={mitglied} onChange={handleFieldChange} />
          <div>
            <Field label="Telefon" field="notfallkontakt_telefon" editing={(admin || istKindVonMir || istGruppenVerantwortlicherVon) && editing} mitglied={mitglied} onChange={handleFieldChange} />
            {!editing && mitglied.notfallkontakt_telefon && (
              <a href={`tel:${mitglied.notfallkontakt_telefon}`} className="inline-flex items-center gap-1 mt-1 text-xs text-primary hover:text-primary/70 transition-colors">
                <Phone size={11} /> Anrufen
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Notizen */}
      <div className="bg-card border border-border rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-foreground mb-4 font-oswald uppercase tracking-wide">Notizen</h2>
        {admin && editing ? (
          <textarea value={mitglied.notizen || ''} onChange={e => setMitglied(p => ({ ...p, notizen: e.target.value }))} rows={4}
            className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary resize-none transition-colors" />
        ) : (
          <p className="text-sm text-foreground whitespace-pre-wrap">{mitglied.notizen || 'Keine Notizen'}</p>
        )}
      </div>

      {/* Bankverbindung */}
      {kannBank && (
        <div className="bg-card border border-border rounded-xl p-5 mb-4">
          <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2 font-oswald uppercase tracking-wide"><CreditCard size={16} className="text-primary" /> Bankverbindung (SEPA)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Kontoinhaber" field="kontoinhaber" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
            <Field label="Bank" field="bankname" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
            <div className="sm:col-span-2"><Field label="IBAN" field="iban" editing={editing} mitglied={mitglied} onChange={handleFieldChange} /></div>
            <Field label="Mandatnummer" field="sepa_mandatnummer" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
            <Field label="Mandatdatum" field="sepa_mandatdatum" type="date" editing={editing} mitglied={mitglied} onChange={handleFieldChange} />
          </div>
        </div>
      )}

      {/* Häs */}
      {!isNew && (
        <div className="bg-card border border-border rounded-xl p-5 mb-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-foreground flex items-center gap-2 font-oswald uppercase tracking-wide"><Shirt size={16} className="text-primary" /> Häs ({haes.length})</h2>
            {admin && (
              <button onClick={() => setShowHaesModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-medium hover:bg-red-700 transition-colors">
                <Plus size={13} /> Zuweisen
              </button>
            )}
          </div>
          {haes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Noch kein Häs zugewiesen</p>
          ) : (
            haes.map(h => {
              const inhalt = (
                <>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">Nr. {h.haesnummer}</p>
                    <p className="text-xs text-muted-foreground">{h.bezeichnung}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${HAES_STATUS_COLORS[h.status] || 'bg-secondary text-muted-foreground'}`}>{h.status}</span>
                    {admin && <ChevronRight size={14} className="text-muted-foreground" />}
                  </div>
                </>
              );
              // Häs-Detail nur für Vorstand, Stellv. Vorstand und Admin aufrufbar
              return admin
                ? <Link key={h.id} to={`/haes/${h.id}`} className="flex items-center justify-between py-2 border-b border-border last:border-0 hover:opacity-75 transition-opacity gap-2 min-w-0">{inhalt}</Link>
                : <div key={h.id} className="flex items-center justify-between py-2 border-b border-border last:border-0 gap-2 min-w-0">{inhalt}</div>;
            })
          )}
        </div>
      )}

      {/* App-Zugang & Rolle */}
      {admin && !isNew && (
        <div className="bg-card border border-border rounded-xl p-5 mb-4">
          <h2 className="font-semibold text-foreground mb-1 flex items-center gap-2 font-oswald uppercase tracking-wide"><Shield size={16} className="text-primary" /> App-Zugang & Rolle</h2>
          <p className="text-xs text-muted-foreground mb-4">Rolle jetzt festlegen – wird beim ersten Login automatisch übernommen.</p>

          {linkedUser && (
            <div className="flex items-center gap-3 p-3 rounded-lg bg-secondary/50 mb-4 flex-wrap overflow-hidden">
              <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-sm shrink-0">
                {linkedUser.full_name?.[0] || '?'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{linkedUser.full_name}</p>
                <p className="text-xs text-muted-foreground truncate">{linkedUser.email}</p>
              </div>
              <span className="text-xs px-2 py-0.5 rounded-full bg-green-900/20 text-green-400 border border-green-700/30 font-medium shrink-0">Aktiv</span>
            </div>
          )}

          {linkedUser && (
            <button
              onClick={() => setShowNeuEinladen(true)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-secondary text-foreground text-sm font-medium hover:bg-primary hover:text-foreground transition-colors mb-4"
            >
              <Send size={14} /> Mitglied neu einladen
            </button>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
            {ROLE_TILES.map(rolle => {
              const Icon = rolle.icon;
              const currentRole = linkedUser ? (linkedUser.role || 'mitglied') : (mitglied.app_rolle || 'mitglied');
              const isSelected = currentRole === rolle.value;
              return (
                <button key={rolle.value} onClick={() => handleAppRolleChange(rolle.value)} disabled={roleSaving}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-left transition-all disabled:opacity-50 overflow-hidden ${
                    isSelected ? 'bg-primary/10 border-primary' : 'bg-secondary/40 border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
                  }`}>
                  <Icon size={16} className="shrink-0" />
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold truncate ${isSelected ? 'text-primary' : ''}`}>{rolle.label}</p>
                    <p className="text-[10px] text-muted-foreground truncate">{rolle.desc}</p>
                  </div>
                  {isSelected && <div className="ml-auto w-2 h-2 rounded-full bg-primary shrink-0" />}
                </button>
              );
            })}
          </div>

          {(zeigeSplatSektion || linkedUser?.role === 'spartenleiter') && (
            <div className="mb-3">
              <label className="text-xs text-muted-foreground font-medium block mb-1">Zuständige Gruppen (Spartenleiter/Trainer:in)</label>
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {(mitglied.spartenleiter_haesgruppen_ids || (mitglied.spartenleiter_haesgruppe_id ? [mitglied.spartenleiter_haesgruppe_id] : [])).map(gid => {
                    const g = haesgruppen.find(g => g.id === gid);
                    return g ? (
                      <span key={gid} className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/20 text-primary text-xs font-medium">
                        {g.name}
                        <button type="button" onClick={async () => {
                          const aktuell = mitglied.spartenleiter_haesgruppen_ids || (mitglied.spartenleiter_haesgruppe_id ? [mitglied.spartenleiter_haesgruppe_id] : []);
                          const aktuelleGruppenV = g?.verantwortliche_ids?.length ? g.verantwortliche_ids : (g?.verantwortlicher_id ? [g.verantwortlicher_id] : []);
                          handleFieldChange('spartenleiter_haesgruppen_ids', aktuell.filter(id => id !== gid));
                          try {
                            // Zentraler Sync: entfernt ihn auch aus gruppe.verantwortliche_ids,
                            // aktualisiert app_rolle und Login-Rolle (falls letzte Gruppe)
                            await syncVerantwortliche({
                              gruppeId: gid,
                              alteIds: aktuelleGruppenV,
                              neueIds: aktuelleGruppenV.filter(id => id !== mitglied.id),
                              mitglieder: [mitglied],
                            });
                          } catch (e) {
                            console.error('Spartenleiter-Gruppe entfernen:', e);
                            setError('Gruppe konnte nicht entfernt werden.');
                          }
                        }} className="hover:text-red-400 transition-colors ml-0.5"><X size={10} /></button>
                      </span>
                    ) : null;
                  })}
                </div>
                <MobileSelect value="" placeholder="+ Gruppe hinzufügen…"
                  onChange={async (gruppeId) => {
                  if (!gruppeId) return;
                  const aktuell = mitglied.spartenleiter_haesgruppen_ids || (mitglied.spartenleiter_haesgruppe_id ? [mitglied.spartenleiter_haesgruppe_id] : []);
                  if (aktuell.includes(gruppeId)) return;
                  handleFieldChange('spartenleiter_haesgruppen_ids', [...aktuell, gruppeId]);
                  try {
                    // Zentraler Sync: Gruppe + Mitglieds-Rechte + Login-Rolle
                    const gruppeData = await base44.entities.Haesgruppe.filter({ id: gruppeId });
                    const gruppe = gruppeData[0];
                    const aktuelleV = gruppe?.verantwortliche_ids?.length ? gruppe.verantwortliche_ids : (gruppe?.verantwortlicher_id ? [gruppe.verantwortlicher_id] : []);
                    await syncVerantwortliche({
                      gruppeId,
                      alteIds: aktuelleV,
                      neueIds: aktuelleV.includes(mitglied.id) ? aktuelleV : [...aktuelleV, mitglied.id],
                      mitglieder: [mitglied],
                    });
                  } catch (e) {
                    console.error('Spartenleiter-Gruppe aktualisieren:', e);
                    setError('Gruppe konnte nicht zugewiesen werden.');
                  }
                }}
                  options={haesgruppen
                    .filter(g => !(mitglied.spartenleiter_haesgruppen_ids || (mitglied.spartenleiter_haesgruppe_id ? [mitglied.spartenleiter_haesgruppe_id] : [])).includes(g.id))
                    .map(g => ({ label: g.name, value: g.id }))}
                />
              </div>

              <label className="flex items-start gap-2 mt-3 cursor-pointer select-none">
                <input type="checkbox" checked={!!mitglied.ist_trainer}
                  onChange={async (e) => {
                    const wert = e.target.checked;
                    handleFieldChange('ist_trainer', wert);
                    try {
                      await base44.entities.Mitglied.update(mitglied.id, { ist_trainer: wert });
                    } catch (err) {
                      console.error('Trainer-Kennzeichen:', err);
                      handleFieldChange('ist_trainer', !wert);
                      setError('Trainer-Kennzeichen konnte nicht gespeichert werden.');
                    }
                  }}
                  className="mt-0.5 w-4 h-4 shrink-0 accent-[#EA2525]" />
                <span className="text-xs text-muted-foreground">
                  <span className="text-foreground font-medium">Nur Trainer:in</span> – arbeitet in ihrer Gruppe, gehört aber nicht zum Ausschuss (keine Sitzungs-Anwesenheit, zählt nicht im Quorum).
                </span>
              </label>

              {/* Spartenleiter-Historie (Amtszeiten) */}
              {splatHistorie.length > 0 && (
                <div className="mt-3 pt-3 border-t border-border">
                  <label className="text-[10px] text-muted-foreground font-medium uppercase tracking-wide">Amtszeiten (Spartenleiter/Trainer:in)</label>
                  <div className="space-y-1 mt-1.5">
                    {splatHistorie.map(h => {
                      const aktiv = !h.bis_datum;
                      return (
                        <div key={h.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className={aktiv ? 'text-primary font-semibold' : 'text-muted-foreground'}>
                            {h.haesgruppe_name || 'Gruppe'}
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
          )}

          {roleSaving && (
            <div className="flex items-center gap-2 mb-3 text-xs text-muted-foreground">
              <div className="w-3 h-3 border-2 border-border border-t-primary rounded-full animate-spin" />
              Wird gespeichert…
            </div>
          )}

          {!linkedUser && (
            <div className="border-t border-border pt-3 space-y-2">
              {mitglied.einladung_gesendet_am && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-yellow-900/20 border border-yellow-700/30">
                  <Mail size={14} className="text-yellow-400 shrink-0" />
                  <p className="text-xs text-yellow-400">
                    Einladung gesendet am {format(new Date(mitglied.einladung_gesendet_am), 'dd.MM.yyyy', { locale: de })} – noch nicht angemeldet
                  </p>
                </div>
              )}
              {mitglied.email ? (
                <button onClick={handleInvite} disabled={inviting || inviteSent}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-medium hover:bg-red-700 transition-colors disabled:opacity-60 w-full justify-center">
                  <Send size={14} />
                  {inviteSent ? <><Check size={14} /> Einladung gesendet!</> : inviting ? 'Sende…' : mitglied.einladung_gesendet_am ? 'Einladung erneut senden' : `Einladung senden an ${mitglied.email}`}
                </button>
              ) : (
                <p className="text-xs text-muted-foreground">Ohne E-Mail geht keine Mail-Einladung – nutze unten den WhatsApp-Weg.</p>
              )}
              {waEinladungsLink({
                telefon: mitglied.telefon,
                vorname: mitglied.vorname,
                email: mitglied.email,
              }) && (
                <a
                  href={waEinladungsLink({ telefon: mitglied.telefon, vorname: mitglied.vorname, email: mitglied.email })}
                  target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 text-[#25D366] text-sm font-medium hover:bg-[#25D366]/25 transition-colors w-full justify-center"
                >
                  <MessageCircle size={14} /> Einladung per WhatsApp an {mitglied.telefon}
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {/* Erfolgsmeldung */}
      {success && (
        <div className="flex items-center justify-between p-3 rounded-lg bg-green-900/20 border border-green-700/30 mb-4">
          <div className="flex items-center gap-2">
            <Check size={16} className="text-green-400" />
            <p className="text-sm text-green-400">{success}</p>
          </div>
          <button onClick={() => setSuccess(null)} className="text-green-400 hover:text-foreground"><X size={14} /></button>
        </div>
      )}

      {/* Austritt & Todesfall Verwaltung */}
      {admin && !isNew && (
        <div className="bg-card border border-border rounded-xl p-5 mt-4">
          <h2 className="font-oswald uppercase tracking-wide text-foreground mb-4 flex items-center gap-2">
            <Shield size={16} className="text-primary" /> Mitgliedschaft verwalten
          </h2>

          {/* Status-Badge wenn archiviert/verstorben */}
          {mitglied.archiviert && (
            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg mb-4 border ${
              mitglied.mitgliedsstatus === 'Verstorben'
                ? 'bg-red-900/20 border-red-700/30'
                : 'bg-yellow-900/20 border-yellow-700/30'
            }`}>
              {mitglied.mitgliedsstatus === 'Verstorben'
                ? <Heart size={14} className="text-red-400 shrink-0" />
                : <Archive size={14} className="text-yellow-400 shrink-0" />
              }
              <div>
                <p className={`text-xs font-medium ${
                  mitglied.mitgliedsstatus === 'Verstorben' ? 'text-red-400' : 'text-yellow-400'
                }`}>
                  {mitglied.mitgliedsstatus === 'Verstorben' ? 'Verstorben' : 'Archiviert'}
                  {mitglied.archiviert_am ? ` am ${format(new Date(mitglied.archiviert_am), 'dd.MM.yyyy', { locale: de })}` : ''}
                </p>
                {mitglied.archiviert_grund && <p className="text-xs text-muted-foreground">Grund: {mitglied.archiviert_grund}</p>}
                {mitglied.austrittsdatum && mitglied.mitgliedsstatus !== 'Verstorben' && (
                  <p className="text-xs text-muted-foreground">Austritt: {format(new Date(mitglied.austrittsdatum), 'dd.MM.yyyy', { locale: de })}</p>
                )}
                {mitglied.todesdatum && (
                  <p className="text-xs text-muted-foreground">Verstorben am: {format(new Date(mitglied.todesdatum), 'dd.MM.yyyy', { locale: de })}</p>
                )}
              </div>
              <button onClick={handleReaktivieren} className="ml-auto flex items-center gap-1 text-xs text-green-400 hover:text-green-300 transition-colors">
                <RotateCcw size={12} /> Reaktivieren
              </button>
            </div>
          )}

          {/* Info-Text */}
          {!mitglied.archiviert && (
            <p className="text-xs text-muted-foreground mb-4">
              Bei Austritt oder Todesfall werden alle Daten erhalten. Das Mitglied wird archiviert und der Status geändert.
              Zugewiesene Häs können zurückgenommen werden.
            </p>
          )}

          {/* Buttons */}
          {!mitglied.archiviert && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                onClick={() => { setShowAustrittModal(true); setAustrittDatum(''); setHaeFreigeben(true); }}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-secondary border border-border text-sm font-medium text-yellow-400 hover:border-yellow-700/50 hover:bg-yellow-900/10 transition-all"
              >
                <LogOut size={16} /> Austritt erfassen
              </button>
              <button
                onClick={() => { setShowTodesfallModal(true); setTodesfallDatum(''); setHaeFreigeben(false); }}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-secondary border border-border text-sm font-medium text-red-400 hover:border-red-700/50 hover:bg-red-900/10 transition-all"
              >
                <Heart size={16} /> Todesfall erfassen
              </button>
            </div>
          )}
        </div>
      )}

      {/* Austritt Modal */}
      {showAustrittModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowAustrittModal(false)}>
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-oswald uppercase tracking-wide text-lg text-foreground flex items-center gap-2">
                <LogOut size={18} className="text-yellow-400" /> Austritt erfassen
              </h2>
              <button onClick={() => setShowAustrittModal(false)} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div className="bg-yellow-900/10 border border-yellow-700/20 rounded-lg p-3 flex items-start gap-2">
                <AlertTriangle size={16} className="text-yellow-400 shrink-0 mt-0.5" />
                <div className="text-xs text-yellow-400">
                  <p className="font-medium">Alle Daten bleiben erhalten!</p>
                  <p className="mt-1 text-muted-foreground">Das Mitglied wird archiviert und als "Passiv" markiert. Historie (Häs, Dienste, Bestellungen) bleibt vollständig einsehbar.</p>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">Austrittsdatum</label>
                <DateSelect value={austrittDatum} onChange={e => setAustrittDatum(e.target.value)} required
                  className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />
              </div>
              <div className="flex items-center gap-3 p-3 rounded-lg bg-secondary/50 border border-border">
                <input type="checkbox" id="haeFreiAustritt" checked={haeFreigeben} onChange={e => setHaeFreigeben(e.target.checked)}
                  className="w-4 h-4 rounded accent-primary" />
                <label htmlFor="haeFreiAustritt" className="text-xs text-foreground flex-1 cursor-pointer">
                  Zugewiesene Häs zurücknehmen (an den Häs-Bestand zurückgeben)
                </label>
              </div>
              <div className="flex gap-2 pt-2">
                <button onClick={() => setShowAustrittModal(false)}
                  className="flex-1 py-2.5 rounded-lg bg-secondary text-muted-foreground hover:text-foreground text-sm font-medium transition-colors">
                  Abbrechen
                </button>
                <button onClick={handleAustritt} disabled={!austrittDatum || processingExit}
                  className="flex-1 py-2.5 rounded-lg bg-yellow-700 text-white text-sm font-medium hover:bg-yellow-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-colors">
                  {processingExit ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Wird erfasst...</> : <><Check size={14} /> Austritt bestätigen</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Todesfall Modal */}
      {showTodesfallModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowTodesfallModal(false)}>
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-oswald uppercase tracking-wide text-lg text-foreground flex items-center gap-2">
                <Heart size={18} className="text-red-400" /> Todesfall erfassen
              </h2>
              <button onClick={() => setShowTodesfallModal(false)} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div className="bg-red-900/10 border border-red-700/20 rounded-lg p-3 flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" />
                <div className="text-xs text-red-400">
                  <p className="font-medium">Alle Daten bleiben erhalten!</p>
                  <p className="mt-1 text-muted-foreground">Das Mitglied wird als "Verstorben" markiert und archiviert. Die Häs bleiben im Besitz der Familie. Die komplette Historie bleibt erhalten und das System zeigt, wo sich jedes Häs befindet.</p>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">Todesdatum</label>
                <DateSelect value={todesfallDatum} onChange={e => setTodesfallDatum(e.target.value)} required
                  className="w-full px-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary" />
              </div>
              <div className="flex items-center gap-3 p-3 rounded-lg bg-secondary/50 border border-border">
                <input type="checkbox" id="haeFreiTod" checked={haeFreigeben} onChange={e => setHaeFreigeben(e.target.checked)}
                  className="w-4 h-4 rounded accent-primary" />
                <label htmlFor="haeFreiTod" className="text-xs text-foreground flex-1 cursor-pointer">
                  <span className="font-medium text-red-400">Achtung:</span> Häs aus dem Familienbesitz zurücknehmen. Nur wenn die Familie das Häs bereits zurückgegeben hat!
                </label>
              </div>
              <div className="flex gap-2 pt-2">
                <button onClick={() => setShowTodesfallModal(false)}
                  className="flex-1 py-2.5 rounded-lg bg-secondary text-muted-foreground hover:text-foreground text-sm font-medium transition-colors">
                  Abbrechen
                </button>
                <button onClick={handleTodesfall} disabled={!todesfallDatum || processingExit}
                  className="flex-1 py-2.5 rounded-lg bg-red-800 text-white text-sm font-medium hover:bg-red-900 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-colors">
                  {processingExit ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Wird erfasst...</> : <><Check size={14} /> Todesfall bestätigen</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      </div>
      )}

      {/* Neu einladen Modal */}
      {showNeuEinladen && !isNew && mitglied?.id && (
        <NeuEinladenModal
          mitglied={mitglied}
          onClose={() => setShowNeuEinladen(false)}
          onSuccess={(res) => {
            if (res?.email) setMitglied(p => ({ ...p, email: res.email, einladung_gesendet_am: res.einladung_gesendet_am }));
          }}
        />
      )}

      {/* Häs Zuweisungs-Modal */}
      {showHaesModal && !isNew && (
        <BottomModal onClose={() => { setShowHaesModal(false); setHaessuche(''); setHaesError(null); }} cardClass="bg-card border border-border rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-foreground">Häs zuweisen</h3>
              <button onClick={() => { setShowHaesModal(false); setHaessuche(''); setHaesError(null); }} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground"><X size={16} /></button>
            </div>
            {haesError && (
              <div className="mb-3 p-2 rounded-lg bg-red-900/20 border border-red-700/30 text-xs text-red-400 flex items-center gap-2">
                <AlertCircle size={14} /> {haesError}
              </div>
            )}
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground mb-1">Freie Häs werden zuerst angezeigt.</p>
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input type="text" placeholder="Häs-Nummer oder Bezeichnung…" value={haessuche} onChange={e => setHaessuche(e.target.value)} autoFocus
                  className="w-full pl-8 pr-3 py-2.5 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors" />
              </div>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {[...allHaes]
                  .filter(h => !haes.some(m => m.id === h.id) &&
                    (haessuche === '' || h.haesnummer.toLowerCase().includes(haessuche.toLowerCase()) || (h.bezeichnung || '').toLowerCase().includes(haessuche.toLowerCase())))
                  .sort((a, b) => {
                    const order = { 'Aktiv': 0, 'Verliehen': 1, 'Passiv': 2, 'Stillgelegt': 3 };
                    return (order[a.status] ?? 5) - (order[b.status] ?? 5);
                  })
                  .slice(0, 30)
                  .map(h => (
                    <button key={h.id} onClick={async () => {
                      setAssigningHaes(true); setHaesError(null);
                      try {
                        await base44.functions.invoke('weiseHaesZuSicher', { haes_id: h.id, mitglied_id: mitglied.id, aktion: 'verliehen' });
                        setShowHaesModal(false); setHaessuche(''); loadMitglied();
                      } catch (e) {
                        console.error('Häs-Zuweisung fehlgeschlagen:', e);
                        setHaesError('Häs konnte nicht zugewiesen werden: ' + (e?.response?.data?.error || e.message));
                      }
                      setAssigningHaes(false);
                    }} disabled={assigningHaes}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-secondary border border-border text-left transition-colors disabled:opacity-50">
                      <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-xs shrink-0">{h.haesnummer[0]}</div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">#{h.haesnummer}</p>
                        {h.bezeichnung && <p className="text-xs text-muted-foreground truncate">{h.bezeichnung}</p>}
                      </div>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${HAES_STATUS_COLORS[h.status] || 'bg-secondary text-muted-foreground'}`}>{h.status}</span>
                    </button>
                  ))}
                {allHaes.filter(h => !haes.some(m => m.id === h.id) &&
                  (haessuche === '' || h.haesnummer.toLowerCase().includes(haessuche.toLowerCase()) || (h.bezeichnung || '').toLowerCase().includes(haessuche.toLowerCase()))).length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-4">Keine verfügbaren Häs gefunden</p>
                )}
              </div>
            </div>
          </BottomModal>
      )}
    </div>
  );
}