import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileText,
  MessageCircle,
  Mic,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { VoiceRxResult } from '../hooks/useClinicSync';
import {
  addDaysIso,
  buildDay0WhatsappText,
  buildReminderWhatsappText,
  CLINIC_CONFIG,
  daysUntil,
  formatShortDate,
  getTodayIso,
  PROCEDURE_QUICK_TAGS,
  QUICK_MED_PRESETS,
  TOOTH_QUICK_TAGS,
  type AutomationConfig,
  type Language,
  type PatientVisit,
  type PrescriptionItem,
} from '../data/dentalData';

type QueueFilter = 'due_soon' | 'all' | 'today' | 'completed';

interface TabletRxWorkspaceProps {
  lang: Language;
  visits: PatientVisit[];
  settings: AutomationConfig;
  compounderOnlineCount: number;
  onCreateVisit: (
    payload: Partial<PatientVisit> & { patientName: string; phone: string }
  ) => Promise<PatientVisit>;
  onUpdateVisit: (
    id: string,
    payload: Partial<PatientVisit> & { triggerWebhook?: boolean }
  ) => Promise<{ visit: PatientVisit; webhookMessage?: string }>;
  onDeleteVisit: (id: string) => Promise<void>;
  onResetDemoVisits: () => Promise<void>;
  onSaveSettings: (next: AutomationConfig) => Promise<void>;
  onParseVoiceRx: (payload: {
    audioBase64?: string;
    mimeType?: string;
    transcript?: string;
  }) => Promise<VoiceRxResult>;
}

