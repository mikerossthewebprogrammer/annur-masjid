// Bengali numeral + formatting helpers, and all static UI strings in Bangla.
// Arabic strings are intentionally left in Arabic per the design.

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

/** Convert any Western digits in a string to Bengali digits. */
export function toBn(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)])
}

/**
 * Format a whole-taka amount using the South-Asian (lakh/crore) grouping
 * — e.g. 184600 -> "১,৮৪,৬০০" — then prefix the ৳ sign.
 * `signed` prepends + / − for income vs expense.
 */
export function formatTk(amount: number, opts: { signed?: boolean; sign?: 'in' | 'out' } = {}): string {
  const abs = Math.abs(Math.round(amount))
  const grouped = groupIndian(abs)
  const bn = toBn(grouped)
  if (opts.signed && opts.sign) {
    const s = opts.sign === 'in' ? '+ ' : '− '
    return `${s}৳${bn}`
  }
  return `৳${bn}`
}

/** South-Asian digit grouping: last 3 digits, then pairs. 1234567 -> 12,34,567 */
function groupIndian(n: number): string {
  const s = String(n)
  if (s.length <= 3) return s
  const last3 = s.slice(-3)
  const rest = s.slice(0, -3)
  return rest.replace(/\B(?=(\d\d)+(?!\d))/g, ',') + ',' + last3
}

// Bengali month names, index 0 = January.
export const BN_MONTHS = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
]

/** ISO 'YYYY-MM-DD' -> "০৮ জুলাই ২০২৬" */
export function formatDateBn(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${toBn(String(d).padStart(2, '0'))} ${BN_MONTHS[m - 1]} ${toBn(y)}`
}

/** ISO 'YYYY-MM' -> "জুলাই ২০২৬" */
export function formatMonthBn(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${BN_MONTHS[m - 1]} ${toBn(y)}`
}

