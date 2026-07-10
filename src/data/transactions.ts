// Seed transaction ledger. This is the single source of truth the Accounts
// screen filters over. Phase 2 (admin entry + DB) replaces this array with a
// data-layer call, but the shape stays the same.

export type TxnType = 'in' | 'out'

export interface Txn {
  id: string
  date: string // ISO 'YYYY-MM-DD'
  type: TxnType
  category: string // Bangla
  desc: string // Bangla
  by: string // Bangla (donor / payee / source)
  amount: number // whole taka, always positive
  visibility?: 'public' | 'private'
  sourceType?: 'general' | 'manual' | 'family_contribution' | 'contribution'
  familyId?: number | null
  paymentId?: string | number | null
}

export function isFamilyContributionTxn(transaction: Pick<Txn, 'sourceType'>): boolean {
  return transaction.sourceType === 'family_contribution' || transaction.sourceType === 'contribution'
}

// Spans Jan–Jul 2026 so month / date / custom-range filtering is meaningful.
export const transactions: Txn[] = [
  { id: 't34', date: '2026-07-08', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 12450 },
  { id: 't33', date: '2026-07-06', type: 'out', category: 'ইউটিলিটি', desc: 'বিদ্যুৎ বিল', by: 'ইউটিলিটি', amount: 3200 },
  { id: 't32', date: '2026-07-05', type: 'in', category: 'বিকাশ অনুদান', desc: 'অনুদান (বিকাশ)', by: 'মোঃ রহমান', amount: 5000 },
  { id: 't31', date: '2026-07-03', type: 'out', category: 'সম্মানী', desc: 'ইমামের সম্মানী', by: 'মাসিক বেতন', amount: 15000 },
  { id: 't30', date: '2026-07-01', type: 'in', category: 'সাধারণ অনুদান', desc: 'সাধারণ অনুদান', by: 'নাম প্রকাশে অনিচ্ছুক', amount: 25000 },

  { id: 't29', date: '2026-06-28', type: 'out', category: 'রক্ষণাবেক্ষণ', desc: 'পরিষ্কার সামগ্রী', by: 'রক্ষণাবেক্ষণ', amount: 1150 },
  { id: 't28', date: '2026-06-25', type: 'in', category: 'নির্মাণ তহবিল', desc: 'নির্মাণ তহবিল', by: 'ভাই করিম', amount: 50000 },
  { id: 't27', date: '2026-06-20', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 10900 },
  { id: 't26', date: '2026-06-14', type: 'out', category: 'ইউটিলিটি', desc: 'পানির বিল', by: 'ইউটিলিটি', amount: 850 },
  { id: 't25', date: '2026-06-13', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 11200 },
  { id: 't24', date: '2026-06-05', type: 'out', category: 'সম্মানী', desc: 'ইমামের সম্মানী', by: 'মাসিক বেতন', amount: 15000 },
  { id: 't23', date: '2026-06-03', type: 'in', category: 'সদকা', desc: 'সদকা', by: 'সোনারগাঁও যুব সংঘ', amount: 8000 },
  { id: 't22', date: '2026-06-01', type: 'out', category: 'নির্মাণ সামগ্রী', desc: 'রড ও সিমেন্ট', by: 'সরবরাহকারী', amount: 32000 },

  { id: 't21', date: '2026-05-30', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 9800 },
  { id: 't20', date: '2026-05-22', type: 'in', category: 'সাধারণ অনুদান', desc: 'সাধারণ অনুদান', by: 'হাজী আব্দুল্লাহ', amount: 20000 },
  { id: 't19', date: '2026-05-18', type: 'out', category: 'ইউটিলিটি', desc: 'বিদ্যুৎ বিল', by: 'ইউটিলিটি', amount: 3050 },
  { id: 't18', date: '2026-05-09', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 10450 },
  { id: 't17', date: '2026-05-05', type: 'out', category: 'সম্মানী', desc: 'ইমামের সম্মানী', by: 'মাসিক বেতন', amount: 15000 },
  { id: 't16', date: '2026-05-02', type: 'out', category: 'রক্ষণাবেক্ষণ', desc: 'ফ্যান মেরামত', by: 'রক্ষণাবেক্ষণ', amount: 2400 },

  { id: 't15', date: '2026-04-24', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 9600 },
  { id: 't14', date: '2026-04-17', type: 'in', category: 'নির্মাণ তহবিল', desc: 'নির্মাণ তহবিল', by: 'ব্যবসায়ী সমিতি', amount: 40000 },
  { id: 't13', date: '2026-04-10', type: 'out', category: 'ইউটিলিটি', desc: 'বিদ্যুৎ বিল', by: 'ইউটিলিটি', amount: 2900 },
  { id: 't12', date: '2026-04-05', type: 'out', category: 'সম্মানী', desc: 'ইমামের সম্মানী', by: 'মাসিক বেতন', amount: 15000 },
  { id: 't11', date: '2026-04-01', type: 'in', category: 'সদকা', desc: 'সদকা', by: 'নাম প্রকাশে অনিচ্ছুক', amount: 6000 },

  { id: 't10', date: '2026-03-27', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 8900 },
  { id: 't09', date: '2026-03-20', type: 'in', category: 'রমজান কার্যক্রম', desc: 'ইফতার তহবিল', by: 'একাধিক দাতা', amount: 35000 },
  { id: 't08', date: '2026-03-15', type: 'out', category: 'রমজান কার্যক্রম', desc: 'ইফতার সামগ্রী', by: 'বাজার', amount: 28000 },
  { id: 't07', date: '2026-03-10', type: 'out', category: 'ইউটিলিটি', desc: 'বিদ্যুৎ বিল', by: 'ইউটিলিটি', amount: 3400 },
  { id: 't06', date: '2026-03-05', type: 'out', category: 'সম্মানী', desc: 'ইমামের সম্মানী', by: 'মাসিক বেতন', amount: 15000 },

  { id: 't05', date: '2026-02-21', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 8200 },
  { id: 't04', date: '2026-02-14', type: 'in', category: 'সাধারণ অনুদান', desc: 'সাধারণ অনুদান', by: 'ভাই ইউসুফ', amount: 15000 },
  { id: 't03', date: '2026-02-06', type: 'out', category: 'ইউটিলিটি', desc: 'বিদ্যুৎ বিল', by: 'ইউটিলিটি', amount: 2750 },
  { id: 't02', date: '2026-01-24', type: 'in', category: 'জুমার সংগ্রহ', desc: 'জুমার সংগ্রহ', by: 'জামাত', amount: 7900 },
  { id: 't01', date: '2026-01-10', type: 'out', category: 'সম্মানী', desc: 'ইমামের সম্মানী', by: 'মাসিক বেতন', amount: 15000 },
]

/** Distinct 'YYYY-MM' keys present in the ledger, newest first. */
export function availableMonths(list: Txn[] = transactions): string[] {
  const set = new Set(list.map((t) => t.date.slice(0, 7)))
  return [...set].sort().reverse()
}