export function TabletRxWorkspace({
  lang,
  visits,
  settings,
  compounderOnlineCount,
  onCreateVisit,
  onUpdateVisit,
  onDeleteVisit,
  onResetDemoVisits,
  onSaveSettings,
  onParseVoiceRx,
}: TabletRxWorkspaceProps) {
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('due_soon');
  const [queueSearch, setQueueSearch] = useState('');
  const [draftSettings, setDraftSettings] = useState<AutomationConfig>(settings);
  const [copiedCompounderLink, setCopiedCompounderLink] = useState(false);

  // Reception Check-In (Compounder / Front Desk) State
  const [showReceptionPanel, setShowReceptionPanel] = useState(false);
  const [recName, setRecName] = useState('');
  const [recPhone, setRecPhone] = useState('');
  const [recAgeGender, setRecAgeGender] = useState('');
  const [recError, setRecError] = useState('');
  const [recSuccess, setRecSuccess] = useState('');

  // Active Rx Editor Form State (Auto-loads first Reception waiting patient)
  const initialWaiting = useMemo(
    () => visits.find((v) => v.status === 'waiting') || null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [editingVisitId, setEditingVisitId] = useState<string | null>(
    () => initialWaiting?.id || null
  );
  const [tokenNo, setTokenNo] = useState(
    () => initialWaiting?.tokenNo || 'RX-109'
  );
  const [patientName, setPatientName] = useState(
    () => initialWaiting?.patientName || ''
  );
  const [patientPhone, setPatientPhone] = useState(
    () => initialWaiting?.phone || ''
  );
  const [ageGender, setAgeGender] = useState(
    () => initialWaiting?.ageGender || ''
  );
  const [editingPatientDetails, setEditingPatientDetails] = useState(
    () => !initialWaiting
  );
  const [toothRef, setToothRef] = useState('');
  const [diagnosis, setDiagnosis] = useState('Dental Consultation & Checkup');
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>([
    {
      id: 'init-med-1',
      medicine: 'Tab. Amoxyclav 625mg',
      dosage: '1-0-1',
      days: '5 Days',
      instruction: 'After Meal',
    },
    {
      id: 'init-med-2',
      medicine: 'Tab. Zerodol-SP',
      dosage: '1-0-1',
      days: '5 Days',
      instruction: 'After Meal',
    },
  ]);
  const [notes, setNotes] = useState('');
  const [followUpDate, setFollowUpDate] = useState(() =>
    addDaysIso(getTodayIso(), 11)
  );
  const [followUpReason, setFollowUpReason] = useState(
    'RCT Completion & Crown Measurement'
  );

  const [formError, setFormError] = useState('');
  const [savedVisit, setSavedVisit] = useState<PatientVisit | null>(null);
  const [webhookStatus, setWebhookStatus] = useState<string>('');
  const [copiedRx, setCopiedRx] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Voice-to-Rx Mic & Quick Dictation State
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'parsing'>('idle');
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [showDictateText, setShowDictateText] = useState(false);
  const [dictateText, setDictateText] = useState('');

  const savedCardRef = useRef<HTMLDivElement | null>(null);
  const errorAlertRef = useRef<HTMLParagraphElement | null>(null);
  const printSheetRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setDraftSettings(settings);
  }, [settings]);

  useEffect(() => {
    return () => {
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore cleanup errors
        }
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const todayIso = getTodayIso();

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

  const filteredQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return visits.filter((v) => {
      if (v.status === 'waiting') return false;

      if (queueFilter === 'due_soon') {
        if (
          v.status !== 'active' ||
          !v.followUpDate ||
          daysUntil(v.followUpDate) > 3
        ) {
          return false;
        }
      } else if (queueFilter === 'today') {
        if (v.visitDate !== todayIso) return false;
      } else if (queueFilter === 'completed') {
        if (v.status !== 'completed') return false;
      }

      if (!q) return true;
      return (
        v.patientName.toLowerCase().includes(q) ||
        v.phone.includes(q) ||
        v.diagnosis.toLowerCase().includes(q) ||
        v.tokenNo.toLowerCase().includes(q)
      );
    });
  }, [visits, queueFilter, queueSearch, todayIso]);

  const nextTokenNumber = useMemo(() => {
    const maxNum = visits.reduce((max, v) => {
      const m = parseInt(v.tokenNo.replace(/\D/g, ''), 10);
      return Number.isFinite(m) && m > max ? m : max;
    }, 106);
    return `RX-${maxNum + 1}`;
  }, [visits]);

  const addPresetMedicine = (preset: Omit<PrescriptionItem, 'id'>) => {
    setPrescriptions((prev) => [
      ...prev,
      {
        ...preset,
        id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      },
    ]);
    setSavedVisit(null);
  };

  const addBlankMedicine = () => {
    setPrescriptions((prev) => [
      ...prev,
      {
        id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        medicine: '',
        dosage: '1-0-1',
        days: '5 Days',
        instruction: 'After Meal',
      },
    ]);
    setSavedVisit(null);
  };

  const updateMedicine = (
    id: string,
    field: keyof Omit<PrescriptionItem, 'id'>,
    value: string
  ) => {
    setPrescriptions((prev) =>
      prev.map((m) => (m.id === id ? { ...m, [field]: value } : m))
    );
    setSavedVisit(null);
  };

  const removeMedicine = (id: string) => {
    setPrescriptions((prev) => prev.filter((m) => m.id !== id));
    setSavedVisit(null);
  };

  const resetFormToNew = () => {
    setEditingVisitId(null);
    setTokenNo(nextTokenNumber);
    setPatientName('');
    setPatientPhone('');
    setAgeGender('');
    setEditingPatientDetails(true);
    setToothRef('');
    setDiagnosis('Dental Consultation & Checkup');
    setPrescriptions([
      {
        id: `med-${Date.now()}-1`,
        medicine: 'Tab. Amoxyclav 625mg',
        dosage: '1-0-1',
        days: '5 Days',
        instruction: 'After Meal',
      },
      {
        id: `med-${Date.now()}-2`,
        medicine: 'Tab. Zerodol-SP',
        dosage: '1-0-1',
        days: '5 Days',
        instruction: 'After Meal',
      },
    ]);
    setNotes('');
    setFollowUpDate(addDaysIso(todayIso, 11));
    setFollowUpReason('RCT Completion & Crown Measurement');
    setFormError('');
    setSavedVisit(null);
    setWebhookStatus('');
  };

  const loadVisitIntoEditor = (visit: PatientVisit, openPrint = false) => {
    setEditingVisitId(visit.id);
    setTokenNo(visit.tokenNo);
    setPatientName(visit.patientName);
    setPatientPhone(visit.phone);
    setAgeGender(visit.ageGender);
    setEditingPatientDetails(false);
    setToothRef(visit.toothRef);
    setDiagnosis(visit.diagnosis || 'Dental Consultation & Checkup');
    if (visit.prescriptions.length > 0) {
      setPrescriptions(visit.prescriptions.map((m) => ({ ...m })));
    } else {
      setPrescriptions([
        {
          id: `med-${Date.now()}-1`,
          medicine: 'Tab. Amoxyclav 625mg',
          dosage: '1-0-1',
          days: '5 Days',
          instruction: 'After Meal',
        },
        {
          id: `med-${Date.now()}-2`,
          medicine: 'Tab. Zerodol-SP',
          dosage: '1-0-1',
          days: '5 Days',
          instruction: 'After Meal',
        },
      ]);
    }
    setNotes(visit.notes);
    setFollowUpDate(visit.followUpDate || addDaysIso(todayIso, 11));
    setFollowUpReason(
      visit.followUpReason || 'RCT Completion & Crown Measurement'
    );
    setFormError('');
    setSavedVisit(visit.status === 'waiting' ? null : visit);
    if (openPrint) {
      setShowPrintPreview(true);
      setTimeout(() => {
        printSheetRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
        window.print();
      }, 120);
    }
  };

  const handleReceptionCheckIn = async (e: FormEvent) => {
    e.preventDefault();
    setRecError('');
    setRecSuccess('');

    if (recName.trim().length < 2) {
      setRecError(
        lang === 'hi'
          ? 'कृपया मरीज़ का नाम लिखें।'
          : 'Please enter patient name.'
      );
      return;
    }

    const cleanDigits = recPhone.replace(/\D/g, '');
    if (cleanDigits.length !== 10) {
      setRecError(
        lang === 'hi'
          ? 'कृपया 10 अंकों का WhatsApp नंबर लिखें।'
          : 'Please enter valid 10-digit WhatsApp number.'
      );
      return;
    }

    try {
      const created = await onCreateVisit({
        tokenNo: nextTokenNumber,
        patientName: recName.trim(),
        phone: cleanDigits,
        ageGender: recAgeGender.trim() || 'Adult',
        toothRef: '',
        diagnosis: 'Dental Consultation & Checkup',
        visitDate: todayIso,
        followUpDate: addDaysIso(todayIso, 11),
        followUpReason: 'Follow-Up Review',
        prescriptions: [],
        notes: '',
        day0Sent: false,
        reminderSent: false,
        status: 'waiting',
      });

      setRecName('');
      setRecPhone('');
      setRecAgeGender('');
      setRecSuccess(
        lang === 'hi'
          ? `${created.tokenNo} (${created.patientName}) डॉक्टर के टैबलेट में जोड़ दिया गया!`
          : `${created.tokenNo} (${created.patientName}) sent to Doctor's Tablet!`
      );

      if (!patientName.trim()) {
        loadVisitIntoEditor(created, false);
      }
    } catch (err) {
      setRecError(
        err instanceof Error ? err.message : 'Failed to check in patient.'
      );
    }
  };

  const reQueueExistingPatient = async (sourceVisit: PatientVisit) => {
    try {
      const created = await onCreateVisit({
        tokenNo: nextTokenNumber,
        patientName: sourceVisit.patientName,
        phone: sourceVisit.phone,
        ageGender: sourceVisit.ageGender,
        toothRef: sourceVisit.toothRef,
        diagnosis: sourceVisit.followUpReason || 'Follow-Up Sitting',
        visitDate: todayIso,
        followUpDate: addDaysIso(todayIso, 7),
        followUpReason: 'Next Review',
        prescriptions: [],
        notes: '',
        day0Sent: false,
        reminderSent: false,
        status: 'waiting',
      });
      loadVisitIntoEditor(created, false);
    } catch {
      // Ignore transient error cleanly
    }
  };

  const draftPreviewVisit: PatientVisit = useMemo(
    () => ({
      id: editingVisitId || 'draft',
      tokenNo: editingVisitId ? tokenNo : nextTokenNumber,
      patientName: patientName.trim() || 'Patient Name',
      phone: patientPhone.replace(/\D/g, '').slice(-10) || '9876543210',
      ageGender: ageGender.trim() || '—',
      toothRef: toothRef.trim(),
      diagnosis: diagnosis.trim() || 'Dental Consultation',
      visitDate: todayIso,
      followUpDate,
      followUpReason: followUpReason.trim(),
      prescriptions: prescriptions.filter((m) => m.medicine.trim().length > 0),
      notes: notes.trim(),
      day0Sent: true,
      reminderSent: false,
      status: 'active',
      createdAt: new Date().toISOString(),
    }),
    [
      editingVisitId,
      tokenNo,
      nextTokenNumber,
      patientName,
      patientPhone,
      ageGender,
      toothRef,
      diagnosis,
      todayIso,
      followUpDate,
      followUpReason,
      prescriptions,
      notes,
    ]
  );

  const handleSaveAndPrepareRx = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setWebhookStatus('');

    if (patientName.trim().length < 2) {
      setFormError(
        lang === 'hi'
          ? 'कृपया मरीज़ का नाम दर्ज करें।'
          : 'Please enter the patient name.'
      );
      setTimeout(
        () =>
          errorAlertRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          }),
        40
      );
      return;
    }

    const cleanDigits = patientPhone.replace(/\D/g, '');
    if (cleanDigits.length !== 10) {
      setFormError(
        lang === 'hi'
          ? 'कृपया मरीज़ का 10 अंकों का WhatsApp नंबर दर्ज करें।'
          : 'Please enter a valid 10-digit patient WhatsApp number.'
      );
      setTimeout(
        () =>
          errorAlertRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          }),
        40
      );
      return;
    }

    if (diagnosis.trim().length < 2) {
      setFormError(
        lang === 'hi'
          ? 'कृपया ट्रीटमेंट या जांच विवरण चुनें/लिखें।'
          : 'Please select or enter the diagnosis / procedure.'
      );
      setTimeout(
        () =>
          errorAlertRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          }),
        40
      );
      return;
    }

    const cleanMeds = prescriptions.filter((m) => m.medicine.trim().length > 0);

    try {
      let saved: PatientVisit;
      let webhookMsg = '';

      if (editingVisitId && visits.some((v) => v.id === editingVisitId)) {
        const res = await onUpdateVisit(editingVisitId, {
          patientName: patientName.trim(),
          phone: cleanDigits,
          ageGender: ageGender.trim() || 'Adult',
          toothRef: toothRef.trim(),
          diagnosis: diagnosis.trim(),
          followUpDate,
          followUpReason: followUpReason.trim(),
          prescriptions: cleanMeds,
          notes: notes.trim(),
          day0Sent: true,
          reminderSent: false,
          status: 'active',
          triggerWebhook: true,
        });
        saved = res.visit;
        webhookMsg = res.webhookMessage || '';
      } else {
        saved = await onCreateVisit({
          tokenNo: nextTokenNumber,
          patientName: patientName.trim(),
          phone: cleanDigits,
          ageGender: ageGender.trim() || 'Adult',
          toothRef: toothRef.trim(),
          diagnosis: diagnosis.trim(),
          visitDate: todayIso,
          followUpDate,
          followUpReason: followUpReason.trim(),
          prescriptions: cleanMeds,
          notes: notes.trim(),
          day0Sent: true,
          reminderSent: false,
          status: 'active',
        });
      }

      setEditingVisitId(saved.id);
      setTokenNo(saved.tokenNo);
      setSavedVisit(saved);
      if (webhookMsg) setWebhookStatus(webhookMsg);
      setTimeout(() => {
        savedCardRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }, 50);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save prescription.'
      );
    }
  };

  const activeWhatsappText = useMemo(() => {
    const target = savedVisit || draftPreviewVisit;
    return buildDay0WhatsappText(target, settings.clinicDoctorName);
  }, [savedVisit, draftPreviewVisit, settings.clinicDoctorName]);

  const handleCopyRx = async () => {
    try {
      await navigator.clipboard.writeText(activeWhatsappText);
      setCopiedRx(true);
      setTimeout(() => setCopiedRx(false), 2400);
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = activeWhatsappText;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        setCopiedRx(true);
        setTimeout(() => setCopiedRx(false), 2400);
      } catch {
        setCopiedRx(false);
      }
    }
  };

  const handlePrintRx = () => {
    setShowPrintPreview(true);
    setTimeout(() => {
      printSheetRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
      window.print();
    }, 120);
  };

  const handleDownloadRxHtml = () => {
    const v = savedVisit || draftPreviewVisit;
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
              (m, i) => `
          <tr>
            <td>${i + 1}.</td>
            <td><strong>${esc(m.medicine)}</strong></td>
            <td>${esc(m.dosage)}</td>
            <td>${esc(m.days)}</td>
            <td>${esc(m.instruction)}</td>
          </tr>`
            )
            .join('')
        : '<tr><td colspan="5">No medications added.</td></tr>';

    const htmlDoc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Dev Dental Clinic Rx - ${esc(v.tokenNo)} - ${esc(v.patientName)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #0B1F33; margin: 28px; line-height: 1.45; }
  .sheet { max-width: 760px; margin: 0 auto; border: 1px solid #D9E2EC; padding: 28px; border-radius: 10px; }
  .head { display: flex; justify-content: space-between; border-bottom: 2px solid #0B1F33; padding-bottom: 14px; gap: 16px; }
  .clinic { font-size: 22px; font-weight: 700; margin: 0; }
  .meta { font-size: 12px; color: #486581; margin: 4px 0 0; }
  .doc { text-align: right; font-size: 12px; }
  .patient { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; padding: 12px 0; border-bottom: 1px solid #D9E2EC; font-size: 13px; }
  .diag { padding: 12px 0; border-bottom: 1px solid #D9E2EC; font-size: 13px; }
  .rx-title { font-size: 18px; font-weight: 700; color: #0F766E; margin: 16px 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid #EDF4F5; }
  th { color: #627D98; border-bottom: 1px solid #D9E2EC; }
  .foot { margin-top: 24px; padding-top: 14px; border-top: 1px solid #D9E2EC; display: flex; justify-content: space-between; align-items: flex-end; font-size: 13px; }
  .next-box { background: #F7FAFC; border: 1px solid #D9E2EC; padding: 8px 12px; border-radius: 6px; }
  .sig { border-top: 1px solid #0B1F33; padding: 6px 14px 0; font-weight: 700; }
  @media print { body { margin: 0; } .sheet { border: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div>
        <h1 class="clinic">DEV DENTAL CLINIC</h1>
        <p class="meta">${esc(CLINIC_CONFIG.address.en)}</p>
        <p class="meta">OPD: ${esc(CLINIC_CONFIG.hours.en)} · Tel: ${esc(CLINIC_CONFIG.displayPhone)}</p>
      </div>
      <div class="doc">
        <div><strong>${esc(settings.clinicDoctorName)}</strong></div>
        <div class="meta">${esc(settings.doctorDegree)}</div>
        <div style="color:#0F766E;font-weight:700;margin-top:4px;">${esc(v.tokenNo)} · ${esc(formatShortDate(v.visitDate))}</div>
      </div>
    </div>
    <div class="patient">
      <div>Patient: <strong>${esc(v.patientName)}</strong></div>
      <div>Age / Gender: <strong>${esc(v.ageGender)}</strong></div>
      <div>Mobile: <strong>+91 ${esc(v.phone)}</strong></div>
    </div>
    <div class="diag">
      Clinical Diagnosis / Procedure: <strong>${v.toothRef ? `${esc(v.toothRef)} — ` : ''}${esc(v.diagnosis)}</strong>
    </div>
    <div class="rx-title">Rx</div>
    <table>
      <thead>
        <tr><th>#</th><th>Medicine</th><th>Dosage</th><th>Duration</th><th>Instructions</th></tr>
      </thead>
      <tbody>${medRows}</tbody>
    </table>
    ${v.notes ? `<p style="font-size:13px;color:#486581;margin-top:14px;"><strong>Advice:</strong> ${esc(v.notes)}</p>` : ''}
    <div class="foot">
      <div class="next-box">
        Next Follow-Up Date: <strong>${v.followUpDate ? `${esc(formatShortDate(v.followUpDate))} (${esc(v.followUpReason || 'Review')})` : 'As needed'}</strong>
      </div>
      <div class="sig">${esc(settings.clinicDoctorName)}</div>
    </div>
  </div>
  <script>window.onload = function () { try { window.print(); } catch (e) {} };</script>
</body>
</html>`;

    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = v.patientName.replace(/[^a-z0-9]+/gi, '_').slice(0, 24) || 'Patient';
    link.href = url;
    link.download = `DevDental_${v.tokenNo}_${safeName}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const markReminderSent = (id: string) => {
    void onUpdateVisit(id, { reminderSent: true, reminderSentAt: todayIso });
  };

  const toggleCompleted = (id: string) => {
    const target = visits.find((v) => v.id === id);
    if (!target) return;
    void onUpdateVisit(id, {
      status: target.status === 'active' ? 'completed' : 'active',
    });
  };

  const deleteVisit = (id: string) => {
    void onDeleteVisit(id);
    if (editingVisitId === id) {
      resetFormToNew();
    }
  };

  const handleCopyCompounderLink = async () => {
    const url = `${window.location.origin}/?desk=compounder`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCompounderLink(true);
      setTimeout(() => setCopiedCompounderLink(false), 2400);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedCompounderLink(true);
      setTimeout(() => setCopiedCompounderLink(false), 2400);
    }
  };

  const applyVoiceRxResult = (result: VoiceRxResult) => {
    setVoiceTranscript(result.transcript);
    if (result.rx.toothRef) setToothRef(result.rx.toothRef);
    if (result.rx.diagnosis) setDiagnosis(result.rx.diagnosis);
    if (result.rx.prescriptions.length > 0) {
      setPrescriptions(result.rx.prescriptions);
    }
    if (result.rx.followUpDays > 0) {
      setFollowUpDate(addDaysIso(todayIso, result.rx.followUpDays));
    }
    if (result.rx.followUpReason) {
      setFollowUpReason(result.rx.followUpReason);
    }
    if (result.rx.notes) {
      setNotes(result.rx.notes);
    }
    setSavedVisit(null);
  };

  const stopRecordingTracks = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
  };

  const handleToggleVoiceMic = async () => {
    setVoiceError('');

    if (voiceState === 'recording') {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError(
        lang === 'hi'
          ? 'इस ब्राउज़र में सीधा माइक उपलब्ध नहीं है — नीचे कीबोर्ड माइक / टेक्स्ट बॉक्स उपयोग करें।'
          : 'Browser microphone is unavailable here — use the Dictate Text box below instead.'
      );
      setShowDictateText(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const candidateMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ];
      const chosenMime =
        candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        stopRecordingTracks();
        const finalMime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 400) {
          setVoiceState('idle');
          setVoiceError(
            lang === 'hi'
              ? 'आवाज़ बहुत छोटी थी। माइक दबाकर 2-3 सेकंड बोलें।'
              : 'Recording was too short. Tap Mic and speak clearly.'
          );
          return;
        }

        setVoiceState('parsing');
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Could not read audio'));
            reader.readAsDataURL(blob);
          });
          const result = await onParseVoiceRx({
            audioBase64: dataUrl,
            mimeType: finalMime,
          });
          applyVoiceRxResult(result);
        } catch (err) {
          setVoiceError(
            err instanceof Error
              ? err.message
              : 'Could not convert voice into Rx.'
          );
        } finally {
          setVoiceState('idle');
          setVoiceSeconds(0);
        }
      };

      setVoiceSeconds(0);
      setVoiceTranscript('');
      setVoiceState('recording');
      recorder.start();

      voiceTimerRef.current = setInterval(() => {
        setVoiceSeconds((prev) => {
          if (prev >= 44) {
            if (mediaRecorderRef.current?.state === 'recording') {
              mediaRecorderRef.current.stop();
            }
            return prev;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      stopRecordingTracks();
      setVoiceState('idle');
      setVoiceError(
        lang === 'hi'
          ? 'माइक की अनुमति नहीं मिली — ब्राउज़र में Mic Allow करें या नीचे कीबोर्ड माइक उपयोग करें।'
          : 'Microphone permission denied — allow mic in browser or use the Dictate Text box below.'
      );
      setShowDictateText(true);
    }
  };

  const handleParseDictateText = async () => {
    const clean = dictateText.trim();
    if (clean.length < 4) {
      setVoiceError(
        lang === 'hi'
          ? 'कृपया कम से कम एक लाइन में दवाई या बीमारी लिखें।'
          : 'Please enter a short note or dictate using your keyboard mic.'
      );
      return;
    }
    setVoiceError('');
    setVoiceState('parsing');
    try {
      const result = await onParseVoiceRx({ transcript: clean });
      applyVoiceRxResult(result);
      setShowDictateText(false);
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : 'Could not parse dictation note.'
      );
    } finally {
      setVoiceState('idle');
    }
  };

  const applyVoiceRxResult = (result: VoiceRxResult) => {
    setVoiceTranscript(result.transcript);
    if (result.rx.toothRef) setToothRef(result.rx.toothRef);
    if (result.rx.diagnosis) setDiagnosis(result.rx.diagnosis);
    if (result.rx.prescriptions.length > 0) {
      setPrescriptions(result.rx.prescriptions);
    }
    if (result.rx.followUpDays > 0) {
      setFollowUpDate(addDaysIso(todayIso, result.rx.followUpDays));
    }
    if (result.rx.followUpReason) {
      setFollowUpReason(result.rx.followUpReason);
    }
    if (result.rx.notes) {
      setNotes(result.rx.notes);
    }
    setSavedVisit(null);
  };

  const stopRecordingTracks = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
  };

  const handleToggleVoiceMic = async () => {
    setVoiceError('');

    if (voiceState === 'recording') {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError(
        lang === 'hi'
          ? 'इस ब्राउज़र में सीधा माइक उपलब्ध नहीं है — नीचे कीबोर्ड माइक / टेक्स्ट बॉक्स उपयोग करें।'
          : 'Browser microphone is unavailable here — use the Dictate Text box below instead.'
      );
      setShowDictateText(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const candidateMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ];
      const chosenMime =
        candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        stopRecordingTracks();
        const finalMime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size < 400) {
          setVoiceState('idle');
          setVoiceError(
            lang === 'hi'
              ? 'आवाज़ बहुत छोटी थी। माइक दबाकर 2-3 सेकंड बोलें।'
              : 'Recording was too short. Tap Mic and speak clearly.'
          );
          return;
        }

        setVoiceState('parsing');
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Could not read audio'));
            reader.readAsDataURL(blob);
          });
          const result = await onParseVoiceRx({
            audioBase64: dataUrl,
            mimeType: finalMime,
          });
          applyVoiceRxResult(result);
        } catch (err) {
          setVoiceError(
            err instanceof Error
              ? err.message
              : 'Could not convert voice into Rx.'
          );
        } finally {
          setVoiceState('idle');
          setVoiceSeconds(0);
        }
      };

      setVoiceSeconds(0);
      setVoiceTranscript('');
      setVoiceState('recording');
      recorder.start();

      voiceTimerRef.current = setInterval(() => {
        setVoiceSeconds((prev) => {
          if (prev >= 44) {
            if (mediaRecorderRef.current?.state === 'recording') {
              mediaRecorderRef.current.stop();
            }
            return prev;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      stopRecordingTracks();
      setVoiceState('idle');
      setVoiceError(
        lang === 'hi'
          ? 'माइक की अनुमति नहीं मिली — ब्राउज़र में Mic Allow करें या नीचे कीबोर्ड माइक उपयोग करें।'
          : 'Microphone permission denied — allow mic in browser or use the Dictate Text box below.'
      );
      setShowDictateText(true);
    }
  };

  const handleParseDictateText = async () => {
    const clean = dictateText.trim();
    if (clean.length < 4) {
      setVoiceError(
        lang === 'hi'
          ? 'कृपया कम से कम एक लाइन में दवाई या बीमारी लिखें।'
          : 'Please enter a short note or dictate using your keyboard mic.'
      );
      return;
    }
    setVoiceError('');
    setVoiceState('parsing');
    try {
      const result = await onParseVoiceRx({ transcript: clean });
      applyVoiceRxResult(result);
      setShowDictateText(false);
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : 'Could not parse dictation note.'
      );
    } finally {
      setVoiceState('idle');
    }
  };

  return (
    <div className="space-y-6">
      {/* Alert & Status Strip */}
      <div className="no-print bg-white border border-[#D9E2EC] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] flex items-center justify-center shrink-0">
            <BellRing className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#0B1F33] tabular-nums">
              {dueSoonVisits.length > 0
                ? lang === 'hi'
                  ? `${dueSoonVisits.length} मरीज़ों का 3-दिन पहले वाला Follow-Up अलर्ट अभी भेजने के लिए तैयार है`
                  : `${dueSoonVisits.length} patient(s) due within 3 days — Follow-Up Alert ready`
                : lang === 'hi'
                  ? 'आज कोई पेंडिंग 3-दिन वाला अलर्ट बाकी नहीं है'
                  : 'All 3-day-prior follow-up alerts are up to date'}
            </p>
            <p className="text-xs text-[#486581] mt-0.5 tabular-nums">
              {lang === 'hi'
                ? `कंपाउंडर से लाइव जुड़ा (${compounderOnlineCount} ऑनलाइन) — मरीज़ बाहर से जुड़ेंगे, यहाँ सिर्फ़ Rx लिखें।`
                : `Live connected to Compounder Desk (${compounderOnlineCount} counter online) — Rx saves sync instantly back to reception.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {dueSoonVisits.length > 0 && (
            <button
              type="button"
              onClick={() => setQueueFilter('due_soon')}
              className="px-3.5 py-2 text-xs font-semibold text-[#92400E] bg-[#FEF3C7] hover:bg-[#FDE68A] border border-[#F59E0B]/40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {lang === 'hi'
                ? `अलर्ट सूची देखें (${dueSoonVisits.length})`
                : `View Due Alerts (${dueSoonVisits.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyCompounderLink}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0B1F33] bg-[#F7FAFC] hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
            <span>
              {copiedCompounderLink
                ? lang === 'hi'
                  ? 'लिंक कॉपी हुआ!'
                  : 'Compounder Link Copied!'
                : lang === 'hi'
                  ? 'कंपाउंडर लिंक'
                  : 'Compounder Link'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0B1F33] bg-[#F7FAFC] hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
            <span>
              {settings.mode === 'cloud_webhook'
                ? 'Auto API Mode'
                : lang === 'hi'
                  ? 'WhatsApp सेटअप'
                  : 'Automation Setup'}
            </span>
          </button>
        </div>
      </div>

      {/* Reception-to-Doctor Waiting Room Strip (Doctor never types names/phones) */}
      <div className="no-print bg-white border border-[#D9E2EC] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#EDF4F5] text-[#0F766E] border border-[#D9E2EC] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#0B1F33] tabular-nums">
                {lang === 'hi'
                  ? `रिसेप्शन वेटिंग लिस्ट (${waitingVisits.length} मरीज़ बाहर इंतज़ार में)`
                  : `Reception Waiting Queue (${waitingVisits.length} waiting for Doctor)`}
              </p>
              <p className="text-[11px] text-[#486581]">
                {lang === 'hi'
                  ? 'स्टाफ बाहर नाम/मोबाइल भरेगा — डॉक्टर सिर्फ़ नाम पर 1-टैप करके दवा लिखेंगे।'
                  : 'Reception enters Name/Mobile outside — Doctor 1-taps a patient below and only writes Rx.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowReceptionPanel((s) => !s);
              setRecError('');
              setRecSuccess('');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#122A42] rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#2DD4BF]" aria-hidden="true" />
            <span>
              {showReceptionPanel
                ? lang === 'hi'
                  ? 'रिसेप्शन बॉक्स बंद करें'
                  : 'Close Reception Counter'
                : lang === 'hi'
                  ? '+ नया मरीज़ जोड़ें (रिसेप्शन)'
                  : '+ Reception Check-In (Staff)'}
            </span>
          </button>
        </div>

        {/* Collapsible Reception / Compounder Check-In Bar */}
        {showReceptionPanel && (
          <form
            onSubmit={handleReceptionCheckIn}
            noValidate
            className="p-3.5 rounded-lg bg-[#F7FAFC] border border-[#D9E2EC] space-y-2.5"
          >
            <p className="text-xs font-bold text-[#0F766E]">
              {lang === 'hi'
                ? `रिसेप्शन काउंटर एंट्री (${nextTokenNumber}) — मरीज़ आते ही यहाँ नाम व नंबर लिखें`
                : `Reception Counter Entry (${nextTokenNumber}) — Staff fills once when patient arrives`}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-4">
                <label
                  htmlFor="rec-name"
                  className="block text-[11px] font-medium text-[#0B1F33] mb-1"
                >
                  {lang === 'hi' ? 'मरीज़ का नाम *' : 'Patient Name *'}
                </label>
                <input
                  id="rec-name"
                  type="text"
                  value={recName}
                  onChange={(e) => setRecName(e.target.value)}
                  placeholder="e.g., Mohan Singh"
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D9E2EC] rounded-lg text-[#0B1F33]"
                />
              </div>
              <div className="sm:col-span-3">
                <label
                  htmlFor="rec-phone"
                  className="block text-[11px] font-medium text-[#0B1F33] mb-1"
                >
                  {lang === 'hi' ? 'WhatsApp नंबर *' : 'WhatsApp Mobile *'}
                </label>
                <input
                  id="rec-phone"
                  type="tel"
                  inputMode="numeric"
                  value={recPhone}
                  onChange={(e) => setRecPhone(e.target.value)}
                  placeholder="9876543210"
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D9E2EC] rounded-lg text-[#0B1F33] tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="rec-age"
                  className="block text-[11px] font-medium text-[#0B1F33] mb-1"
                >
                  {lang === 'hi' ? 'उम्र / लिंग' : 'Age / Gender'}
                </label>
                <input
                  id="rec-age"
                  type="text"
                  value={recAgeGender}
                  onChange={(e) => setRecAgeGender(e.target.value)}
                  placeholder="35 / M"
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D9E2EC] rounded-lg text-[#0B1F33]"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  className="w-full px-3.5 py-2 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-lg transition-colors cursor-pointer"
                >
                  {lang === 'hi'
                    ? 'डॉक्टर की कतार में भेजें →'
                    : 'Send to Doctor Queue →'}
                </button>
              </div>
            </div>
            {recError && (
              <p className="text-xs font-medium text-[#DC2626]">{recError}</p>
            )}
            {recSuccess && (
              <p className="text-xs font-medium text-[#0F766E]">{recSuccess}</p>
            )}
          </form>
        )}

        {/* 1-Tap Waiting Patients Chips */}
        {waitingVisits.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {waitingVisits.map((w) => {
              const isSelected = editingVisitId === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => loadVisitIntoEditor(w, false)}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                    isSelected
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-[#F7FAFC] text-[#0B1F33] border-[#D9E2EC] hover:border-[#0F766E]'
                  }`}
                >
                  <span className="font-bold">{w.tokenNo}</span>
                  <span>{w.patientName}</span>
                  <span className={isSelected ? 'text-white/80' : 'text-[#627D98]'}>
                    ({w.ageGender}) · {w.phone}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-[#627D98]">
            {lang === 'hi'
              ? 'अभी कोई मरीज़ बाहर वेटिंग में नहीं है — ऊपर "+ नया मरीज़ जोड़ें" या सीधे "Edit / Manual" उपयोग करें।'
              : 'No patients waiting outside right now — add via "+ Reception Check-In" or enter manually below.'}
          </p>
        )}
      </div>

      {/* Main 12-Col Tablet Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
        {/* Left 7 Cols: Tablet Digital Rx & Check-In Form */}
        <div className="lg:col-span-7 space-y-5">
          <form
            onSubmit={handleSaveAndPrepareRx}
            noValidate
            className="no-print bg-white border border-[#D9E2EC] rounded-xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D9E2EC]">
              <div>
                <p className="text-xs font-semibold text-[#0F766E] tabular-nums">
                  {editingVisitId ? `Active OPD · ${tokenNo}` : `New OPD Slip · ${nextTokenNumber}`}
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F33]">
                  {lang === 'hi'
                    ? 'डॉक्टर डिजिटल पर्ची (सिर्फ़ Rx लिखें)'
                    : 'Doctor Digital Rx Pad (Tap Medicines & Save)'}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPrintPreview((p) => !p)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B1F33] bg-[#F7FAFC] hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-lg cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>
                    {showPrintPreview
                      ? lang === 'hi'
                        ? 'प्रिव्यू बंद'
                        : 'Hide Preview'
                      : lang === 'hi'
                        ? 'पर्ची प्रिव्यू'
                        : 'Print Preview'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={resetFormToNew}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-[#486581] hover:text-[#0B1F33] rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{lang === 'hi' ? 'नया / मैनुअल' : 'Walk-In / Manual'}</span>
                </button>
              </div>
            </div>

            {/* Voice-to-Rx AI Dictation Strip */}
            <div className="p-3.5 rounded-xl bg-[#EDF4F5] border border-[#D9E2EC] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    disabled={voiceState === 'parsing'}
                    onClick={() => void handleToggleVoiceMic()}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer shrink-0 ${
                      voiceState === 'recording'
                        ? 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
                        : voiceState === 'parsing'
                          ? 'bg-[#0B1F33] text-[#2DD4BF] opacity-80'
                          : 'bg-[#0F766E] hover:bg-[#0D5E57] text-white'
                    }`}
                  >
                    {voiceState === 'recording' ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span className="tabular-nums">
                          {lang === 'hi'
                            ? `रोकें व पर्ची भरें (0:${String(voiceSeconds).padStart(2, '0')})`
                            : `Stop & Fill Rx (0:${String(voiceSeconds).padStart(2, '0')})`}
                        </span>
                      </>
                    ) : voiceState === 'parsing' ? (
                      <>
                        <Sparkles className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
                        <span>
                          {lang === 'hi' ? 'AI पर्ची भर रहा है...' : 'AI Filling Rx...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {lang === 'hi'
                            ? '🎙️ बोलकर पर्ची भरें (Mic AI)'
                            : 'Speak Rx (Voice AI Mic)'}
                        </span>
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-[#486581] leading-snug">
                    {lang === 'hi'
                      ? 'बोलें जैसे: "नीचे दाईं दाढ़ में दर्द, RCT step 1, Amoxyclav 625 और Zerodol-SP 5 दिन, 10 दिन बाद बुलाना"'
                      : 'Speak tooth, diagnosis, medicines & follow-up days — AI fills every field automatically.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDictateText((s) => !s)}
                  className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer shrink-0"
                >
                  {showDictateText
                    ? lang === 'hi'
                      ? 'बॉक्स बंद करें'
                      : 'Hide Text Box'
                    : lang === 'hi'
                      ? 'कीबोर्ड माइक / टेक्स्ट'
                      : 'Keyboard Mic / Note'}
                </button>
              </div>

              {showDictateText && (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={dictateText}
                    onChange={(e) => setDictateText(e.target.value)}
                    placeholder={
                      lang === 'hi'
                        ? 'बोलकर या लिखकर डालें: Lower right RCT, Amoxyclav 625, Zerodol-SP 5 days, 10 din baad'
                        : 'Dictate via keyboard mic or type note: Lower right RCT, Amoxyclav 625, 10 days follow-up'
                    }
                    className="flex-1 px-3 py-2 text-xs bg-white border border-[#D9E2EC] rounded-lg text-[#0B1F33]"
                  />
                  <button
                    type="button"
                    disabled={voiceState === 'parsing'}
                    onClick={() => void handleParseDictateText()}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#122A42] rounded-lg cursor-pointer shrink-0"
                  >
                    {lang === 'hi' ? 'AI से Rx भरें' : 'Auto-Fill Rx'}
                  </button>
                </div>
              )}

              {voiceTranscript && (
                <p className="text-[11px] text-[#0F766E] bg-white border border-[#D9E2EC] rounded-lg px-2.5 py-1.5">
                  <strong>{lang === 'hi' ? 'सुना गया:' : 'Heard:'}</strong> “{voiceTranscript}”
                </p>
              )}

              {voiceError && (
                <p className="text-[11px] font-medium text-[#991B1B] bg-[#FEF2F2] border border-[#FCA5A5] rounded-lg px-2.5 py-1.5">
                  {voiceError}
                </p>
              )}
            </div>

            {/* Row 1: Locked Patient Banner (from Reception) OR Manual Entry */}
            {patientName.trim().length > 0 && !editingPatientDetails ? (
              <div className="p-3.5 rounded-lg bg-[#EDF4F5] border border-[#D9E2EC] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 tabular-nums">
                  <p className="text-xs font-semibold text-[#0F766E]">
                    {lang === 'hi'
                      ? 'रिसेप्शन से लोड किया गया मरीज़ (डॉक्टर को नाम/नंबर नहीं भरना)'
                      : 'Loaded from Reception Queue (Zero typing for Doctor)'}
                  </p>
                  <p className="text-sm font-bold text-[#0B1F33]">
                    {tokenNo} · {patientName}{' '}
                    <span className="font-normal text-[#486581]">
                      ({ageGender || 'Adult'}) · +91 {patientPhone}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingPatientDetails(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0B1F33] bg-white hover:bg-[#F7FAFC] border border-[#D9E2EC] rounded-md cursor-pointer"
                >
                  <Pencil className="w-3 h-3 text-[#486581]" aria-hidden="true" />
                  <span>{lang === 'hi' ? 'बदलें' : 'Edit Info'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#486581]">
                    {lang === 'hi'
                      ? 'मरीज़ की जानकारी (वैकल्पिक — अगर बिना रिसेप्शन के लिख रहे हैं)'
                      : 'Patient Details (Walk-In / Direct Edit)'}
                  </span>
                  {patientName.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEditingPatientDetails(false)}
                      className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      {lang === 'hi' ? 'लॉक करें' : 'Done Editing'}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="rx-patient-name"
                      className="block text-xs font-medium text-[#0B1F33] mb-1"
                    >
                      {lang === 'hi' ? 'मरीज़ का नाम *' : 'Patient Name *'}
                    </label>
                    <input
                      id="rx-patient-name"
                      type="text"
                      required
                      value={patientName}
                      onChange={(e) => {
                        setPatientName(e.target.value);
                        setSavedVisit(null);
                      }}
                      placeholder={lang === 'hi' ? 'जैसे: मोहन सिंह' : 'e.g., Mohan Singh'}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="rx-patient-phone"
                      className="block text-xs font-medium text-[#0B1F33] mb-1"
                    >
                      {lang === 'hi' ? 'WhatsApp मोबाइल *' : 'WhatsApp Mobile *'}
                    </label>
                    <input
                      id="rx-patient-phone"
                      type="tel"
                      inputMode="numeric"
                      required
                      value={patientPhone}
                      onChange={(e) => {
                        setPatientPhone(e.target.value);
                        setSavedVisit(null);
                      }}
                      placeholder="98765 43210"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] tabular-nums focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="rx-age-gender"
                      className="block text-xs font-medium text-[#0B1F33] mb-1"
                    >
                      {lang === 'hi' ? 'उम्र / लिंग' : 'Age / Gender'}
                    </label>
                    <input
                      id="rx-age-gender"
                      type="text"
                      value={ageGender}
                      onChange={(e) => {
                        setAgeGender(e.target.value);
                        setSavedVisit(null);
                      }}
                      placeholder="32 / M"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Row 2: Tooth / Quadrant Quick Tap + Diagnosis */}
            <div className="space-y-3">
              <div>
                <span className="block text-xs font-medium text-[#486581] mb-1.5">
                  {lang === 'hi' ? '1-टैप दांत / क्वाड्रंट चुनें:' : '1-Tap Tooth / Quadrant:'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {TOOTH_QUICK_TAGS.map((tag) => {
                    const active = toothRef === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setToothRef(active ? '' : tag);
                          setSavedVisit(null);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0B1F33] text-[#2DD4BF] border-[#0B1F33]'
                            : 'bg-[#F7FAFC] text-[#486581] border-[#D9E2EC] hover:border-[#0F766E] hover:text-[#0B1F33]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label
                    htmlFor="rx-tooth"
                    className="block text-xs font-medium text-[#0B1F33] mb-1"
                  >
                    {lang === 'hi' ? 'दांत नंबर' : 'Tooth / Area'}
                  </label>
                  <input
                    id="rx-tooth"
                    type="text"
                    value={toothRef}
                    onChange={(e) => {
                      setToothRef(e.target.value);
                      setSavedVisit(null);
                    }}
                    placeholder="e.g. #46 Lower Right"
                    className="w-full px-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div className="sm:col-span-8">
                  <label
                    htmlFor="rx-diagnosis"
                    className="block text-xs font-medium text-[#0B1F33] mb-1"
                  >
                    {lang === 'hi' ? 'जांच / किया गया उपचार *' : 'Diagnosis / Procedure Done *'}
                  </label>
                  <input
                    id="rx-diagnosis"
                    type="text"
                    required
                    value={diagnosis}
                    onChange={(e) => {
                      setDiagnosis(e.target.value);
                      setSavedVisit(null);
                    }}
                    placeholder={
                      lang === 'hi'
                        ? 'जैसे: RCT Step 1 / Scaling / Crown'
                        : 'e.g., RCT Access Opening (Step 1)'
                    }
                    className="w-full px-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PROCEDURE_QUICK_TAGS.map((proc) => (
                  <button
                    key={proc}
                    type="button"
                    onClick={() => {
                      setDiagnosis(proc);
                      setSavedVisit(null);
                    }}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                      diagnosis === proc
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-white text-[#486581] border-[#D9E2EC] hover:border-[#0F766E] hover:text-[#0B1F33]'
                    }`}
                  >
                    {proc}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 3: 1-Tap Dental Medicines Builder */}
            <div className="pt-4 border-t border-[#D9E2EC] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0B1F33]">
                  {lang === 'hi'
                    ? 'Rx — दवाइयां (1-टैप से जोड़ें या टाइप करें)'
                    : 'Rx — Prescribed Medicines (1-Tap Add or Edit)'}
                </p>
                <button
                  type="button"
                  onClick={addBlankMedicine}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0F766E] bg-[#EDF4F5] hover:bg-[#D9E2EC] rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{lang === 'hi' ? 'नई दवा जोड़ें' : 'Add Custom Medicine'}</span>
                </button>
              </div>

              {/* Quick Medicine Buttons */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_MED_PRESETS.map((preset) => (
                  <button
                    key={preset.medicine}
                    type="button"
                    onClick={() => addPresetMedicine(preset)}
                    className="px-2.5 py-1.5 text-xs font-medium text-[#0B1F33] bg-[#F7FAFC] hover:bg-[#EDF4F5] border border-[#D9E2EC] hover:border-[#0F766E] rounded-md transition-colors cursor-pointer"
                  >
                    + {preset.medicine}
                  </button>
                ))}
              </div>

              {/* Editable Medicine Rows */}
              {prescriptions.length > 0 && (
                <div className="space-y-2">
                  {prescriptions.map((med, idx) => (
                    <div
                      key={med.id}
                      className="p-2.5 rounded-lg bg-[#F7FAFC] border border-[#D9E2EC] grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                    >
                      <div className="sm:col-span-4 flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#627D98] tabular-nums w-4">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          aria-label="Medicine name"
                          value={med.medicine}
                          onChange={(e) =>
                            updateMedicine(med.id, 'medicine', e.target.value)
                          }
                          placeholder="Medicine name"
                          className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-[#D9E2EC] rounded text-[#0B1F33]"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          aria-label="Dosage"
                          value={med.dosage}
                          onChange={(e) =>
                            updateMedicine(med.id, 'dosage', e.target.value)
                          }
                          placeholder="1-0-1"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D9E2EC] rounded text-[#0B1F33] tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          aria-label="Duration"
                          value={med.days}
                          onChange={(e) =>
                            updateMedicine(med.id, 'days', e.target.value)
                          }
                          placeholder="5 Days"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D9E2EC] rounded text-[#0B1F33] tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-3 flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="Instruction"
                          value={med.instruction}
                          onChange={(e) =>
                            updateMedicine(med.id, 'instruction', e.target.value)
                          }
                          placeholder="After Meal"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D9E2EC] rounded text-[#0B1F33]"
                        />
                        <button
                          type="button"
                          aria-label="Remove medicine"
                          onClick={() => removeMedicine(med.id)}
                          className="p-1.5 text-[#627D98] hover:text-[#DC2626] rounded cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Row 4: Next Appointment & Auto 3-Day Alert Scheduler */}
            <div className="pt-4 border-t border-[#D9E2EC] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0B1F33]">
                  {lang === 'hi'
                    ? 'अगली विज़िट व 3-दिन पहले का WhatsApp अलर्ट'
                    : 'Next Follow-Up Visit & Auto 3-Day Alert Schedule'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: '+3 Days', days: 3 },
                    { label: '+7 Days', days: 7 },
                    { label: '+11 Days', days: 11 },
                    { label: '+14 Days', days: 14 },
                  ].map((opt) => {
                    const targetIso = addDaysIso(todayIso, opt.days);
                    return (
                      <button
                        key={opt.days}
                        type="button"
                        onClick={() => {
                          setFollowUpDate(targetIso);
                          setSavedVisit(null);
                        }}
                        className={`px-2 py-1 text-xs font-medium rounded border tabular-nums cursor-pointer ${
                          followUpDate === targetIso
                            ? 'bg-[#0B1F33] text-[#2DD4BF] border-[#0B1F33]'
                            : 'bg-[#F7FAFC] text-[#486581] border-[#D9E2EC] hover:border-[#0F766E]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setFollowUpDate('');
                      setSavedVisit(null);
                    }}
                    className={`px-2 py-1 text-xs font-medium rounded border cursor-pointer ${
                      followUpDate === ''
                        ? 'bg-[#0B1F33] text-white border-[#0B1F33]'
                        : 'bg-[#F7FAFC] text-[#486581] border-[#D9E2EC]'
                    }`}
                  >
                    None
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="rx-followup-date"
                    className="block text-xs font-medium text-[#0B1F33] mb-1"
                  >
                    {lang === 'hi' ? 'अगली विज़िट की तारीख' : 'Next Appointment Date'}
                  </label>
                  <div className="relative">
                    <Calendar
                      className="w-4 h-4 text-[#627D98] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="rx-followup-date"
                      type="date"
                      min={todayIso}
                      value={followUpDate}
                      onChange={(e) => {
                        setFollowUpDate(e.target.value);
                        setSavedVisit(null);
                      }}
                      className="w-full pl-9 pr-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] tabular-nums focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                <div className="sm:col-span-7">
                  <label
                    htmlFor="rx-followup-reason"
                    className="block text-xs font-medium text-[#0B1F33] mb-1"
                  >
                    {lang === 'hi' ? 'अगली बार क्या करना है' : 'Next Sitting Procedure'}
                  </label>
                  <input
                    id="rx-followup-reason"
                    type="text"
                    value={followUpReason}
                    onChange={(e) => {
                      setFollowUpReason(e.target.value);
                      setSavedVisit(null);
                    }}
                    placeholder="e.g., Crown Measurement / Suture Removal"
                    className="w-full px-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <input
                type="text"
                aria-label="Dietary or care advice"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  setSavedVisit(null);
                }}
                placeholder={
                  lang === 'hi'
                    ? 'विशेष सलाह (जैसे: उस तरफ से कड़ा खाना न चबाएं — वैकल्पिक)'
                    : 'Doctor advice for patient (optional, e.g., Warm saline rinse twice daily)'
                }
                className="w-full px-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
              />

              {followUpDate && (
                <div className="p-3 rounded-lg bg-[#EDF4F5] border border-[#D9E2EC] text-xs text-[#0B1F33] flex flex-wrap items-center justify-between gap-2 tabular-nums">
                  <span>
                    <strong>1. Day-0 Visit Alert:</strong>{' '}
                    {formatShortDate(todayIso)}
                  </span>
                  <span>
                    <strong>2. 3-Day-Prior Reminder:</strong>{' '}
                    {formatShortDate(addDaysIso(followUpDate, -3))} (for{' '}
                    {formatShortDate(followUpDate)})
                  </span>
                </div>
              )}
            </div>

            {formError && (
              <p
                ref={errorAlertRef}
                role="alert"
                className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs font-medium text-[#991B1B]"
              >
                {formError}
              </p>
            )}

            {/* Form Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-lg transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                <span>
                  {lang === 'hi'
                    ? 'सेव करें व WhatsApp पर्ची तैयार करें'
                    : 'Save Visit & Prepare WhatsApp Rx'}
                </span>
              </button>

              <button
                type="button"
                onClick={handlePrintRx}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-[#0B1F33] bg-[#EDF4F5] hover:bg-[#D9E2EC] border border-[#D9E2EC] rounded-lg transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4 text-[#0F766E]" aria-hidden="true" />
                <span>{lang === 'hi' ? 'पर्ची प्रिंट / देखें' : 'Print Rx Slip'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadRxHtml}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-[#0B1F33] bg-white hover:bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#0F766E]" aria-hidden="true" />
                <span>{lang === 'hi' ? 'पर्ची डाउनलोड' : 'Download Rx'}</span>
              </button>
            </div>

            {/* Post-Save Ready WhatsApp Card */}
            {savedVisit && (
              <div
                ref={savedCardRef}
                className="p-4 rounded-xl bg-[#EDF4F5] border border-[#0F766E] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F33]">
                    <CheckCircle2
                      className="w-4 h-4 text-[#0F766E]"
                      aria-hidden="true"
                    />
                    <span>
                      {lang === 'hi'
                        ? `रिकॉर्ड सेव (${savedVisit.tokenNo}) — मरीज़ के फोन पर भेजने के लिए तैयार`
                        : `Visit Saved (${savedVisit.tokenNo}) — Ready to send to patient's phone`}
                    </span>
                  </div>
                </div>

                {webhookStatus && (
                  <p className="text-xs font-medium text-[#0F766E]">
                    {webhookStatus}
                  </p>
                )}

                <pre className="p-3 rounded-lg bg-white border border-[#D9E2EC] text-xs text-[#486581] whitespace-pre-wrap font-sans leading-relaxed max-h-56 overflow-y-auto">
                  {activeWhatsappText}
                </pre>

                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href={`https://wa.me/91${savedVisit.phone}?text=${encodeURIComponent(
                      activeWhatsappText
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-lg transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {lang === 'hi'
                        ? `मरीज़ (${savedVisit.phone}) को WhatsApp भेजें`
                        : `Send Rx to Patient (${savedVisit.phone})`}
                    </span>
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyRx}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#0B1F33] bg-white border border-[#D9E2EC] hover:bg-[#F7FAFC] rounded-lg cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {copiedRx
                        ? lang === 'hi'
                          ? 'कॉपी हो गया'
                          : 'Copied'
                        : lang === 'hi'
                          ? 'कॉपी करें'
                          : 'Copy Text'}
                    </span>
                  </button>

                  {waitingVisits.length > 0 && (
                    <button
                      type="button"
                      onClick={() => loadVisitIntoEditor(waitingVisits[0], false)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#0F766E] bg-white border border-[#0F766E] hover:bg-[#F7FAFC] rounded-lg cursor-pointer"
                    >
                      <span>
                        {lang === 'hi'
                          ? `अगला मरीज़ (${waitingVisits[0].patientName}) →`
                          : `Next Waiting (${waitingVisits[0].patientName}) →`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </form>

          {/* Clean Printable Prescription Sheet (Visible on Print, toggleable preview on screen) */}
          <div
            ref={printSheetRef}
            id="printable-rx-sheet"
            className={`print-only-sheet bg-white border border-[#D9E2EC] rounded-xl p-6 sm:p-8 text-[#0B1F33] ${
              showPrintPreview ? 'block' : 'hidden'
            }`}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b-2 border-[#0B1F33]">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#0B1F33]">
                  DEV DENTAL CLINIC
                </h2>
                <p className="text-xs font-medium text-[#486581] mt-0.5">
                  {CLINIC_CONFIG.address.en}
                </p>
                <p className="text-xs text-[#627D98] mt-0.5 tabular-nums">
                  OPD: {CLINIC_CONFIG.hours.en} · Tel: {CLINIC_CONFIG.displayPhone}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold text-[#0B1F33]">
                  {settings.clinicDoctorName}
                </p>
                <p className="text-xs text-[#486581]">{settings.doctorDegree}</p>
                <p className="text-xs font-semibold text-[#0F766E] mt-1 tabular-nums">
                  {draftPreviewVisit.tokenNo} · {formatShortDate(draftPreviewVisit.visitDate)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 py-3 border-b border-[#D9E2EC] text-xs">
              <div>
                <span className="text-[#627D98]">Patient:</span>{' '}
                <strong className="text-[#0B1F33]">{draftPreviewVisit.patientName}</strong>
              </div>
              <div>
                <span className="text-[#627D98]">Age / Gender:</span>{' '}
                <strong className="text-[#0B1F33]">{draftPreviewVisit.ageGender}</strong>
              </div>
              <div className="tabular-nums">
                <span className="text-[#627D98]">Mobile:</span>{' '}
                <strong className="text-[#0B1F33]">+91 {draftPreviewVisit.phone}</strong>
              </div>
            </div>

            <div className="py-3 border-b border-[#D9E2EC] text-xs space-y-1">
              <p>
                <span className="text-[#627D98]">Clinical Diagnosis / Procedure:</span>{' '}
                <strong className="text-[#0B1F33]">
                  {draftPreviewVisit.toothRef ? `${draftPreviewVisit.toothRef} — ` : ''}
                  {draftPreviewVisit.diagnosis}
                </strong>
              </p>
            </div>

            <div className="py-4">
              <p className="font-display text-lg font-bold text-[#0F766E] mb-2">
                Rx
              </p>
              {draftPreviewVisit.prescriptions.length === 0 ? (
                <p className="text-xs text-[#627D98]">No medications added.</p>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#D9E2EC] text-[#627D98]">
                      <th className="py-1.5 pr-2 font-semibold">#</th>
                      <th className="py-1.5 pr-2 font-semibold">Medicine</th>
                      <th className="py-1.5 pr-2 font-semibold">Dosage</th>
                      <th className="py-1.5 pr-2 font-semibold">Duration</th>
                      <th className="py-1.5 font-semibold">Instructions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftPreviewVisit.prescriptions.map((m, idx) => (
                      <tr key={m.id} className="border-b border-[#EDF4F5] tabular-nums">
                        <td className="py-2 pr-2 text-[#627D98]">{idx + 1}.</td>
                        <td className="py-2 pr-2 font-semibold text-[#0B1F33]">
                          {m.medicine}
                        </td>
                        <td className="py-2 pr-2">{m.dosage}</td>
                        <td className="py-2 pr-2">{m.days}</td>
                        <td className="py-2">{m.instruction}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {draftPreviewVisit.notes && (
              <p className="text-xs text-[#486581] pt-2">
                <strong>Advice:</strong> {draftPreviewVisit.notes}
              </p>
            )}

            <div className="mt-6 pt-4 border-t border-[#D9E2EC] flex items-end justify-between text-xs">
              <div className="p-2.5 rounded border border-[#D9E2EC] bg-[#F7FAFC] tabular-nums">
                <span className="text-[#627D98]">Next Follow-Up Date:</span>{' '}
                <strong className="text-[#0B1F33]">
                  {draftPreviewVisit.followUpDate
                    ? `${formatShortDate(draftPreviewVisit.followUpDate)} (${draftPreviewVisit.followUpReason || 'Review'})`
                    : 'As needed'}
                </strong>
              </div>
              <div className="text-right pt-6">
                <p className="border-t border-[#0B1F33] pt-1 font-semibold px-4">
                  {settings.clinicDoctorName}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Follow-Up & 3-Day Alert Queue */}
        <div className="no-print lg:col-span-5 bg-white border border-[#D9E2EC] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#D9E2EC]">
            <div>
              <p className="text-xs font-semibold text-[#0F766E]">
                {lang === 'hi' ? 'ऑटोमैटिक रिमाइंडर ट्रैकर' : 'Patient Follow-Up Radar'}
              </p>
              <h3 className="font-display text-lg font-bold text-[#0B1F33]">
                {lang === 'hi' ? 'फॉलो-अप व 3-दिन अलर्ट सूची' : 'Follow-Up & 3-Day Alert Queue'}
              </h3>
            </div>
            <span className="text-xs font-semibold text-[#486581] tabular-nums">
              {visits.length} {lang === 'hi' ? 'रिकॉर्ड' : 'visits'}
            </span>
          </div>

          {/* Search */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#627D98] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={queueSearch}
              onChange={(e) => setQueueSearch(e.target.value)}
              placeholder={
                lang === 'hi'
                  ? 'नाम या मोबाइल से खोजें...'
                  : 'Search patient name or phone...'
              }
              aria-label="Search follow-up queue"
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          {/* Queue Tabs */}
          <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-[#EDF4F5] border border-[#D9E2EC]">
            {(
              [
                { id: 'due_soon', en: 'Due ≤3 Days', hi: '≤3 दिन में ड्यू' },
                { id: 'all', en: 'All', hi: 'सभी' },
                { id: 'today', en: 'Today', hi: 'आज के' },
                { id: 'completed', en: 'Done', hi: 'पूर्ण' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQueueFilter(tab.id)}
                className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  queueFilter === tab.id
                    ? 'bg-[#0B1F33] text-white'
                    : 'text-[#486581] hover:text-[#0B1F33]'
                }`}
              >
                {tab[lang]}
              </button>
            ))}
          </div>

          {/* Queue Cards */}
          {filteredQueue.length === 0 ? (
            <div className="p-6 text-center rounded-lg bg-[#F7FAFC] border border-[#D9E2EC] space-y-2">
              <p className="text-xs font-medium text-[#486581]">
                {lang === 'hi'
                  ? 'इस फ़िल्टर में कोई मरीज़ नहीं है।'
                  : 'No patients in this filter view.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQueueFilter('all');
                  setQueueSearch('');
                }}
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                {lang === 'hi' ? 'सभी मरीज़ दिखाएं' : 'Show all visits'}
              </button>
            </div>
          ) : (
            <div className="space-y-3 max-h-[680px] overflow-y-auto pr-0.5">
              {filteredQueue.map((visit) => {
                const daysLeft = visit.followUpDate
                  ? daysUntil(visit.followUpDate)
                  : null;
                const isAlertDue =
                  visit.status === 'active' &&
                  daysLeft !== null &&
                  daysLeft <= 3 &&
                  !visit.reminderSent;
                const reminderText = buildReminderWhatsappText(visit);
                const day0Text = buildDay0WhatsappText(
                  visit,
                  settings.clinicDoctorName
                );

                return (
                  <div
                    key={visit.id}
                    className={`p-3.5 rounded-xl border space-y-2.5 ${
                      isAlertDue
                        ? 'bg-[#FFFBEB] border-[#F59E0B]/60'
                        : visit.status === 'completed'
                          ? 'bg-[#F7FAFC] border-[#D9E2EC] opacity-80'
                          : 'bg-[#F7FAFC] border-[#D9E2EC]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-[#627D98] tabular-nums">
                          {visit.tokenNo} · {visit.ageGender} · +91 {visit.phone}
                        </p>
                        <h4 className="text-sm font-bold text-[#0B1F33]">
                          {visit.patientName}
                        </h4>
                        <p className="text-xs text-[#486581]">
                          {visit.toothRef ? `${visit.toothRef} · ` : ''}
                          {visit.diagnosis}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        {visit.status === 'completed' ? (
                          <span className="text-xs font-semibold text-[#0F766E]">
                            Completed
                          </span>
                        ) : isAlertDue ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#B45309] tabular-nums">
                            <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                            {daysLeft !== null && daysLeft <= 0
                              ? 'Due Today'
                              : `In ${daysLeft}d`}
                          </span>
                        ) : visit.reminderSent ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Alert Sent
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-[#486581] tabular-nums">
                            {daysLeft !== null ? `In ${daysLeft} days` : 'Single Visit'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-[11px] text-[#486581] pt-2 border-t border-[#D9E2EC]/80 space-y-0.5 tabular-nums">
                      <p>
                        <strong>Visited:</strong> {formatShortDate(visit.visitDate)}
                        {visit.followUpDate && (
                          <>
                            {' · '}
                            <strong>Next:</strong> {formatShortDate(visit.followUpDate)}
                          </>
                        )}
                      </p>
                      {visit.followUpDate && (
                        <p>
                          <strong>3-Day Alert Date:</strong>{' '}
                          {formatShortDate(addDaysIso(visit.followUpDate, -3))} (
                          {visit.followUpReason || 'Follow-Up'})
                        </p>
                      )}
                    </div>

                    {/* Queue Item Action Row */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {visit.followUpDate && visit.status === 'active' && (
                        <a
                          href={`https://wa.me/91${visit.phone}?text=${encodeURIComponent(
                            reminderText
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => markReminderSent(visit.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                            isAlertDue
                              ? 'bg-[#B45309] hover:bg-[#92400E] text-white'
                              : 'bg-[#0F766E] hover:bg-[#0D5E57] text-white'
                          }`}
                        >
                          <MessageCircle className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {visit.reminderSent
                              ? lang === 'hi'
                                ? 'रिमाइंडर फिर भेजें'
                                : 'Resend Alert'
                              : lang === 'hi'
                                ? '3-दिन अलर्ट भेजें'
                                : 'Send 3-Day Alert'}
                          </span>
                        </a>
                      )}

                      <a
                        href={`https://wa.me/91${visit.phone}?text=${encodeURIComponent(
                          day0Text
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0B1F33] bg-white hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-md"
                      >
                        <FileText className="w-3 h-3 text-[#0F766E]" aria-hidden="true" />
                        <span>{lang === 'hi' ? 'Rx भेजें' : 'Send Rx'}</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => loadVisitIntoEditor(visit, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0B1F33] bg-white hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-md cursor-pointer"
                      >
                        <Printer className="w-3 h-3 text-[#486581]" aria-hidden="true" />
                        <span>{lang === 'hi' ? 'प्रिंट' : 'Print'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => reQueueExistingPatient(visit)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F766E] bg-white hover:bg-[#EDF4F5] border border-[#D9E2EC] rounded-md cursor-pointer"
                      >
                        <UserPlus className="w-3 h-3" aria-hidden="true" />
                        <span>{lang === 'hi' ? 'आज की कतार' : 'Re-Check-In'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleCompleted(visit.id)}
                        className="px-2 py-1.5 text-xs font-medium text-[#486581] hover:text-[#0F766E] cursor-pointer"
                      >
                        {visit.status === 'active'
                          ? lang === 'hi'
                            ? 'पूर्ण करें'
                            : 'Done'
                          : lang === 'hi'
                            ? 'रीओपन'
                            : 'Reopen'}
                      </button>

                      <button
                        type="button"
                        aria-label="Delete visit"
                        onClick={() => deleteVisit(visit.id)}
                        className="ml-auto p-1 text-[#627D98] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="pt-3 border-t border-[#D9E2EC] flex items-center justify-between text-xs text-[#627D98]">
            <span>
              {lang === 'hi'
                ? 'क्लिनिक सर्वर पर लाइव सेव (सभी डिवाइस सिंक)'
                : 'Live synced across Compounder & Doctor devices'}
            </span>
            <button
              type="button"
              onClick={() => void onResetDemoVisits()}
              className="font-medium text-[#0F766E] hover:underline cursor-pointer"
            >
              {lang === 'hi' ? 'डेमो डेटा रीसेट' : 'Reset Demo Visits'}
            </button>
          </div>
        </div>
      </div>

      {/* Automation Settings Modal */}
      {showSettingsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="automation-modal-title"
          className="no-print fixed inset-0 z-50 bg-[#0B1F33]/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-[#D9E2EC] rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#D9E2EC]">
              <h3
                id="automation-modal-title"
                className="font-display text-xl font-bold text-[#0B1F33]"
              >
                {lang === 'hi'
                  ? 'डॉक्टर व WhatsApp ऑटोमेशन सेटिंग्स'
                  : 'Clinic Doctor & WhatsApp Automation'}
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowSettingsModal(false)}
                className="p-1.5 text-[#486581] hover:text-[#0B1F33] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="setting-doc-name"
                  className="block text-xs font-medium text-[#0B1F33] mb-1"
                >
                  Doctor Name (Shown on Rx & WhatsApp)
                </label>
                <input
                  id="setting-doc-name"
                  type="text"
                  value={draftSettings.clinicDoctorName}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      clinicDoctorName: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg"
                />
              </div>

              <div>
                <label
                  htmlFor="setting-doc-deg"
                  className="block text-xs font-medium text-[#0B1F33] mb-1"
                >
                  Degree / Specialty (Shown on Print Rx)
                </label>
                <input
                  id="setting-doc-deg"
                  type="text"
                  value={draftSettings.doctorDegree}
                  onChange={(e) =>
                    setDraftSettings((s) => ({
                      ...s,
                      doctorDegree: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[#0B1F33] mb-1.5">
                  WhatsApp Delivery Mode
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftSettings((s) => ({ ...s, mode: 'whatsapp_direct' }))
                    }
                    className={`p-3 rounded-lg border text-left text-xs cursor-pointer ${
                      draftSettings.mode === 'whatsapp_direct'
                        ? 'bg-[#0B1F33] text-[#2DD4BF] border-[#0B1F33]'
                        : 'bg-[#F7FAFC] text-[#0B1F33] border-[#D9E2EC]'
                    }`}
                  >
                    <p className="font-bold">Zero-Cost Direct WhatsApp</p>
                    <p className="mt-0.5 opacity-80">
                      1-click sends Day-0 Rx & 3-day alerts via clinic WhatsApp.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftSettings((s) => ({ ...s, mode: 'cloud_webhook' }))
                    }
                    className={`p-3 rounded-lg border text-left text-xs cursor-pointer ${
                      draftSettings.mode === 'cloud_webhook'
                        ? 'bg-[#0B1F33] text-[#2DD4BF] border-[#0B1F33]'
                        : 'bg-[#F7FAFC] text-[#0B1F33] border-[#D9E2EC]'
                    }`}
                  >
                    <p className="font-bold">Cloud API Webhook</p>
                    <p className="mt-0.5 opacity-80">
                      Connect Meta Cloud API / AiSensy / Interakt webhook URL.
                    </p>
                  </button>
                </div>
              </div>

              {draftSettings.mode === 'cloud_webhook' && (
                <div>
                  <label
                    htmlFor="setting-webhook"
                    className="block text-xs font-medium text-[#0B1F33] mb-1"
                  >
                    Webhook Endpoint URL (POST JSON)
                  </label>
                  <input
                    id="setting-webhook"
                    type="url"
                    value={draftSettings.webhookUrl}
                    onChange={(e) =>
                      setDraftSettings((s) => ({
                        ...s,
                        webhookUrl: e.target.value,
                      }))
                    }
                    placeholder="https://your-whatsapp-webhook.example/send"
                    className="w-full px-3 py-2 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg"
                  />
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  void onSaveSettings(draftSettings);
                  setShowSettingsModal(false);
                }}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-lg cursor-pointer"
              >
                {lang === 'hi' ? 'सेटिंग्स सेव करें' : 'Save Settings'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