// -------- All UI copy, in Bangla --------
export const T = {
  masjidNameAr: 'مسجد سونارغاون سركارباري الجامع',
  masjidNameBn: 'সোনারগাঁও সরকারবাড়ী জামে মসজিদ',
  salamAr: 'السلام عليكم ورحمة الله',
  menu: 'মেনু',

  // Home / hero
  bismillahAr: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
  bismillahBn: 'পরম করুণাময় ও অসীম দয়ালু আল্লাহর নামে',
  heroTitleBn: 'সোনারগাঁও সরকারবাড়ী\nজামে মসজিদ',
  heroDesc:
    'আল্লাহর ঘর এবং আমাদের মহল্লার আপন ঠিকানা — সোনারগাঁওয়ে নামাজ, শিক্ষা ও ঐক্যের এক স্থান।',

  // Prayer
  prayerTimesAr: 'الصلاة',
  prayerTimes: 'নামাজের সময়সূচি',
  today: 'আজ · সোনারগাঁও',
  jumuahKhutbah: 'জুমার খুতবা',

  // Leadership
  leadershipAr: 'إدارة المسجد',
  leadership: 'পরিচালনা কমিটি',
  president: 'সভাপতি',
  secretary: 'সাধারণ সম্পাদক',
  treasurer: 'কোষাধ্যক্ষ',
  committeeMembers: 'সদস্যাগণ',

  // Guidelines
  guidelinesAr: 'آداب المسجد',
  guidelines: 'মসজিদের নিয়মাবলি ও আচরণবিধি',

  // Contact
  contactAr: 'تواصل معنا',
  contact: 'যোগাযোগ ও ঠিকানা',
  mapTitle: 'সোনারগাঁও সরকারবাড়ী জামে মসজিদের অবস্থান',
  mapDescription: 'অক্ষাংশ ২৪.৭০৭৬১৪ এবং দ্রাঘিমাংশ ৯০.২০৪৮৫০-এ সোনারগাঁও সরকারবাড়ী জামে মসজিদের অবস্থান।',
  mapInteractiveLabel: 'স্যাটেলাইট মানচিত্র',
  mapOpenAction: 'দিকনির্দেশনা নিন',
  mapOpenLabel: 'সোনারগাঁও সরকারবাড়ী জামে মসজিদের ইন্টার‌্যাক্টিভ মানচিত্র',
  mapDirectionsLabel: 'গুগল ম্যাপে সোনারগাঁও সরকারবাড়ী জামে মসজিদে যাওয়ার দিকনির্দেশনা দেখুন',
  addressLabel: 'ঠিকানা',
  addressValue: 'সরকারবাড়ী, সোনারগাঁও, মুক্তাগাছা, ময়মনসিংহ',
  phoneLabel: 'ফোন',
  phoneValue: '০১৭২৯১৭৪৩৭৬',
  emailLabel: 'ইমেইল',
  emailValue: 'sarkarbarimasjid@gmail.com',
  barakAr: 'بارك الله فيكم',
  barakBn: 'আল্লাহ আপনাদের বরকত দান করুন',

  // Accounts
  accountsAr: 'حسابات المسجد',
  accounts: 'মসজিদের হিসাব',
  accountsUpdated: 'পূর্ণ স্বচ্ছতা · সরাসরি হিসাব থেকে হালনাগাদ',
  accountsUpdatedOn: (date: string) => `পূর্ণ স্বচ্ছতা · ${formatDateBn(date)} পর্যন্ত হালনাগাদ`,
  currentBalance: 'বর্তমান ব্যালেন্স',
  balanceNote: 'সমস্ত অর্থ মসজিদের হিসাবে সংরক্ষিত',
  donations: 'আয়',
  expenses: 'ব্যয়',
  loanDue: 'বকেয়া ঋণ',
  thisMonth: 'এই মাসে',
  forConstruction: 'নির্মাণ',
  transactionHistory: 'লেনদেনের ইতিহাস',
  incomeExpense: 'আয় ও ব্যয়',
  whoDonated: 'কে কত দিয়েছেন',
  donorsAr: 'المتبرعون',
  accountsFooter:
    'হিসাব প্রতি মাসে কমিটি কর্তৃক পর্যালোচনা করা হয় এবং যেকোনো সদস্যের অনুরোধে উন্মুক্ত।',

  // Accounts — filter panel (new)
  filterTitle: 'লেনদেন ফিল্টার করুন',
  filterType: 'ধরন',
  typeAll: 'সব',
  typeIn: 'আয়',
  typeOut: 'ব্যয়',
  filterRange: 'সময়সীমা',
  rangeAll: 'সব সময়',
  rangeMonth: 'মাস',
  rangeDate: 'নির্দিষ্ট তারিখ',
  rangeCustom: 'কাস্টম সীমা',
  fromDate: 'শুরু',
  toDate: 'শেষ',
  searchLabel: 'অনুসন্ধান',
  searchPlaceholder: 'বিবরণ বা নাম লিখুন…',
  reset: 'রিসেট',
  showingCount: (n: number, total: number) => `${toBn(total)} টির মধ্যে ${toBn(n)} টি দেখানো হচ্ছে`,
  totalIn: 'মোট আয়',
  totalOut: 'মোট ব্যয়',
  net: 'নিট',
  noResults: 'এই ফিল্টারে কোনো লেনদেন পাওয়া যায়নি।',

  // Activities
  activitiesAr: 'أنشطة المسجد',
  activities: 'কার্যক্রম ও অনুষ্ঠান',
  regularPrograms: 'নিয়মিত কার্যক্রম',
  ongoingProject: 'পরিকল্পনাধীন প্রকল্প',
  projectTitle: 'নতুন মসজিদ নির্মাণ — পরিকল্পনা পর্যায়',
  projectDesc:
    'নতুন মসজিদ নির্মাণের প্রাথমিক পরিকল্পনা চলছে। নকশা, সম্ভাব্য ব্যয় ও কাজের সময়সূচি চূড়ান্ত হওয়ার পর পরবর্তী কার্যক্রম জানানো হবে।',
  fundraisingNotStarted: 'তহবিল সংগ্রহ এখনো শুরু হয়নি',
  fundraisingStatusDesc: 'এই প্রকল্পের নির্মাণ তহবিলে বর্তমানে কোনো অর্থ নেই।',
  projectDetailsComing: 'পরিকল্পনা চূড়ান্ত হলে বিস্তারিত প্রকাশ করা হবে',

  // Donate
  donateAr: 'الصدقة والزكاة',
  donate: 'দান করুন',
  supportMasjid: 'মসজিদকে সহায়তা করুন',
  ayahAr: 'مَّن ذَا الَّذِي يُقْرِضُ اللَّهَ قَرْضًا حَسَنًا',
  ayahBn: '“কে আছে যে আল্লাহকে উত্তম ঋণ দেবে…” — সূরা আল-বাকারা ২:২৪৫',
  chooseAmount: 'পরিমাণ নির্বাচন করুন',
  amountOther: 'অন্যান্য',
  copy: 'কপি',
  copied: 'কপি হয়েছে ✓',
  bkashSub: 'সেন্ড মানি / মার্চেন্ট',
  bkashNumber: 'বিকাশ নম্বর',
  jazakAr: 'جزاكم الله خيرًا',
  jazakBn: 'আল্লাহ আপনাদের উত্তম প্রতিদান দিন',

  // Nav
  navHome: 'হোম',
  navActivities: 'কার্যক্রম',
  navAccounts: 'হিসাব',
  navFamilies: 'চাঁদা',
  navDonate: 'দান করুন',

  // ---- Public family contribution roster ----
  familiesTitle: 'পরিবার ও চাঁদা',
  familiesTitleAr: 'الاشتراكات',
  familiesSubtitle: 'মহল্লার প্রতিটি পরিবারের বার্ষিক চাঁদার হিসাব',
  familiesSearch: 'নাম, কোড বা ফোন দিয়ে খুঁজুন…',
  familiesAllStatuses: 'সব অবস্থা',
  familiesAllTiers: 'সব হার',
  familiesAllHouses: 'সব বাড়ি',
  familiesEmpty: 'এই শর্তে কোনো পরিবার পাওয়া যায়নি।',
  familiesLoadError: 'পরিবারের তালিকা লোড করা যায়নি।',
  familiesBack: '← পরিবারের তালিকা',
  familiesPayments: 'জমার বিবরণ',
  familiesNoPayments: 'এখনও কোনো জমা হয়নি।',
  familiesNoPhone: 'ফোন নেই',
  familiesCount: (shown: number, total: number) => `${toBn(total)} টি পরিবারের মধ্যে ${toBn(shown)} টি`,

  // ---- Dashboard / auth ----
  dashboard: 'ড্যাশবোর্ড',
  login: 'লগইন',
  logout: 'লগআউট',
  username: 'ইউজারনেম',
  password: 'পাসওয়ার্ড',
  loginTitle: 'ড্যাশবোর্ড লগইন',
  loginSubtitle: 'পরিচালনা কমিটির জন্য',
  loginButton: 'প্রবেশ করুন',
  loggingIn: 'প্রবেশ করা হচ্ছে…',
  backToSite: '← ওয়েবসাইটে ফিরুন',
  roleAdmin: 'অ্যাডমিন',
  roleEditor: 'এডিটর',

  tabTransactions: 'লেনদেন',
  tabOverview: 'সারসংক্ষেপ',
  tabFamilies: 'পরিবার ও চাঁদা',
  tabDocuments: 'রসিদ ও বিল',
  tabAudit: 'পরিবর্তনের ইতিহাস',
  tabPrayer: 'নামাজের সময়',
  tabUsers: 'ব্যবহারকারী',

  // Transaction admin
  addTransaction: 'নতুন লেনদেন',
  editTransaction: 'লেনদেন সম্পাদনা',
  fieldDate: 'তারিখ',
  fieldType: 'ধরন',
  fieldCategory: 'খাত',
  fieldDesc: 'বিবরণ',
  fieldParty: 'উৎস / প্রাপক',
  fieldAmount: 'পরিমাণ (৳)',
  fieldVisibility: 'জনসম্মুখে দেখাবে',
  visibilityPublic: 'হ্যাঁ, জনসম্মুখে',
  visibilityPrivate: 'না, শুধু ড্যাশবোর্ডে',
  save: 'সংরক্ষণ',
  saving: 'সংরক্ষণ হচ্ছে…',
  cancel: 'বাতিল',
  edit: 'সম্পাদনা',
  del: 'মুছুন',
  confirmDelete: 'এই লেনদেন মুছে ফেলবেন?',
  confirmVoid: 'এই লেনদেন বাতিল করবেন? ইতিহাস সংরক্ষিত থাকবে।',
  loadError: 'তথ্য লোড করা যায়নি। সার্ভার সংযোগ পরীক্ষা করুন।',
  retry: 'আবার চেষ্টা করুন',
  saved: 'সংরক্ষিত হয়েছে ✓',

  // Users admin
  addUser: 'নতুন ব্যবহারকারী',
  role: 'ভূমিকা',
  status: 'অবস্থা',
  activeLabel: 'সক্রিয়',
  inactiveLabel: 'নিষ্ক্রিয়',
  deactivate: 'নিষ্ক্রিয় করুন',
  activate: 'সক্রিয় করুন',
  resetPassword: 'পাসওয়ার্ড রিসেট',
  createdAt: 'তৈরি',

  // Prayer admin
  prayerAdminNote: 'নামাজের সময় ও নোট হালনাগাদ করুন। এটি হোম পেজে দেখানো হবে।',
  fieldTime: 'সময়',
  fieldNote: 'নোট',
  fieldPeriod: 'বেলা',
  jumuahTime: 'জুমার খুতবার সময়',

  // Change password
  changePassword: 'পাসওয়ার্ড পরিবর্তন',
  currentPassword: 'বর্তমান পাসওয়ার্ড',
  newPassword: 'নতুন পাসওয়ার্ড',
} as const
