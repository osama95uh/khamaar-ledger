import type { ChickSale, Expense, Flock, IncubatorBatch } from '../types/farm.ts';

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function daysElapsed(startDateStr: string): number {
  const [y, m, d] = startDateStr.split('-').map(Number);
  const start = Date.UTC(y, (m || 1) - 1, d || 1);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.floor((today - start) / 86400000));
}

export function weeksElapsed(startDateStr: string): number {
  return Math.floor(daysElapsed(startDateStr) / 7);
}

export function formatTaka(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}৳${Math.abs(rounded).toLocaleString('en-IN')}`;
}

export function formatDateShort(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0].slice(2)}`;
}

export interface BatchTimeline {
  currentDay: number;
  totalDays: number;
  progressPct: number;
  candling1Date: string;
  lockdownDayNum: number;
  lockdownDate: string;
  hatchDate: string;
  daysLeft: number;
  upcomingAlert: 'candling' | 'lockdown' | 'hatch_ready' | null;
}

export function getBatchTimeline(batch: IncubatorBatch): BatchTimeline {
  const totalDays = batch.incubationDays || (batch.species === 'duck' ? 28 : 21);
  const currentDay = daysElapsed(batch.setDate);
  const lockdownDayNum = batch.species === 'duck' || totalDays >= 26 ? totalDays - 3 : 18;
  const candling1Date = addDaysISO(batch.setDate, 7);
  const lockdownDate = addDaysISO(batch.setDate, lockdownDayNum);
  const hatchDate = addDaysISO(batch.setDate, totalDays);
  const daysLeft = Math.max(0, totalDays - currentDay);
  const progressPct = Math.min(100, Math.round((currentDay / totalDays) * 100));

  let upcomingAlert: BatchTimeline['upcomingAlert'] = null;
  if (batch.status === 'incubating') {
    if (currentDay >= totalDays - 1) {
      upcomingAlert = 'hatch_ready';
    } else if (currentDay >= lockdownDayNum - 1 && currentDay <= lockdownDayNum + 1) {
      upcomingAlert = 'lockdown';
    } else if (currentDay >= 6 && currentDay <= 8) {
      upcomingAlert = 'candling';
    }
  }

  return {
    currentDay,
    totalDays,
    progressPct,
    candling1Date,
    lockdownDayNum,
    lockdownDate,
    hatchDate,
    daysLeft,
    upcomingAlert,
  };
}

export interface HatchRates {
  fertileEggs: number;
  fertilityRatePct: number;
  hatchOfFertilePct: number;
  overallHatchRatePct: number;
}

export function calculateHatchRates(
  eggsSet: number,
  infertile: number,
  hatched: number
): HatchRates {
  if (eggsSet <= 0) {
    return { fertileEggs: 0, fertilityRatePct: 0, hatchOfFertilePct: 0, overallHatchRatePct: 0 };
  }
  const fertileEggs = Math.max(0, eggsSet - infertile);
  const fertilityRatePct = Math.round((fertileEggs / eggsSet) * 1000) / 10;
  const hatchOfFertilePct =
    fertileEggs > 0 ? Math.round((hatched / fertileEggs) * 1000) / 10 : 0;
  const overallHatchRatePct = Math.round((hatched / eggsSet) * 1000) / 10;

  return {
    fertileEggs,
    fertilityRatePct,
    hatchOfFertilePct,
    overallHatchRatePct,
  };
}

export interface MonthlySummaryRow {
  month: string;
  revenue: number;
  expenses: number;
  net: number;
}

export function buildMonthlyPnL(sales: ChickSale[], expenses: Expense[]): MonthlySummaryRow[] {
  const map = new Map<string, { revenue: number; expenses: number }>();

  for (const s of sales) {
    const month = s.saleDate.slice(0, 7);
    const cur = map.get(month) ?? { revenue: 0, expenses: 0 };
    cur.revenue += s.totalAmount;
    map.set(month, cur);
  }
  for (const e of expenses) {
    const month = e.expenseDate.slice(0, 7);
    const cur = map.get(month) ?? { revenue: 0, expenses: 0 };
    cur.expenses += e.amount;
    map.set(month, cur);
  }

  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-6)
    .map(([month, val]) => ({
      month,
      revenue: Math.round(val.revenue),
      expenses: Math.round(val.expenses),
      net: Math.round(val.revenue - val.expenses),
    }));
}

export interface BatchPnLRow {
  batch: IncubatorBatch;
  eggCost: number;
  feedCost: number;
  electricityCost: number;
  otherCost: number;
  totalCost: number;
  chicksSold: number;
  totalSales: number;
  collectedSales: number;
  dueSales: number;
  netProfit: number;
  costPerHatchedChick: number | null;
}

