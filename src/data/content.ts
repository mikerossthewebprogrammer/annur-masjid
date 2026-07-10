import { T } from '../i18n'

// Prayer schedule. `period` is the natural Bangla time-of-day word; `time` is
// the clock value (Western digits — i18n.toBn converts at render time).
export const prayers = [
  { name: 'ফজর', ar: 'الفجر', period: 'ভোর', time: '4:42', note: 'ইকামত ৫:০৫' },
  { name: 'যোহর', ar: 'الظهر', period: 'দুপুর', time: '12:10', note: 'ইকামত ১২:৩০' },
  { name: 'আসর', ar: 'العصر', period: 'বিকাল', time: '4:20', note: 'পরবর্তী নামাজ', next: true },
  { name: 'মাগরিব', ar: 'المغرب', period: 'সন্ধ্যা', time: '6:32', note: 'সূর্যাস্তে' },
  { name: 'এশা', ar: 'العشاء', period: 'রাত', time: '7:50', note: 'ইকামত ৮:১০' },
]

export const members = [
  { role: 'সহ-সভাপতি', name: T.tba, ar: 'ن' },
  { role: 'কোষাধ্যক্ষ', name: T.tba, ar: 'خ' },
  { role: 'যুগ্ম সম্পাদক', name: T.tba, ar: 'م' },
  { role: 'ইমাম', name: T.tba, ar: 'إ' },
  { role: 'মুয়াজ্জিন', name: T.tba, ar: 'ؤ' },
  { role: 'কার্যনির্বাহী সদস্য', name: T.tba, ar: 'ع' },
]

export const guidelines = [
  'মসজিদে সর্বদা নীরবতা, পরিচ্ছন্নতা ও শ্রদ্ধা বজায় রাখুন।',
  'নামাজের স্থানে প্রবেশের আগে সঠিকভাবে অজু করুন।',
  'নামাজ ও বয়ানের সময় মোবাইল ফোন নীরব রাখুন।',
  'জামাতের প্রথম কাতার আগে পূর্ণ করুন এবং কাতার সোজা রাখুন।',
  'শিশুরা স্বাগত; অভিভাবকগণ নামাজের সময় শান্ত পরিবেশ নিশ্চিত করুন।',
  'সমস্ত তহবিল স্বচ্ছভাবে পরিচালিত হয় এবং প্রতি মাসে মহল্লাকে জানানো হয়।',
  'কমিটির সিদ্ধান্ত শূরা — পারস্পরিক পরামর্শের ভিত্তিতে নেওয়া হয়।',
].map((text, i) => ({ text, n: i + 1 }))

// Top donors (aggregate view shown on the Accounts screen).
export const donors = [
  { name: 'ভাই করিম', purpose: 'নির্মাণ তহবিল', amount: 50000 },
  { name: 'নাম প্রকাশে অনিচ্ছুক', purpose: 'সাধারণ তহবিল', amount: 25000 },
  { name: 'জামাত', purpose: 'জুমার সংগ্রহ', amount: 12450 },
  { name: 'সোনারগাঁও যুব সংঘ', purpose: 'রমজান কার্যক্রম', amount: 8000 },
  { name: 'মোঃ রহমান', purpose: 'সদকা', amount: 5000 },
]

export const activities = [
  { day: 'শুক্র', when: 'সাপ্তাহিক', tag: 'জামাত', title: 'জুমার খুতবা ও নামাজ', desc: 'প্রধান সাপ্তাহিক সমাবেশ, খুতবা দুপুর ১:১৫ মিনিটে।' },
  { day: 'প্রতিদিন', when: 'ফজরের পর', tag: 'তালিম', title: 'সকালের তালিম', desc: 'ফজরের পর কুরআন ও সুন্নাহ নিয়ে সংক্ষিপ্ত দৈনিক পাঠ।' },
  { day: 'শনি', when: 'শনি–বুধ', tag: 'শিক্ষা', title: 'শিশুদের কুরআন মক্তব', desc: 'শিশুদের জন্য কুরআন তিলাওয়াত ও ইসলামি শিক্ষা, বিকাল ৫:০০।' },
  { day: '২৮', when: 'মাসিক', tag: 'বয়ান', title: 'মাসিক ইসলামি বয়ান', desc: 'প্রতি মাসের শেষ শুক্রবারে অতিথি আলেমের বয়ান।' },
]

export const menuItems = [
  { label: T.navHome, ar: 'الرئيسية', screen: 'home' as const },
  { label: T.prayerTimes, ar: 'الصلاة', screen: 'home' as const },
  { label: T.activities, ar: 'الأنشطة', screen: 'activities' as const },
  { label: `${T.navAccounts} ও অর্থ`, ar: 'الحسابات', screen: 'accounts' as const },
  { label: T.donate, ar: 'الصدقة', screen: 'donate' as const },
  { label: 'পরিচালনা', ar: 'الإدارة', screen: 'home' as const },
]

export const amountPresets = [500, 1000, 2500, 5000, 10000]

export const projectRaised = 620000
export const projectGoal = 1000000

// Headline figures for the Accounts balance hero.
export const balance = 184600
export const loanDue = 40000
