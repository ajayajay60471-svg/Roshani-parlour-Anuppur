import { FormEvent, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  MessageCircle,
  Printer,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  addDaysIso,
  buildDay0WhatsappText,
  buildReminderWhatsappText,
  CLINIC_CONFIG,
  daysUntil,
  formatShortDate,
  getTodayIso,
  type AutomationConfig,
  type Language,
  type PatientVisit,
} from '../data/dentalData';

interface CompounderDeskProps {
  lang: Language;
  visits: PatientVisit[];
  settings: AutomationConfig;
  doctorOnlineCount: number;
  onCreateVisit: (
    payload: Partial<PatientVisit> & { patientName: string; phone: string }
  ) => Promise<PatientVisit>;
  onUpdateVisit: (
    id: string,
    payload: Partial<PatientVisit>
  ) => Promise<{ visit: PatientVisit }>;
  onDeleteVisit: (id: string) => Promise<void>;
}

type CounterTab = 'ready_from_doc' | 'due_soon' | 'all_patients';

const COMPLAINT_CHIPS = [
  'Dental Consultation & Checkup',
  'Toothache / Sensitivity',
  'RCT Follow-Up Sitting',
  'Crown / Cap Fitting',
  'Ultrasonic Scaling & Cleaning',
];

export function CompounderDesk({
  lang,
  visits,
  settings,
  doctorOnlineCount,
  onCreateVisit,
  onUpdateVisit,
  onDeleteVisit,
}: CompounderDeskProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [ageGender, setAgeGender] = useState('');
  const [complaint, setComplaint] = useState('Dental Consultation & Checkup');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [sentNotice, setSentNotice] = useState('');

  const [activeTab, setActiveTab] = useState<CounterTab>('ready_from_doc');
  const [search, setSearch] = useState('');
  const [printVisit, setPrintVisit] = useState<PatientVisit | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const printRef = useRef<HTMLDivElement | null>(null);
  const todayIso = getTodayIso();

  const nextToken = useMemo(() => {
    const maxNum = visits.reduce((max, v) => {
      const m = parseInt(String(v.tokenNo || '').replace(/\D/g, ''), 10);
      return Number.isFinite(m) && m > max ? m : max;
    }, 106);
    return `RX-${maxNum + 1}`;
  }, [visits]);

  const waitingVisits = useMemo(
    () => visits.filter((v) => v.status === 'waiting'),
    [visits]
  );

  const dueSoonVisits = useMemo(
    () =>
      visits.filter(
        (v) =>
          v.status === 'active' &&
          Boolean(v.followUpDate) &&
          daysUntil(v.followUpDate) <= 3 &&
          !v.reminderSent
      ),
    [visits]
  );

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visits.filter((v) => {
      if (v.status === 'waiting') return false;
      if (activeTab === 'ready_from_doc') {
        if (v.visitDate !== todayIso) return false;
      } else if (activeTab === 'due_soon') {
        if (
          v.status !== 'active' ||
          !v.followUpDate ||
          daysUntil(v.followUpDate) > 3
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        v.patientName.toLowerCase().includes(q) ||
        v.phone.includes(q) ||
        v.tokenNo.toLowerCase().includes(q) ||
        v.diagnosis.toLowerCase().includes(q)
      );
    });
  }, [visits, activeTab, search, todayIso]);

  const handleCheckInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSentNotice('');

    if (name.trim().length < 2) {
      setFormError(
        lang === 'hi'
          ? 'कृपया मरीज़ का नाम दर्ज करें।'
          : 'Please enter the patient name.'
      );
      return;
    }

    const cleanDigits = phone.replace(/\D/g, '');
    if (cleanDigits.length !== 10) {
      setFormError(
        lang === 'hi'
          ? 'कृपया 10 अंकों का WhatsApp मोबाइल नंबर दर्ज करें।'
          : 'Please enter a valid 10-digit WhatsApp number.'
      );
      return;
    }

    try {
      setSubmitting(true);
      const created = await onCreateVisit({
        tokenNo: nextToken,
        patientName: name.trim(),
        phone: cleanDigits,
        ageGender: ageGender.trim() || 'Adult',
        diagnosis: complaint.trim() || 'Dental Consultation & Checkup',
        visitDate: todayIso,
        followUpDate: addDaysIso(todayIso, 11),
        followUpReason: 'Follow-Up Review',
        prescriptions: [],
        notes: '',
        day0Sent: false,
        reminderSent: false,
        status: 'waiting',
      });

      setName('');
      setPhone('');
      setAgeGender('');
      setComplaint('Dental Consultation & Checkup');
      setSentNotice(
        lang === 'hi'
          ? `${created.tokenNo} (${created.patientName}) सीधे डॉक्टर के टैबलेट पर भेज दिया गया है।`
          : `${created.tokenNo} (${created.patientName}) sent live to Doctor's Tablet!`
      );
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to check in patient.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReQueueReturning = async (v: PatientVisit) => {
    setFormError('');
    setSentNotice('');
    try {
      const created = await onCreateVisit({
        tokenNo: nextToken,
        patientName: v.patientName,
        phone: v.phone,
        ageGender: v.ageGender,
        toothRef: v.toothRef,
        diagnosis: v.followUpReason || 'Follow-Up Sitting',
        visitDate: todayIso,
        followUpDate: addDaysIso(todayIso, 7),
        followUpReason: 'Next Review',
        prescriptions: [],
        notes: '',
        day0Sent: false,
        reminderSent: false,
        status: 'waiting',
      });
      setSentNotice(
        lang === 'hi'
          ? `${created.tokenNo} (${created.patientName}) दोबारा डॉक्टर कतार में भेजा गया।`
          : `${created.tokenNo} (${created.patientName}) re-queued to Doctor's Tablet!`
      );
    } catch {
      // Ignore transient error cleanly
    }
  };

  const handlePrintFromCounter = (v: PatientVisit) => {
    setPrintVisit(v);
    setTimeout(() => {
      printRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.print();
    }, 120);
  };

  const handleDownloadFromCounter = (v: PatientVisit) => {
    const esc = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const medRows =
      v.prescriptions.length > 0
        ? v.prescriptions
            .map(
              (m, i) =>
                `<tr><td>${i + 1}.</td><td><strong>${esc(
                  m.medicine
                )}</strong></td><td>${esc(m.dosage)}</td><td>${esc(
                  m.days
                )}</td><td>${esc(m.instruction)}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="5">No medications added.</td></tr>';

    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${esc(
      v.tokenNo
    )} - ${esc(
      v.patientName
    )}</title><style>body{font-family:Arial,sans-serif;color:#0B1F33;margin:28px}.sheet{max-width:760px;margin:0 auto;border:1px solid #D9E2EC;padding:28px;border-radius:10px}.head{display:flex;justify-content:space-between;border-bottom:2px solid #0B1F33;padding-bottom:14px}.patient{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;padding:12px 0;border-bottom:1px solid #D9E2EC;font-size:13px}table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #EDF4F5}.foot{margin-top:24px;padding-top:14px;border-top:1px solid #D9E2EC;display:flex;justify-content:space-between;font-size:13px}@media print{body{margin:0}.sheet{border:none}}</style></head><body><div class="sheet"><div class="head"><div><h1 style="margin:0;font-size:22px">DEV DENTAL CLINIC</h1><p style="margin:4px 0 0;font-size:12px;color:#486581">${esc(
      CLINIC_CONFIG.address.en
    )}</p></div><div style="text-align:right;font-size:12px"><strong>${esc(
      settings.clinicDoctorName
    )}</strong><div>${esc(
      settings.doctorDegree
    )}</div><div style="color:#0F766E;font-weight:700;margin-top:4px">${esc(
      v.tokenNo
    )} · ${esc(
      formatShortDate(v.visitDate)
    )}</div></div></div><div class="patient"><div>Patient: <strong>${esc(
      v.patientName
    )}</strong></div><div>Age/Gender: <strong>${esc(
      v.ageGender
    )}</strong></div><div>Mobile: <strong>+91 ${esc(
      v.phone
    )}</strong></div></div><p style="font-size:13px">Diagnosis: <strong>${
      v.toothRef ? `${esc(v.toothRef)} — ` : ''
    }${esc(
      v.diagnosis
    )}</strong></p><div style="font-size:18px;font-weight:700;color:#0F766E">Rx</div><table><thead><tr><th>#</th><th>Medicine</th><th>Dosage</th><th>Duration</th><th>Instructions</th></tr></thead><tbody>${medRows}</tbody></table>${
      v.notes
        ? `<p style="font-size:13px;color:#486581;margin-top:12px"><strong>Advice:</strong> ${esc(
            v.notes
          )}</p>`
        : ''
    }<div class="foot"><div>Next Follow-Up: <strong>${
      v.followUpDate
        ? `${esc(formatShortDate(v.followUpDate))} (${esc(
            v.followUpReason || 'Review'
          )})`
        : 'As needed'
    }</strong></div><div style="border-top:1px solid #0B1F33;padding-top:6px;font-weight:700">${esc(
      settings.clinicDoctorName
    )}</div></div></div><script>window.onload=function(){try{window.print()}catch(e){}}</script></body></html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName =
      v.patientName.replace(/[^a-z0-9]+/gi, '_').slice(0, 24) || 'Patient';
    a.href = url;
    a.download = `DevDental_${v.tokenNo}_${safeName}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyDoctorLink = async () => {
    const doctorUrl = `${window.location.origin}/?desk=doctor`;
    try {
      await navigator.clipboard.writeText(doctorUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = doctorUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2400);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compounder Top Summary Bar */}
      <div className="no-print bg-white border border-[#D9E2EC] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#EDF4F5] text-[#0F766E] border border-[#D9E2EC] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#0B1F33]">
              {lang === 'hi'
                ? 'कंपाउंडर / रिसेप्शन काउंटर — डॉक्टर टैबलेट से लाइव जुड़ा है'
                : 'Compounder / Reception Counter — Live Connected to Doctor Cabin'}
            </p>
            <p className="text-xs text-[#486581] mt-0.5 tabular-nums">
              {lang === 'hi'
                ? `बाहर इंतज़ार: ${waitingVisits.length} · 3-दिन अलर्ट बाकी: ${dueSoonVisits.length} · जुड़े डॉक्टर टैबलेट: ${doctorOnlineCount}`
                : `Waiting outside: ${waitingVisits.length} · 3-Day alerts due: ${dueSoonVisits.length} · Doctor tablets connected: ${doctorOnlineCount}`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopyDoctorLink}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B1F33] bg-[#F7FAFC] hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer shrink-0"
        >
          <Copy className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
          <span>
            {copiedLink
              ? lang === 'hi'
                ? 'डॉक्टर लिंक कॉपी हो गया!'
                : 'Doctor Tablet Link Copied!'
              : lang === 'hi'
                ? 'डॉक्टर टैबलेट का लिंक कॉपी करें'
                : 'Copy Doctor Tablet Link'}
          </span>
        </button>
      </div>

      {/* Main 12-Col Reception Counter */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
        {/* Left 5 Cols: New Patient Entry Form */}
        <form
          onSubmit={handleCheckInSubmit}
          noValidate
          className="no-print lg:col-span-5 bg-white border border-[#D9E2EC] rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="pb-3 border-b border-[#D9E2EC]">
            <p className="text-xs font-semibold text-[#0F766E] tabular-nums">
              {lang === 'hi'
                ? `नया टोकन · ${nextToken}`
                : `Reception Check-In · ${nextToken}`}
            </p>
            <h2 className="font-display text-xl font-bold text-[#0B1F33]">
              {lang === 'hi'
                ? 'मरीज़ एंट्री -> डॉक्टर को भेजें'
                : 'Register Walk-In -> Send to Doctor'}
            </h2>
          </div>

          <div>
            <label
              htmlFor="comp-name"
              className="block text-xs font-medium text-[#0B1F33] mb-1"
            >
              {lang === 'hi' ? 'मरीज़ का नाम *' : 'Patient Name *'}
            </label>
            <input
              id="comp-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={lang === 'hi' ? 'जैसे: मोहन सिंह' : 'e.g., Mohan Singh'}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label
                htmlFor="comp-phone"
                className="block text-xs font-medium text-[#0B1F33] mb-1"
              >
                {lang === 'hi' ? 'WhatsApp मोबाइल *' : 'WhatsApp Mobile *'}
              </label>
              <input
                id="comp-phone"
                type="tel"
                inputMode="numeric"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="98765 43210"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] tabular-nums focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor="comp-age"
                className="block text-xs font-medium text-[#0B1F33] mb-1"
              >
                {lang === 'hi' ? 'उम्र / लिंग' : 'Age / Gender'}
              </label>
              <input
                id="comp-age"
                type="text"
                value={ageGender}
                onChange={(e) => setAgeGender(e.target.value)}
                placeholder="34 / M"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="comp-complaint"
              className="block text-xs font-medium text-[#0B1F33]"
            >
              {lang === 'hi' ? 'आने का कारण' : 'Visit Reason / Chief Complaint'}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {COMPLAINT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setComplaint(chip)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    complaint === chip
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-[#F7FAFC] text-[#486581] border-[#D9E2EC] hover:border-[#0F766E]'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
            <input
              id="comp-complaint"
              type="text"
              value={complaint}
              onChange={(e) => setComplaint(e.target.value)}
              className="w-full px-3.5 py-2 text-xs bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          {formError && (
            <p
              role="alert"
              className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs font-medium text-[#991B1B]"
            >
              {formError}
            </p>
          )}

          {sentNotice && (
            <div className="p-3 rounded-lg bg-[#EDF4F5] border border-[#0F766E] text-xs font-semibold text-[#0F766E] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{sentNotice}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>
              {submitting
                ? lang === 'hi'
                  ? 'भेजा जा रहा है...'
                  : 'Sending...'
                : lang === 'hi'
                  ? 'डॉक्टर के टैबलेट पर भेजें →'
                  : 'Add & Send to Doctor Cabin →'}
            </span>
          </button>

          {/* Live Waiting List Preview on Compounder Side */}
          <div className="pt-3 border-t border-[#D9E2EC] space-y-2">
            <p className="text-xs font-bold text-[#0B1F33] tabular-nums">
              {lang === 'hi'
                ? `अभी डॉक्टर के बाहर इंतज़ार में (${waitingVisits.length})`
                : `Currently Waiting for Doctor (${waitingVisits.length})`}
            </p>
            {waitingVisits.length === 0 ? (
              <p className="text-xs text-[#627D98]">
                {lang === 'hi'
                  ? 'कोई मरीज़ कतार में नहीं है।'
                  : 'Waiting queue is currently clear.'}
              </p>
            ) : (
              <div className="space-y-2">
                {waitingVisits.map((w) => (
                  <div
                    key={w.id}
                    className="p-2.5 rounded-lg bg-[#F7FAFC] border border-[#D9E2EC] flex items-center justify-between gap-2 text-xs tabular-nums"
                  >
                    <div>
                      <p className="font-bold text-[#0B1F33]">
                        {w.tokenNo} · {w.patientName} ({w.ageGender})
                      </p>
                      <p className="text-[#486581]">
                        +91 {w.phone} · {w.diagnosis}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove from queue"
                      onClick={() => onDeleteVisit(w.id)}
                      className="p-1.5 text-[#627D98] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Right 7 Cols: Ready From Doctor (Print & WhatsApp) + 3-Day Alerts */}
        <div className="lg:col-span-7 space-y-5">
          <div className="no-print bg-white border border-[#D9E2EC] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D9E2EC]">
              <div>
                <p className="text-xs font-semibold text-[#0F766E]">
                  {lang === 'hi'
                    ? 'प्रिंट व WhatsApp डिस्पैच काउंटर'
                    : 'Reception Dispatch & Follow-Up Alerts'}
                </p>
                <h3 className="font-display text-lg font-bold text-[#0B1F33]">
                  {lang === 'hi'
                    ? 'डॉक्टर द्वारा लिखी पर्चियां व 3-दिन अलर्ट'
                    : 'Ready From Doctor + 3-Day Alert Queue'}
                </h3>
              </div>
            </div>

            <div className="relative">
              <Search
                className="w-4 h-4 text-[#627D98] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  lang === 'hi'
                    ? 'पुराने या नए मरीज़ को नाम/नंबर से खोजें...'
                    : 'Search any patient by name or phone...'
                }
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-[#EDF4F5] border border-[#D9E2EC]">
              {(
                [
                  {
                    id: 'ready_from_doc',
                    en: 'Ready Today (From Doctor)',
                    hi: 'आज डॉक्टर से आई पर्ची',
                  },
                  {
                    id: 'due_soon',
                    en: `3-Day Alerts (${dueSoonVisits.length})`,
                    hi: `3-दिन अलर्ट (${dueSoonVisits.length})`,
                  },
                  {
                    id: 'all_patients',
                    en: 'All Patients (Re-Queue)',
                    hi: 'सभी पुराने मरीज़',
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-[#0B1F33] text-white'
                      : 'text-[#486581] hover:text-[#0B1F33]'
                  }`}
                >
                  {tab[lang]}
                </button>
              ))}
            </div>

            {filteredList.length === 0 ? (
              <div className="p-6 text-center rounded-lg bg-[#F7FAFC] border border-[#D9E2EC] text-xs text-[#486581]">
                {lang === 'hi'
                  ? 'जैसे ही डॉक्टर अंदर से पर्ची सेव करेंगे, वह तुरंत यहाँ प्रिंट और WhatsApp के लिए दिख जाएगी।'
                  : 'As soon as Doctor saves an Rx inside the cabin, it appears here live for printing & WhatsApp.'}
              </div>
            ) : (
              <div className="space-y-3 max-h-[620px] overflow-y-auto pr-0.5">
                {filteredList.map((v) => {
                  const daysLeft = v.followUpDate
                    ? daysUntil(v.followUpDate)
                    : null;
                  const isDue =
                    v.status === 'active' &&
                    daysLeft !== null &&
                    daysLeft <= 3 &&
                    !v.reminderSent;
                  const day0Text = buildDay0WhatsappText(
                    v,
                    settings.clinicDoctorName
                  );
                  const reminderText = buildReminderWhatsappText(v);

                  return (
                    <div
                      key={v.id}
                      className={`p-4 rounded-xl border space-y-2.5 ${
                        isDue
                          ? 'bg-[#FFFBEB] border-[#F59E0B]/60'
                          : 'bg-[#F7FAFC] border-[#D9E2EC]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs text-[#627D98] tabular-nums">
                            {v.tokenNo} · {v.ageGender} · +91 {v.phone}
                          </p>
                          <h4 className="text-sm font-bold text-[#0B1F33]">
                            {v.patientName}
                          </h4>
                          <p className="text-xs text-[#486581]">
                            {v.toothRef ? `${v.toothRef} · ` : ''}
                            {v.diagnosis} ({v.prescriptions.length}{' '}
                            {lang === 'hi' ? 'दवाइयां' : 'meds'})
                          </p>
                        </div>

                        <div className="text-right text-xs tabular-nums shrink-0">
                          {isDue ? (
                            <span className="inline-flex items-center gap-1 font-bold text-[#B45309]">
                              <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                              {daysLeft !== null && daysLeft <= 0
                                ? 'Due Today'
                                : `In ${daysLeft}d`}
                            </span>
                          ) : v.reminderSent ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E]">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              Alert Sent
                            </span>
                          ) : (
                            <span className="text-[#486581]">
                              {formatShortDate(v.visitDate)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                          href={`https://wa.me/91${v.phone}?text=${encodeURIComponent(
                            day0Text
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => onUpdateVisit(v.id, { day0Sent: true })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-md"
                        >
                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {lang === 'hi' ? 'WhatsApp Rx भेजें' : 'Send WhatsApp Rx'}
                          </span>
                        </a>

                        {v.followUpDate && v.status === 'active' && (
                          <a
                            href={`https://wa.me/91${v.phone}?text=${encodeURIComponent(
                              reminderText
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              onUpdateVisit(v.id, {
                                reminderSent: true,
                                reminderSentAt: todayIso,
                              })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md ${
                              isDue
                                ? 'bg-[#B45309] hover:bg-[#92400E] text-white'
                                : 'bg-white border border-[#D9E2EC] text-[#0B1F33] hover:bg-[#EDF4F5]'
                            }`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {lang === 'hi' ? '3-दिन अलर्ट' : 'Send 3-Day Alert'}
                            </span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handlePrintFromCounter(v)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0B1F33] bg-white hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-md cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                          <span>{lang === 'hi' ? 'प्रिंट' : 'Print'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownloadFromCounter(v)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0B1F33] bg-white hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-md cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                          <span>{lang === 'hi' ? 'डाउनलोड' : 'Download'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleReQueueReturning(v)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F766E] bg-white hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-md cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {lang === 'hi' ? 'डॉक्टर को भेजें' : 'Send to Doctor'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Printable Slip from Reception Printer */}
          {printVisit && (
            <div
              ref={printRef}
              className="print-only-sheet bg-white border border-[#D9E2EC] rounded-xl p-6 text-[#0B1F33]"
            >
              <div className="flex items-start justify-between gap-4 pb-4 border-b-2 border-[#0B1F33]">
                <div>
                  <h2 className="font-display text-2xl font-bold">DEV DENTAL CLINIC</h2>
                  <p className="text-xs text-[#486581]">{CLINIC_CONFIG.address.en}</p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-bold">{settings.clinicDoctorName}</p>
                  <p className="text-[#486581]">{settings.doctorDegree}</p>
                  <p className="font-semibold text-[#0F766E] mt-1 tabular-nums">
                    {printVisit.tokenNo} · {formatShortDate(printVisit.visitDate)}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4 py-3 border-b border-[#D9E2EC] text-xs">
                <div>
                  Patient: <strong>{printVisit.patientName}</strong>
                </div>
                <div>
                  Age / Gender: <strong>{printVisit.ageGender}</strong>
                </div>
                <div className="tabular-nums">
                  Mobile: <strong>+91 {printVisit.phone}</strong>
                </div>
              </div>
              <p className="py-3 border-b border-[#D9E2EC] text-xs">
                Diagnosis:{' '}
                <strong>
                  {printVisit.toothRef ? `${printVisit.toothRef} — ` : ''}
                  {printVisit.diagnosis}
                </strong>
              </p>
              <div className="py-3">
                <p className="font-display text-lg font-bold text-[#0F766E] mb-2">Rx</p>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#D9E2EC] text-[#627D98]">
                      <th className="py-1.5 pr-2">#</th>
                      <th className="py-1.5 pr-2">Medicine</th>
                      <th className="py-1.5 pr-2">Dosage</th>
                      <th className="py-1.5 pr-2">Duration</th>
                      <th className="py-1.5">Instructions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printVisit.prescriptions.map((m, i) => (
                      <tr key={m.id} className="border-b border-[#EDF4F5] tabular-nums">
                        <td className="py-2 pr-2">{i + 1}.</td>
                        <td className="py-2 pr-2 font-semibold">{m.medicine}</td>
                        <td className="py-2 pr-2">{m.dosage}</td>
                        <td className="py-2 pr-2">{m.days}</td>
                        <td className="py-2">{m.instruction}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 pt-3 border-t border-[#D9E2EC] flex items-end justify-between text-xs">
                <div>
                  Next Follow-Up:{' '}
                  <strong>
                    {printVisit.followUpDate
                      ? `${formatShortDate(printVisit.followUpDate)} (${
                          printVisit.followUpReason || 'Review'
                        })`
                      : 'As needed'}
                  </strong>
                </div>
                <div className="border-t border-[#0B1F33] pt-1 font-semibold px-3">
                  {settings.clinicDoctorName}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