export function buildBatchPnL(
  batches: IncubatorBatch[],
  sales: ChickSale[],
  expenses: Expense[]
): BatchPnLRow[] {
  return batches.map((batch) => {
    const batchExpenses = expenses.filter((e) => e.batchId === batch.id);
    let eggCost = 0;
    let feedCost = 0;
    let electricityCost = 0;
    let otherCost = 0;

    for (const exp of batchExpenses) {
      if (exp.category === 'egg_purchase') eggCost += exp.amount;
      else if (exp.category === 'feed') feedCost += exp.amount;
      else if (exp.category === 'electricity') electricityCost += exp.amount;
      else otherCost += exp.amount;
    }

    const totalCost = Math.round((eggCost + feedCost + electricityCost + otherCost) * 100) / 100;

    const batchSales = sales.filter((s) => s.batchId === batch.id);
    const chicksSold = batchSales.reduce((sum, s) => sum + s.quantity, 0);
    const totalSales = Math.round(batchSales.reduce((sum, s) => sum + s.totalAmount, 0) * 100) / 100;
    const collectedSales = Math.round(batchSales.reduce((sum, s) => sum + s.paidAmount, 0) * 100) / 100;
    const dueSales = Math.max(0, Math.round((totalSales - collectedSales) * 100) / 100);
    const netProfit = Math.round((totalSales - totalCost) * 100) / 100;
    const costPerHatchedChick =
      batch.hatchedChicks > 0 ? Math.round((totalCost / batch.hatchedChicks) * 100) / 100 : null;

    return {
      batch,
      eggCost: Math.round(eggCost),
      feedCost: Math.round(feedCost),
      electricityCost: Math.round(electricityCost),
      otherCost: Math.round(otherCost),
      totalCost: Math.round(totalCost),
      chicksSold,
      totalSales: Math.round(totalSales),
      collectedSales: Math.round(collectedSales),
      dueSales: Math.round(dueSales),
      netProfit: Math.round(netProfit),
      costPerHatchedChick,
    };
  });
}

export interface FlockPnLRow {
  flock: Flock;
  feedCost: number;
  birdPurchaseCost: number;
  medicineCost: number;
  otherCost: number;
  totalCost: number;
  soldQuantity: number;
  totalSales: number;
  collectedSales: number;
  dueSales: number;
  netProfit: number;
  aliveBirds: number;
  costPerBird: number | null;
}

export function buildFlockPnL(
  flocks: Flock[],
  sales: ChickSale[],
  expenses: Expense[]
): FlockPnLRow[] {
  return flocks.map((flock) => {
    const flockExpenses = expenses.filter((e) => e.flockId === flock.id);
    let feedCost = 0;
    let birdPurchaseCost = 0;
    let medicineCost = 0;
    let otherCost = 0;

    for (const exp of flockExpenses) {
      if (exp.category === 'feed') feedCost += exp.amount;
      else if (exp.category === 'bird_purchase') birdPurchaseCost += exp.amount;
      else if (exp.category === 'medicine') medicineCost += exp.amount;
      else otherCost += exp.amount;
    }

    const totalCost =
      Math.round((feedCost + birdPurchaseCost + medicineCost + otherCost) * 100) / 100;

    const flockSales = sales.filter((s) => s.flockId === flock.id);
    const soldQuantity = flockSales.reduce((sum, s) => sum + s.quantity, 0);
    const totalSales = Math.round(flockSales.reduce((sum, s) => sum + s.totalAmount, 0) * 100) / 100;
    const collectedSales =
      Math.round(flockSales.reduce((sum, s) => sum + s.paidAmount, 0) * 100) / 100;
    const dueSales = Math.max(0, Math.round((totalSales - collectedSales) * 100) / 100);
    const netProfit = Math.round((totalSales - totalCost) * 100) / 100;
    const aliveBirds = flock.femaleCount + flock.maleCount;
    const costPerBird =
      aliveBirds > 0 ? Math.round((totalCost / aliveBirds) * 100) / 100 : null;

    return {
      flock,
      feedCost: Math.round(feedCost),
      birdPurchaseCost: Math.round(birdPurchaseCost),
      medicineCost: Math.round(medicineCost),
      otherCost: Math.round(otherCost),
      totalCost: Math.round(totalCost),
      soldQuantity,
      totalSales: Math.round(totalSales),
      collectedSales: Math.round(collectedSales),
      dueSales: Math.round(dueSales),
      netProfit: Math.round(netProfit),
      aliveBirds,
      costPerBird,
    };
  });
}

export interface MonthlyCategoryExpenseRow {
  month: string;
  monthLabel: string;
  feed: number;
  electricity: number;
  medicine: number;
  egg_purchase: number;
  bird_purchase: number;
  other: number;
  total: number;
}

const MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES_BN = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

export function formatMonthShort(monthKey: string, lang: 'bn' | 'en'): string {
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx > 11) return monthKey;
  const label = lang === 'bn' ? MONTH_NAMES_BN[idx] : MONTH_NAMES_EN[idx];
  return `${label} '${(y ?? '').slice(-2)}`;
}

export function buildMonthlyExpensesByCategory(
  expenses: Expense[],
  lang: 'bn' | 'en' = 'en'
): MonthlyCategoryExpenseRow[] {
  const map = new Map<
    string,
    {
      feed: number;
      electricity: number;
      medicine: number;
      egg_purchase: number;
      bird_purchase: number;
      other: number;
    }
  >();

  for (const e of expenses) {
    const month = e.expenseDate.slice(0, 7);
    if (!month) continue;
    const cur = map.get(month) ?? {
      feed: 0,
      electricity: 0,
      medicine: 0,
      egg_purchase: 0,
      bird_purchase: 0,
      other: 0,
    };
    cur[e.category] += e.amount;
    map.set(month, cur);
  }

  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-8)
    .map(([month, val]) => {
      const feed = Math.round(val.feed);
      const electricity = Math.round(val.electricity);
      const medicine = Math.round(val.medicine);
      const egg_purchase = Math.round(val.egg_purchase);
      const bird_purchase = Math.round(val.bird_purchase);
      const other = Math.round(val.other);
      return {
        month,
        monthLabel: formatMonthShort(month, lang),
        feed,
        electricity,
        medicine,
        egg_purchase,
        bird_purchase,
        other,
        total: feed + electricity + medicine + egg_purchase + bird_purchase + other,
      };
    });
}

