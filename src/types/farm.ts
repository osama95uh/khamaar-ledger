export type BirdSpecies = 'chicken' | 'duck' | 'sonali' | 'other';
export type BatchSpecies = 'chicken' | 'duck' | 'other';
export type BatchSourceType = 'own_flock' | 'purchased';
export type BatchStatus = 'incubating' | 'hatched' | 'cancelled';

export type FlockStage = 'brooder' | 'grower' | 'mother_flock';
export type AcquisitionType = 'hatched' | 'purchased';
export type FlockStatus = 'active' | 'sold_out';

export type SaleItemType = 'day_old_chick' | 'duckling' | 'grown_bird' | 'table_egg';
export type ExpenseCategory =
  | 'feed'
  | 'electricity'
  | 'medicine'
  | 'egg_purchase'
  | 'bird_purchase'
  | 'other';

export interface IncubatorBatch {
  id: number;
  batchCode: string;
  species: BatchSpecies;
  incubationDays: number;
  sourceType: BatchSourceType;
  sourceFlockId: number | null;
  eggsSet: number;
  setDate: string;
  candlingDay7Infertile: number;
  candlingLockdownDead: number;
  hatchedChicks: number;
  chicksForFlock: number;
  chicksForSale: number;
  status: BatchStatus;
  notes: string;
  createdAt: string;
}

export interface Flock {
  id: number;
  name: string;
  species: BirdSpecies;
  breedLabel: string;
  stage: FlockStage;
  femaleCount: number;
  maleCount: number;
  mortalityCount: number;
  acquisitionType: AcquisitionType;
  originBatchId: number | null;
  startDate: string;
  vaccineNotes: string;
  status: FlockStatus;
  createdAt: string;
}

export interface DailyEggLog {
  id: number;
  flockId: number;
  logDate: string;
  totalEggs: number;
  fertileEggs: number;
  crackedEggs: number;
  notes: string;
  createdAt: string;
}

export interface BuyerPayment {
  id: number;
  saleId: number;
  amount: number;
  paymentDate: string;
  note: string;
  createdAt: string;
}

export interface ChickSale {
  id: number;
  batchId: number | null;
  flockId: number | null;
  buyerName: string;
  buyerPhone: string;
  itemType: SaleItemType;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  paidAmount: number;
  saleDate: string;
  notes: string;
  createdAt: string;
  payments: BuyerPayment[];
}

export interface Expense {
  id: number;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  batchId: number | null;
  flockId: number | null;
  description: string;
  createdAt: string;
}

export interface FeedRecipeItem {
  name: string;
  quantityKg: number;
  unitPricePerKg: number;
}

export interface FeedRecipe {
  id: number;
  name: string;
  notes: string;
  items: FeedRecipeItem[];
  createdAt: string;
}

export interface FlockPhoto {
  id: number;
  flockId: number;
  photoData: string;
  takenDate: string;
  ageDays: number;
  caption: string;
  createdAt: string;
}

export interface FarmStateSnapshot {
  incubatorCapacity: number;
  activeEggsInIncubator: number;
  remainingIncubatorSlots: number;
  batches: IncubatorBatch[];
  flocks: Flock[];
  eggLogs: DailyEggLog[];
  sales: ChickSale[];
  expenses: Expense[];
  feedRecipes: FeedRecipe[];
  flockPhotos: FlockPhoto[];
}

export interface WeatherLocation {
  name: string;
  latitude: number;
  longitude: number;
}

export interface WeatherDayForecast {
  date: string;
  tempMaxC: number;
  tempMinC: number;
  precipitationProbPct: number;
  weatherCode: number;
}

export interface WeatherHourlySlot {
  time: string;
  temperatureC: number;
  humidityPct: number;
  precipitationProbPct: number;
  weatherCode: number;
}

export interface WeatherForecastResponse {
  location: WeatherLocation;
  fetchedAt: string;
  current: {
    temperatureC: number;
    apparentTempC: number;
    humidityPct: number;
    windKmh: number;
    weatherCode: number;
    isDay: boolean;
  };
  hourly: WeatherHourlySlot[];
  daily: WeatherDayForecast[];
}

export interface WeatherSearchResult {
  name: string;
  admin1: string;
  country: string;
  latitude: number;
  longitude: number;
}

