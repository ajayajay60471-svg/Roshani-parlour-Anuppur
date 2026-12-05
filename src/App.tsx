import { FormEvent, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Lock,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { CompounderDesk } from './components/CompounderDesk';
import { ImageWithFallback } from './components/ImageWithFallback';
import { TabletRxWorkspace } from './components/TabletRxWorkspace';
import { useClinicSync, type DeskRole } from './hooks/useClinicSync';
import {
  CATEGORY_LABELS,
  CLINIC_CONFIG,
  DENTAL_SERVICES,
  HERO_IMAGE,
  OPERATORY_IMAGE,
  PATIENT_REVIEWS,
  getTodayIso,
  type DentalCategory,
  type DentalService,
  type Language,
} from './data/dentalData';

function getInitialDesk(): DeskRole {
  if (typeof window === 'undefined') return 'doctor';
  const param = new URLSearchParams(window.location.search).get('desk');
  if (param === 'compounder' || param === 'doctor' || param === 'site') {
    return param;
  }
  return 'doctor';
}

const OPD_SLOTS = ['10:30 AM', '12:30 PM', '5:00 PM', '7:00 PM'] as const;

const DENTAL_MARQUEE: Record<Language, string[]> = {
  en: [
    'Painless Rotary Root Canal (RCT)',
    'Zirconia & Ceramic Crowns',
    'Ultrasonic Scaling & Polishing',
    'Digital RVG Tooth X-Ray',
    'Wisdom Tooth Extraction',
    'Braces & Smile Alignment',
    'Instant WhatsApp Rx & 3-Day Follow-Up Alerts',
  ],
  hi: [
    'बिना दर्द रोटरी रूट कैनाल (RCT)',
    'ज़िरकोनिया व सिरेमिक कैपिंग',
    'अल्ट्रासोनिक दांतों की सफाई',
    'डिजिटल RVG एक्स-रे जांच',
    'बिना तकलीफ अक्ल दाढ़ निकालना',
    'ब्रेसेस व टेढ़े दांतों का इलाज',
    'WhatsApp पर पर्ची व 3-दिन पहले रिमाइंडर अलर्ट',
  ],
};

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [workspaceMode, setWorkspaceMode] = useState<DeskRole>(getInitialDesk);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const {
    visits,
    settings,
    presence,
    isAuthenticated,
    requiresSetup,
    authChecked,
    setupPasscode,
    loginPasscode,
    logoutStaff,
    submitPublicBooking,
    createVisit,
    updateVisit,
    deleteVisit,
    resetDemoVisits,
    saveSettings,
    parseVoiceRx,
  } = useClinicSync(workspaceMode);

  const [staffPasscode, setStaffPasscode] = useState('');
  const [staffPasscodeConfirm, setStaffPasscodeConfirm] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [staffAuthError, setStaffAuthError] = useState('');
  const [staffAuthBusy, setStaffAuthBusy] = useState(false);

  const handleStaffAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setStaffAuthError('');
    const code = staffPasscode.trim();

    if (requiresSetup) {
      if (code.length < 4) {
        setStaffAuthError(
          lang === 'hi'
            ? 'कम से कम 4 अक्षर या अंक का पासकोड बनाएं।'
            : 'Please choose a passcode of at least 4 characters.'
        );
        return;
      }
      if (code !== staffPasscodeConfirm.trim()) {
        setStaffAuthError(
          lang === 'hi'
            ? 'दोनों पासकोड एक जैसे नहीं हैं।'
            : 'Passcodes do not match.'
        );
        return;
      }
    } else if (!code) {
      setStaffAuthError(
        lang === 'hi' ? 'कृपया क्लिनिक पासकोड डालें।' : 'Please enter clinic passcode.'
      );
      return;
    }

    setStaffAuthBusy(true);
    try {
      if (requiresSetup) {
        await setupPasscode(code);
      } else {
        await loginPasscode(code);
      }
      setStaffPasscode('');
      setStaffPasscodeConfirm('');
    } catch (err) {
      setStaffAuthError(
        err instanceof Error
          ? err.message
          : lang === 'hi'
            ? 'पासकोड गलत है।'
            : 'Authentication failed.'
      );
    } finally {
      setStaffAuthBusy(false);
    }
  };

  const switchDesk = (role: DeskRole) => {
    setWorkspaceMode(role);
    setMobileNavOpen(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('desk', role);
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history errors in restricted frames
    }
  };

  // Public Patient Booking & Rate Estimator State
  const [activeCategory, setActiveCategory] = useState<DentalCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([
    'dent-checkup-xray',
  ]);
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [preferredDate, setPreferredDate] = useState(getTodayIso());
  const [preferredSlot, setPreferredSlot] = useState<string>('10:30 AM');
  const [patientConcern, setPatientConcern] = useState('');
  const [formError, setFormError] = useState('');
  const [bookingPrepared, setBookingPrepared] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DENTAL_SERVICES.filter((service) => {
      const matchesCategory =
        activeCategory === 'all' || service.category === activeCategory;
      if (!matchesCategory) return false;
      if (!q) return true;
      return (
        service.name.en.toLowerCase().includes(q) ||
        service.name.hi.toLowerCase().includes(q) ||
        service.description.en.toLowerCase().includes(q) ||
        service.description.hi.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, searchQuery]);

  const selectedServices = useMemo<DentalService[]>(
    () =>
      DENTAL_SERVICES.filter((service) =>
        selectedServiceIds.includes(service.id)
      ),
    [selectedServiceIds]
  );

  const totals = useMemo(() => {
    return selectedServices.reduce(
      (acc, item) => ({
        fee: acc.fee + item.feeInr,
        minutes: acc.minutes + item.durationMin,
      }),
      { fee: 0, minutes: 0 }
    );
  }, [selectedServices]);

  const toggleService = (id: string) => {
    setBookingPrepared(false);
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const navigateToPublicSection = (sectionId: string) => {
    switchDesk('site');
    setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const whatsappBookingMessage = useMemo(() => {
    const cleanName = patientName.trim() || 'Patient';
    const cleanPhone = patientPhone.trim() || 'Not provided';
    const serviceLines =
      selectedServices.length > 0
        ? selectedServices
            .map((s, idx) => `${idx + 1}. ${s.name.en} (₹${s.feeInr})`)
            .join('\n')
        : 'General Dental Checkup';
    const noteLine = patientConcern.trim()
      ? `\nTooth / Concern: ${patientConcern.trim()}`
      : '';

    return `Namaste ${CLINIC_CONFIG.clinicName} (Anuppur)! I would like to book a dental appointment.\n\nPatient Name: ${cleanName}\nPhone: ${cleanPhone}\nDate: ${preferredDate}\nTime Slot: ${preferredSlot}\n\nTreatments Selected:\n${serviceLines}\nEstimated Fee: ₹${totals.fee}${noteLine}`;
  }, [
    patientName,
    patientPhone,
    preferredDate,
    preferredSlot,
    selectedServices,
    totals,
    patientConcern,
  ]);

  const handlePrepareBooking = (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (patientName.trim().length < 2) {
      setFormError(
        lang === 'hi' ? 'कृपया मरीज़ का नाम लिखें।' : 'Please enter patient name.'
      );
      return;
    }

    const digitsOnly = patientPhone.replace(/\D/g, '');
    if (digitsOnly.length !== 10) {
      setFormError(
        lang === 'hi'
          ? 'कृपया 10 अंकों का सही मोबाइल नंबर लिखें।'
          : 'Please enter a valid 10-digit mobile number.'
      );
      return;
    }

    setBookingPrepared(true);
    void submitPublicBooking({
      patientName: patientName.trim(),
      phone: digitsOnly,
      diagnosis:
        selectedServices.map((s) => s.name.en).join(', ') ||
        'Dental Consultation & Checkup',
      visitDate: preferredDate || getTodayIso(),
      notes: `Website Booking (${preferredSlot})${
        patientConcern.trim() ? ` — ${patientConcern.trim()}` : ''
      }`,
    }).catch(() => {
      // WhatsApp booking preview still proceeds cleanly
    });
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(whatsappBookingMessage);
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 2400);
    } catch {
      setCopiedMessage(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7FAFC] text-[#0B1F33] selection:bg-[#2DD4BF]/25 selection:text-[#0B1F33]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="no-print sticky top-0 z-40 bg-[#F7FAFC]/95 backdrop-blur-sm border-b border-[#D9E2EC]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single Display Wordmark */}
          <a
            href="#top"
            onClick={() => switchDesk('doctor')}
            className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#0B1F33] whitespace-nowrap shrink-0"
          >
            <span className="text-[#0F766E]">Dev</span>{' '}
            <span>Dental Clinic</span>
          </a>

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#486581]"
          >
            <button
              type="button"
              onClick={() => switchDesk('compounder')}
              className={`nav-link-animated transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceMode === 'compounder'
                  ? 'text-[#0F766E] font-semibold'
                  : 'hover:text-[#0F766E]'
              }`}
            >
              {lang === 'hi' ? 'कंपाउंडर डेस्क' : 'Compounder Desk'}
            </button>
            <button
              type="button"
              onClick={() => switchDesk('doctor')}
              className={`nav-link-animated transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                workspaceMode === 'doctor'
                  ? 'text-[#0F766E] font-semibold'
                  : 'hover:text-[#0F766E]'
              }`}
            >
              {lang === 'hi' ? 'डॉक्टर टैबलेट' : 'Doctor Cabin'}
            </button>
            <button
              type="button"
              onClick={() => navigateToPublicSection('treatments')}
              className="nav-link-animated hover:text-[#0F766E] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'hi' ? 'उपचार व फीस' : 'Treatments'}
            </button>
            <button
              type="button"
              onClick={() => navigateToPublicSection('visit')}
              className="nav-link-animated hover:text-[#0F766E] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'hi' ? 'पता व समय' : 'Visit Clinic'}
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() =>
                workspaceMode === 'site'
                  ? switchDesk('doctor')
                  : switchDesk('site')
              }
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-lg transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {workspaceMode === 'site'
                ? lang === 'hi'
                  ? 'डॉक्टर टैबलेट डेस्क'
                  : 'Doctor Cabin View'
                : lang === 'hi'
                  ? 'क्लिनिक वेबसाइट देखें'
                  : 'Patient Site View'}
            </button>

            <button
              type="button"
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((o) => !o)}
              className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-[#D9E2EC] bg-white text-[#0B1F33] cursor-pointer"
            >
              {mobileNavOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileNavOpen && (
          <div className="md:hidden border-t border-[#D9E2EC] bg-[#F7FAFC] px-4 py-3 space-y-1.5">
            <button
              type="button"
              onClick={() => switchDesk('compounder')}
              className="w-full text-left py-2.5 text-sm font-semibold text-[#0F766E]"
            >
              {lang === 'hi' ? '1. कंपाउंडर / रिसेप्शन डेस्क' : '1. Compounder Reception Desk'}
            </button>
            <button
              type="button"
              onClick={() => switchDesk('doctor')}
              className="w-full text-left py-2.5 text-sm font-semibold text-[#0B1F33]"
            >
              {lang === 'hi' ? '2. डॉक्टर टैबलेट (Rx व अलर्ट)' : '2. Doctor Cabin (Rx & Alerts)'}
            </button>
            <button
              type="button"
              onClick={() => navigateToPublicSection('treatments')}
              className="w-full text-left py-2.5 text-sm font-medium text-[#0B1F33]"
            >
              {lang === 'hi' ? '3. डेंटल उपचार व फीस' : '3. Treatments & Fee Schedule'}
            </button>
          </div>
        )}
      </header>

      {/* Workspace Switcher & Language Sub-bar (Not inside Top Header) */}
      <div id="top" className="no-print bg-[#0B1F33] text-[#F7FAFC] border-b border-[#1B344D]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Clinic device role"
              className="inline-flex flex-wrap items-center p-1 rounded-lg bg-[#122A42] border border-[#1B344D]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'compounder'}
                onClick={() => switchDesk('compounder')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  workspaceMode === 'compounder'
                    ? 'bg-[#2DD4BF] text-[#0B1F33]'
                    : 'text-[#CBD5E1] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {lang === 'hi'
                    ? '1. कंपाउंडर डेस्क (बाहर)'
                    : '1. Compounder Desk'}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'doctor'}
                onClick={() => switchDesk('doctor')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  workspaceMode === 'doctor'
                    ? 'bg-[#2DD4BF] text-[#0B1F33]'
                    : 'text-[#CBD5E1] hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {lang === 'hi'
                    ? '2. डॉक्टर केबिन (Rx + अलर्ट)'
                    : '2. Doctor Cabin (Rx)'}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'site'}
                onClick={() => switchDesk('site')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  workspaceMode === 'site'
                    ? 'bg-[#2DD4BF] text-[#0B1F33]'
                    : 'text-[#CBD5E1] hover:text-white'
                }`}
              >
                <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {lang === 'hi' ? '3. पेशेंट वेबसाइट' : '3. Patient Website'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden lg:inline text-xs text-[#CBD5E1]">
              {lang === 'hi'
                ? 'चेतना नगर रोड, एक्सिस बैंक के पास, अनूपपुर'
                : 'Chetna Nagar Rd, Near Axis Bank, Anuppur'}
            </span>
            {isAuthenticated && workspaceMode !== 'site' && (
              <button
                type="button"
                onClick={logoutStaff}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#F7FAFC] bg-[#122A42] hover:bg-[#1B344D] border border-[#244363] rounded-lg transition-colors cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-[#2DD4BF]" aria-hidden="true" />
                <span>{lang === 'hi' ? 'लॉक करें' : 'Lock Desk'}</span>
              </button>
            )}
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center p-1 rounded-lg bg-[#122A42] border border-[#1B344D]"
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  lang === 'en'
                    ? 'bg-[#2DD4BF] text-[#0B1F33] font-semibold'
                    : 'text-[#CBD5E1] hover:text-white'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  lang === 'hi'
                    ? 'bg-[#2DD4BF] text-[#0B1F33] font-semibold'
                    : 'text-[#CBD5E1] hover:text-white'
                }`}
              >
                हिन्दी
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* STAFF SECURITY GATE FOR COMPOUNDER & DOCTOR DESKS */}
      {workspaceMode !== 'site' && !authChecked && (
        <main className="max-w-md mx-auto px-4 py-16">
          <div className="bg-white border border-[#D9E2EC] rounded-xl p-6 text-center text-sm text-[#486581]">
            {lang === 'hi' ? 'सुरक्षा जांच हो रही है...' : 'Checking clinic desk lock...'}
          </div>
        </main>
      )}

      {workspaceMode !== 'site' && authChecked && !isAuthenticated && (
        <main className="max-w-md mx-auto px-4 py-12 sm:py-16">
          <form
            onSubmit={(e) => void handleStaffAuthSubmit(e)}
            noValidate
            className="bg-white border border-[#D9E2EC] rounded-xl p-6 sm:p-7 space-y-5 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-lg bg-[#EDF4F5] text-[#0F766E] border border-[#D9E2EC] flex items-center justify-center shrink-0">
                {requiresSetup ? (
                  <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <Lock className="w-5 h-5" aria-hidden="true" />
                )}
              </div>
              <div>
                <p className="text-xs font-semibold text-[#0F766E]">
                  {workspaceMode === 'compounder'
                    ? lang === 'hi'
                      ? 'कंपाउंडर डेस्क सुरक्षा'
                      : 'Compounder Desk Lock'
                    : lang === 'hi'
                      ? 'डॉक्टर केबिन सुरक्षा'
                      : 'Doctor Cabin Lock'}
                </p>
                <h1 className="font-display text-xl font-bold text-[#0B1F33] mt-0.5">
                  {requiresSetup
                    ? lang === 'hi'
                      ? 'पहली बार क्लिनिक पासकोड सेट करें'
                      : 'Set Clinic Staff Passcode'
                    : lang === 'hi'
                      ? 'क्लिनिक स्टाफ पासकोड डालें'
                      : 'Unlock Clinic Staff Desk'}
                </h1>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[#486581]">
              {requiresSetup
                ? lang === 'hi'
                  ? 'यह पासकोड सिर्फ़ डॉक्टर और कंपाउंडर के लिए है ताकि कोई बाहर का व्यक्ति या मरीज़ क्लिनिक का डेटा और फोन नंबर न देख सके।'
                  : 'Create a private passcode once for Doctor & Compounder devices so patients or outsiders cannot view clinic records.'
                : lang === 'hi'
                  ? 'मरीज़ों के नंबर और पर्ची सुरक्षित रखने के लिए पहले अपना क्लिनिक पासकोड डालें।'
                  : 'Enter your clinic staff passcode to access live patient queues, Rx slips, and follow-up records.'}
            </p>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="clinic-staff-passcode"
                  className="block text-xs font-medium text-[#0B1F33] mb-1"
                >
                  {requiresSetup
                    ? lang === 'hi'
                      ? 'नया पासकोड (कम से कम 4 अंक/अक्षर)'
                      : 'Create Passcode (min 4 characters)'
                    : lang === 'hi'
                      ? 'क्लिनिक पासकोड'
                      : 'Staff Passcode'}
                </label>
                <div className="relative">
                  <input
                    id="clinic-staff-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete={requiresSetup ? 'new-password' : 'current-password'}
                    value={staffPasscode}
                    onChange={(e) => {
                      setStaffPasscode(e.target.value);
                      setStaffAuthError('');
                    }}
                    placeholder="••••••••"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    onClick={() => setShowPasscode((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#627D98] hover:text-[#0B1F33] cursor-pointer"
                  >
                    {showPasscode ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {requiresSetup && (
                <div>
                  <label
                    htmlFor="clinic-staff-passcode-confirm"
                    className="block text-xs font-medium text-[#0B1F33] mb-1"
                  >
                    {lang === 'hi'
                      ? 'पासकोड दोबारा लिखें'
                      : 'Confirm Passcode'}
                  </label>
                  <input
                    id="clinic-staff-passcode-confirm"
                    type={showPasscode ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={staffPasscodeConfirm}
                    onChange={(e) => {
                      setStaffPasscodeConfirm(e.target.value);
                      setStaffAuthError('');
                    }}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              )}
            </div>

            {staffAuthError && (
              <p
                role="alert"
                className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs font-medium text-[#991B1B]"
              >
                {staffAuthError}
              </p>
            )}

            <button
              type="submit"
              disabled={staffAuthBusy}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {staffAuthBusy
                ? lang === 'hi'
                  ? 'प्रक्रिया चल रही है...'
                  : 'Verifying...'
                : requiresSetup
                  ? lang === 'hi'
                    ? 'पासकोड सेव करें और डेस्क खोलें'
                    : 'Save Passcode & Open Desk'
                  : lang === 'hi'
                    ? 'डेस्क अनलॉक करें'
                    : 'Unlock Staff Desk'}
            </button>

            <div className="pt-3 border-t border-[#D9E2EC] flex items-center justify-between gap-2 text-xs text-[#627D98]">
              <span>
                {lang === 'hi'
                  ? 'मरीज़ की बुकिंग वेबसाइट खुली है:'
                  : 'Public booking website stays open:'}
              </span>
              <button
                type="button"
                onClick={() => switchDesk('site')}
                className="font-semibold text-[#0F766E] hover:underline cursor-pointer shrink-0"
              >
                {lang === 'hi' ? 'पेशेंट वेबसाइट देखें →' : 'Patient Website →'}
              </button>
            </div>
          </form>
        </main>
      )}

      {/* MODE 1: COMPOUNDER / RECEPTION DESK */}
      {workspaceMode === 'compounder' && authChecked && isAuthenticated && (
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <CompounderDesk
            lang={lang}
            visits={visits}
            settings={settings}
            doctorOnlineCount={presence.doctorCount}
            onCreateVisit={createVisit}
            onUpdateVisit={updateVisit}
            onDeleteVisit={deleteVisit}
          />
        </main>
      )}

      {/* MODE 2: DOCTOR CABIN TABLET RX + AUTOMATED FOLLOW-UP DESK */}
      {workspaceMode === 'doctor' && authChecked && isAuthenticated && (
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <TabletRxWorkspace
            lang={lang}
            visits={visits}
            settings={settings}
            compounderOnlineCount={presence.compounderCount}
            onCreateVisit={createVisit}
            onUpdateVisit={updateVisit}
            onDeleteVisit={deleteVisit}
            onResetDemoVisits={resetDemoVisits}
            onSaveSettings={saveSettings}
            onParseVoiceRx={parseVoiceRx}
          />
        </main>
      )}

      {/* MODE 3: PUBLIC CLINIC WEBSITE */}
      {workspaceMode === 'site' && (
        <main className="no-print">
          {/* Hero Section */}
          <section className="bg-[#0B1F33] text-[#F7FAFC]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-12 sm:pt-10 sm:pb-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
                <div className="lg:col-span-5 flex flex-col justify-between py-1 animate-hero-rise">
                  <div>
                    <p className="text-xs font-semibold text-[#2DD4BF] tracking-wide mb-3">
                      {lang === 'hi'
                        ? 'चेतना नगर रोड · एक्सिस बैंक के पास, अनूपपुर (म.प्र.)'
                        : 'Chetna Nagar Rd · Near Axis Bank, Anuppur, MP'}
                    </p>

                    <h1 className="font-display font-bold text-[#F7FAFC] tracking-tight leading-[1.08] [text-wrap:balance] text-[clamp(2.25rem,4vw,3.4rem)]">
                      {lang === 'hi' ? (
                        <>
                          देव{' '}
                          <span className="text-[#2DD4BF]">डेंटल क्लिनिक</span>
                        </>
                      ) : (
                        <>
                          Dev{' '}
                          <span className="text-[#2DD4BF]">Dental Clinic</span>
                        </>
                      )}
                    </h1>

                    <p className="mt-4 text-base leading-relaxed text-[#CBD5E1] max-w-md">
                      {lang === 'hi'
                        ? 'पेनलेस रूट कैनाल (RCT), ज़िरकोनिया कैपिंग, स्केलिंग व ब्रेसेस — हर विज़िट पर WhatsApp डिजिटल पर्ची और 3-दिन पहले रिमाइंडर सुविधा।'
                        : 'Painless rotary root canal, zirconia crowns, digital RVG X-ray & scaling in Anuppur — complete with instant WhatsApp Rx and follow-up alerts.'}
                    </p>

                    <div className="mt-7 flex flex-wrap items-center gap-3.5">
                      <button
                        type="button"
                        onClick={() => navigateToPublicSection('visit')}
                        className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-[#0B1F33] bg-[#2DD4BF] hover:bg-[#5EEAD4] rounded-lg transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {lang === 'hi' ? 'अपॉइंटमेंट बुक करें' : 'Book Dental Visit'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => switchDesk('doctor')}
                        className="inline-flex items-center justify-center px-5 py-3 text-sm font-medium text-[#F7FAFC] bg-[#122A42] hover:bg-[#1B344D] border border-[#244363] rounded-lg transition-colors cursor-pointer"
                      >
                        {lang === 'hi' ? 'टैबलेट Rx डेमो खोलें' : 'Open Tablet Rx Desk'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-8 pt-5 border-t border-[#1B344D] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#CBD5E1] tabular-nums">
                    <span>{CLINIC_CONFIG.hours[lang]}</span>
                  </div>
                </div>

                <div className="lg:col-span-7 animate-hero-rise-delayed">
                  <div className="group h-full min-h-[270px] sm:min-h-[380px] rounded-xl overflow-hidden border border-[#244363] bg-[#122A42]">
                    <ImageWithFallback
                      src={HERO_IMAGE}
                      alt="Dev Dental Clinic reception in Chetna Nagar Road, Anuppur"
                      fallbackLabel={CLINIC_CONFIG.clinicName}
                      className="w-full h-full lg:h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.02]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 4 Pillars Bar */}
            <div className="bg-[#EDF4F5] text-[#0B1F33] border-y border-[#D9E2EC]">
              <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                <div>
                  <p className="text-xs font-bold text-[#0F766E] tabular-nums">01.</p>
                  <p className="mt-1 text-sm font-semibold text-[#0B1F33]">
                    {lang === 'hi' ? 'रोटरी पेनलेस RCT व कैप' : 'Painless Rotary RCT & Crowns'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[#0F766E] tabular-nums">02.</p>
                  <p className="mt-1 text-sm font-semibold text-[#0B1F33]">
                    {lang === 'hi' ? 'ऑटोमैटिक 3-दिन पहले अलर्ट' : 'Auto 3-Day Follow-Up Alerts'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[#0F766E] tabular-nums">03.</p>
                  <p className="mt-1 text-sm font-semibold text-[#0B1F33]">
                    {lang === 'hi' ? 'फोन पर WhatsApp दवा पर्ची' : 'Digital Rx on Patient Phone'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-[#0F766E] tabular-nums">04.</p>
                  <p className="mt-1 text-sm font-semibold text-[#0B1F33]">
                    {lang === 'hi' ? 'ऑटोक्लेव स्टेराइल उपकरण' : 'Class-B Autoclave Hygiene'}
                  </p>
                </div>
              </div>
            </div>

            {/* Marquee */}
            <div
              aria-label="Dental treatments overview"
              className="marquee-wrapper overflow-hidden bg-[#0F766E] text-white py-2.5 border-b border-[#0D5E57]"
            >
              <div className="animate-marquee-track text-xs font-medium tracking-wide">
                {[0, 1].map((dupIndex) => (
                  <div key={dupIndex} className="flex items-center shrink-0">
                    {DENTAL_MARQUEE[lang].map((label) => (
                      <span key={`${dupIndex}-${label}`} className="flex items-center whitespace-nowrap">
                        <span className="px-4">{label}</span>
                        <span aria-hidden="true" className="text-[#5EEAD4]">·</span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Operatory Spotlight */}
          <section className="py-12 sm:py-16 max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center bg-white border border-[#D9E2EC] rounded-xl overflow-hidden">
              <div className="aspect-[4/3] bg-[#EDF4F5] overflow-hidden">
                <ImageWithFallback
                  src={OPERATORY_IMAGE}
                  alt="Clean dental operatory chair and digital dental X-ray monitor at Dev Dental Clinic"
                  fallbackLabel={CLINIC_CONFIG.clinicName}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 sm:p-8 space-y-4">
                <p className="text-xs font-semibold text-[#0F766E]">
                  {lang === 'hi' ? 'आधुनिक डेंटल ऑपरेटरी' : 'Modern Dental Operatory'}
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F33]">
                  {lang === 'hi'
                    ? 'सटीक डेंटल एक्स-रे व डिजिटल पर्ची सिस्टम'
                    : 'Digital Diagnostics & Zero-Confusion Rx'}
                </h2>
                <p className="text-sm leading-relaxed text-[#486581]">
                  {lang === 'hi'
                    ? 'चेकअप के बाद मरीज़ के फोन पर तुरंत दवाइयों की पूरी समय-सारणी और प्रिंटेड पर्ची मिलती है, और रूट कैनाल या कैप की अगली तारीख से 3 दिन पहले WhatsApp पर रिमाइंडर अलर्ट आता है।'
                    : 'After every dental procedure, patients receive a clear medicine schedule straight on WhatsApp (plus printed slip) and a 3-day-prior reminder so root canal or crown appointments are never missed.'}
                </p>
                <button
                  type="button"
                  onClick={() => switchDesk('doctor')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#0F766E] rounded-lg transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {lang === 'hi'
                      ? 'लाइव टैबलेट Rx सिस्टम देखें'
                      : 'Try Live Tablet Rx System'}
                  </span>
                </button>
              </div>
            </div>
          </section>

          {/* Treatments & Fee Schedule */}
          <section id="treatments" className="pb-12 sm:pb-16 max-w-6xl mx-auto px-4 sm:px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#0F766E]">
                  {lang === 'hi' ? 'पारदर्शी डेंटल शुल्क' : 'Transparent Fee Schedule'}
                </p>
                <h2 className="mt-1 font-display text-3xl sm:text-4xl font-bold text-[#0B1F33]">
                  {lang === 'hi' ? 'डेंटल उपचार व फीस सूची' : 'Dental Treatments & Fees'}
                </h2>
              </div>

              <div className="relative w-full md:w-64 shrink-0">
                <Search
                  className="w-4 h-4 text-[#627D98] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={lang === 'hi' ? 'उपचार खोजें...' : 'Search treatments...'}
                  className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-[#D9E2EC] rounded-lg text-[#0B1F33] focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Dental treatment categories"
              className="mt-6 flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#EDF4F5] border border-[#D9E2EC] w-fit max-w-full"
            >
              {(Object.keys(CATEGORY_LABELS) as DentalCategory[]).map((catKey) => (
                <button
                  key={catKey}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === catKey}
                  onClick={() => setActiveCategory(catKey)}
                  className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    activeCategory === catKey
                      ? 'bg-[#0B1F33] text-white'
                      : 'text-[#486581] hover:text-[#0B1F33]'
                  }`}
                >
                  {CATEGORY_LABELS[catKey][lang]}
                </button>
              ))}
            </div>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredServices.map((service) => {
                const isSelected = selectedServiceIds.includes(service.id);
                return (
                  <div
                    key={service.id}
                    className={`p-4 rounded-xl border transition-colors flex items-center justify-between gap-4 ${
                      isSelected
                        ? 'bg-[#EDF4F5] border-[#0F766E]'
                        : 'bg-white border-[#D9E2EC]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-[#627D98] tabular-nums">
                        {CATEGORY_LABELS[service.category][lang]} ·{' '}
                        {service.durationLabel[lang]}
                      </p>
                      <h3 className="mt-0.5 text-sm sm:text-base font-semibold text-[#0B1F33] truncate">
                        {service.name[lang]}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#486581] truncate">
                        {service.description[lang]}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm sm:text-base font-bold text-[#0B1F33] tabular-nums">
                        ₹{service.feeInr.toLocaleString('en-IN')}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleService(service.id)}
                        className={`px-3 py-2 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-[#0B1F33] text-[#2DD4BF]'
                            : 'bg-[#F7FAFC] text-[#0B1F33] border border-[#D9E2EC] hover:border-[#0F766E]'
                        }`}
                      >
                        {isSelected ? (lang === 'hi' ? 'चयनित' : 'Added') : lang === 'hi' ? '+ चुनें' : '+ Select'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Patient Reviews */}
          <section id="reviews" className="bg-white border-t border-[#D9E2EC] py-12 sm:py-16">
            <div className="max-w-6xl mx-auto px-4 sm:px-6">
              <p className="text-xs font-semibold text-[#0F766E]">
                {lang === 'hi' ? 'मरीज़ों के अनुभव' : 'Patient Stories'}
              </p>
              <h2 className="mt-1 font-display text-3xl sm:text-4xl font-bold text-[#0B1F33]">
                {lang === 'hi' ? 'अनूपपुर में मरीज़ों का भरोसा' : 'Trusted Dental Care in Anuppur'}
              </h2>

              <div className="mt-7 grid grid-cols-1 md:grid-cols-3 gap-5">
                {PATIENT_REVIEWS.map((review) => (
                  <blockquote
                    key={review.id}
                    className="p-5 rounded-xl bg-[#F7FAFC] border border-[#D9E2EC] flex flex-col justify-between"
                  >
                    <p className="text-sm leading-relaxed text-[#0B1F33]">
                      “{review.quote[lang]}”
                    </p>
                    <footer className="mt-4 pt-3 border-t border-[#D9E2EC] text-xs text-[#486581]">
                      <p className="font-semibold text-[#0B1F33]">{review.name}</p>
                      <p className="mt-0.5">
                        {review.locality} · {review.treatment[lang]}
                      </p>
                    </footer>
                  </blockquote>
                ))}
              </div>
            </div>
          </section>

          {/* Visit & Patient Appointment Form */}
          <section id="visit" className="bg-[#EDF4F5] border-t border-[#D9E2EC] py-12 sm:py-16">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-5 space-y-5">
                <div>
                  <p className="text-xs font-semibold text-[#0F766E]">
                    {lang === 'hi' ? 'क्लिनिक पता व समय' : 'Clinic Address & Hours'}
                  </p>
                  <h2 className="mt-1 font-display text-3xl font-bold text-[#0B1F33]">
                    {CLINIC_CONFIG.clinicName}
                  </h2>
                </div>

                <div className="p-6 rounded-xl bg-white border border-[#D9E2EC] space-y-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="w-4 h-4 text-[#0F766E] mt-1 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-medium text-[#627D98]">
                        {lang === 'hi' ? 'पता' : 'Address'}
                      </p>
                      <p className="mt-0.5 text-sm font-medium text-[#0B1F33]">
                        {CLINIC_CONFIG.address[lang]}
                      </p>
                      <a
                        href={CLINIC_CONFIG.mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline"
                      >
                        <span>{lang === 'hi' ? 'Google Maps खोलें' : 'Open in Google Maps'}</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 pt-4 border-t border-[#D9E2EC]">
                    <Clock className="w-4 h-4 text-[#0F766E] mt-1 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-medium text-[#627D98]">
                        {lang === 'hi' ? 'OPD समय' : 'Clinic Hours'}
                      </p>
                      <p className="mt-0.5 text-sm font-medium text-[#0B1F33] tabular-nums">
                        {CLINIC_CONFIG.hours[lang]}
                      </p>
                      <p className="mt-1 text-xs text-[#486581]">
                        {CLINIC_CONFIG.sundayHours[lang]}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 pt-4 border-t border-[#D9E2EC]">
                    <Phone className="w-4 h-4 text-[#0F766E] mt-1 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-medium text-[#627D98]">
                        {lang === 'hi' ? 'रिसेप्शन WhatsApp' : 'Reception Desk'}
                      </p>
                      <p className="mt-0.5 text-sm font-medium text-[#0B1F33] tabular-nums">
                        {CLINIC_CONFIG.displayPhone}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7">
                <form
                  onSubmit={handlePrepareBooking}
                  noValidate
                  className="p-6 sm:p-7 rounded-xl bg-white border border-[#D9E2EC] space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D9E2EC]">
                    <h3 className="font-display text-2xl font-bold text-[#0B1F33]">
                      {lang === 'hi' ? 'WhatsApp अपॉइंटमेंट बुक करें' : 'Book Dental Appointment'}
                    </h3>
                    <span className="text-xs font-medium text-[#486581] tabular-nums">
                      {selectedServices.length} selected · ₹{totals.fee.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {selectedServices.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {selectedServices.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleService(s.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0B1F33] bg-[#EDF4F5] rounded-md cursor-pointer"
                        >
                          <span>{s.name[lang]}</span>
                          <Trash2 className="w-3 h-3 text-[#486581]" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="pub-name" className="block text-xs font-medium text-[#0B1F33] mb-1">
                        {lang === 'hi' ? 'नाम *' : 'Patient Name *'}
                      </label>
                      <input
                        id="pub-name"
                        type="text"
                        required
                        value={patientName}
                        onChange={(e) => {
                          setPatientName(e.target.value);
                          setBookingPrepared(false);
                        }}
                        placeholder="Santosh Mishra"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="pub-phone" className="block text-xs font-medium text-[#0B1F33] mb-1">
                        {lang === 'hi' ? 'मोबाइल नंबर *' : 'Mobile Number *'}
                      </label>
                      <input
                        id="pub-phone"
                        type="tel"
                        inputMode="numeric"
                        required
                        value={patientPhone}
                        onChange={(e) => {
                          setPatientPhone(e.target.value);
                          setBookingPrepared(false);
                        }}
                        placeholder="98765 43210"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="pub-date" className="block text-xs font-medium text-[#0B1F33] mb-1">
                        {lang === 'hi' ? 'तारीख' : 'Preferred Date'}
                      </label>
                      <div className="relative">
                        <Calendar className="w-4 h-4 text-[#627D98] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                        <input
                          id="pub-date"
                          type="date"
                          min={getTodayIso()}
                          value={preferredDate}
                          onChange={(e) => {
                            setPreferredDate(e.target.value);
                            setBookingPrepared(false);
                          }}
                          className="w-full pl-9 pr-3 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg tabular-nums"
                        />
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs font-medium text-[#0B1F33] mb-1">
                        {lang === 'hi' ? 'समय चुनें' : 'Time Slot'}
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {OPD_SLOTS.map((slot) => (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => {
                              setPreferredSlot(slot);
                              setBookingPrepared(false);
                            }}
                            className={`px-2 py-2 text-xs font-medium rounded-lg border tabular-nums cursor-pointer ${
                              preferredSlot === slot
                                ? 'bg-[#0B1F33] text-[#2DD4BF] border-[#0B1F33]'
                                : 'bg-[#F7FAFC] text-[#0B1F33] border-[#D9E2EC]'
                            }`}
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <input
                    type="text"
                    aria-label="Tooth pain or concern"
                    value={patientConcern}
                    onChange={(e) => {
                      setPatientConcern(e.target.value);
                      setBookingPrepared(false);
                    }}
                    placeholder={
                      lang === 'hi'
                        ? 'दांत में दर्द / समस्या लिखें (वैकल्पिक)'
                        : 'Tooth concern (optional, e.g., pain in lower molar)'
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAFC] border border-[#D9E2EC] rounded-lg"
                  />

                  {formError && (
                    <p role="alert" className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] text-xs font-medium text-[#991B1B]">
                      {formError}
                    </p>
                  )}

                  {!bookingPrepared ? (
                    <button
                      type="submit"
                      className="w-full py-3 px-6 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-lg transition-colors cursor-pointer"
                    >
                      {lang === 'hi' ? 'WhatsApp बुकिंग तैयार करें' : 'Prepare WhatsApp Appointment'}
                    </button>
                  ) : (
                    <div className="p-4 rounded-xl bg-[#EDF4F5] border border-[#0F766E] space-y-3">
                      <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F33]">
                        <Check className="w-4 h-4 text-[#0F766E]" aria-hidden="true" />
                        <span>{lang === 'hi' ? 'संदेश तैयार है' : 'Ready to send on WhatsApp'}</span>
                      </div>
                      <pre className="p-3 rounded-lg bg-white border border-[#D9E2EC] text-xs text-[#486581] whitespace-pre-wrap font-sans">
                        {whatsappBookingMessage}
                      </pre>
                      <div className="flex flex-wrap gap-3">
                        <a
                          href={`https://wa.me/${CLINIC_CONFIG.whatsappNumber}?text=${encodeURIComponent(
                            whatsappBookingMessage
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F766E] hover:bg-[#0D5E57] rounded-lg"
                        >
                          <MessageCircle className="w-4 h-4" aria-hidden="true" />
                          <span>{lang === 'hi' ? 'WhatsApp पर भेजें' : 'Send via WhatsApp'}</span>
                        </a>
                        <button
                          type="button"
                          onClick={handleCopyMessage}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#0B1F33] bg-white border border-[#D9E2EC] rounded-lg cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{copiedMessage ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </form>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Quiet Footer */}
      <footer className="no-print bg-[#0B1F33] text-[#CBD5E1] border-t border-[#1B344D] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <p className="font-display text-lg font-bold text-white">
              {CLINIC_CONFIG.clinicName}
            </p>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              {CLINIC_CONFIG.address[lang]}
            </p>
          </div>
          <p className="text-xs text-[#94A3B8]">
            © {new Date().getFullYear()} {CLINIC_CONFIG.clinicName}
          </p>
        </div>
      </footer>
    </div>
  );
}
