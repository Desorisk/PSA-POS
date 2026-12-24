export type StallStatus = "available" | "occupied" | "reserved" | "maintenance";
export type VendorStatus = "active" | "inactive";
export type ChargeStatus = "unpaid" | "partial" | "paid";
export type PaymentMethod = "cash" | "aba_khqr" | "acleda_khqr";
export type PaymentState = "paid" | "partial" | "unpaid";

export interface CurrentRental {
  id: number;
  vendor_id: number;
  vendor_name: string;
  start_date: string;
  end_date: string | null;
  daily_rate: string;
  currency: string;
}

export interface Stall {
  id: number;
  stall_code: string;
  name: string | null;
  location_note: string | null;
  status: StallStatus;
  current_rental: CurrentRental | null;
  payment_state: PaymentState | null;
  outstanding_amount: string;
  unpaid_charges: number;
}

export interface Vendor {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  status: VendorStatus;
  active_stalls: string[];
  total_rentals: number;
}

export interface Rental {
  id: number;
  stall_id: number;
  vendor_id: number;
  start_date: string;
  end_date: string | null;
  daily_rate: string;
  currency: string;
  status: "active" | "ended";
  stall_code: string | null;
  vendor_name: string | null;
  outstanding_amount: string;
  total_charges: number;
}

export interface RentCharge {
  id: number;
  rental_id: number;
  charge_date: string;
  amount: string;
  paid_amount: string;
  due_amount: string;
  currency: string;
  status: ChargeStatus;
  stall_id: number | null;
  stall_code: string | null;
  vendor_id: number | null;
  vendor_name: string | null;
}

export interface RentPayment {
  id: number;
  rental_id: number;
  charge_id: number | null;
  amount: string;
  currency: string;
  payment_method: string;
  reference: string | null;
  paid_at: string;
  charge_date: string | null;
  stall_code: string | null;
  vendor_name: string | null;
  received_by: string | null;
  received_by_username: string | null;
  receipt_no: string | null;
  tender_usd: string | null;
  tender_khr: string | null;
  exchange_rate: string | null;
  note: string | null;
}

export interface RentCollection {
  receipt_no: string;
  rental_id: number;
  total_applied: string;
  currency: string;
  tender_usd: string | null;
  tender_khr: string | null;
  exchange_rate: string;
  change_due: string;
  payments: RentPayment[];
}

export interface MonthlyChargesResult {
  year: number;
  month: number;
  days_in_month: number;
  created: number;
  active_rentals_checked: number;
}

export interface EntranceStats {
  key: "north" | "south" | "east" | "west";
  label: string;
  first_code: string;
  last_code: string;
  total: number;
  occupied: number;
  available: number;
  reserved: number;
  maintenance: number;
  occupancy_percent: number;
}

export interface RentAlert {
  rental_id: number;
  stall_id: number | null;
  stall_code: string | null;
  vendor_name: string | null;
  charges: number;
  due_amount: string;
  currency: string;
  oldest_date: string | null;
  overdue: boolean;
}

export type MethodBreakdown = Record<string, { count: number; amount_usd: string }>;

export interface MonthStrategy {
  year: number;
  month: number;
  days_in_month: number;
  monthly_rate_per_stall: string;
  active_leases: number;
  projected_revenue_usd: string;
  billed_usd: string;
  collected_usd: string;
  collected_khr: string;
  collected_by_currency: Record<string, string>;
  riel_cash_received: string;
  outstanding_usd: string;
  collection_percent: number;
  payments_count: number;
  payment_methods: MethodBreakdown;
}

export interface Setting {
  id: number;
  setting_key: string;
  setting_value: string;
  description: string | null;
}

export interface AuditLog {
  id: number;
  user_id: number | null;
  username: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: string | null;
  created_at: string;
}

export interface DashboardData {
  total_stalls: number;
  occupied_stalls: number;
  available_stalls: number;
  reserved_stalls: number;
  maintenance_stalls: number;
  active_rentals: number;
  daily_potential_rent_usd: string;
  occupancy_percent: number;
  total_vendors: number;
  active_vendors: number;
  rent_collected_today: string;
  today_rent_by_currency: Record<string, string>;
  rent_outstanding: string;
  rent_outstanding_usd: string;
  unpaid_charges: number;
  overdue_charges: number;
  market_name: string;
  default_daily_rate: string;
  exchange_rate_khr: string;
  month: MonthStrategy;
  entrances: EntranceStats[];
  alerts: RentAlert[];
  supported_currencies: string[];
  today: string;
  recent_payments: RentPayment[];
  recent_activity: AuditLog[];
}

export interface ReportSummary {
  date_from: string | null;
  date_to: string | null;
  rent: {
    charges_total_by_currency: Record<string, string>;
    collected_by_currency: Record<string, string>;
    outstanding_by_currency: Record<string, string>;
    charges_count: number;
    paid_count: number;
    unpaid_count: number;
    charges_daily: { date: string; total: string; count: number; currency: string; other_currencies?: Record<string, string> }[];
    collected_daily: { date: string; total: string; count: number; currency: string; other_currencies?: Record<string, string> }[];
  };
  stall_status: Record<string, number>;
  occupancy: { total: number; occupied: number; percent: number };
  entrances: EntranceStats[];
  payment_methods: MethodBreakdown;
  monthly: { month: string; billed_usd: string; collected_usd: string; outstanding_usd: string }[];
  exchange_rate_khr: string;
}

export interface ForecastEntrance {
  key: string;
  label: string;
  predicted_collected_usd: string;
  model_predicted_usd: string;
  baseline_predicted_usd: string;
  expected_gross_usd: string;
  inputs: Record<string, string | number | null>;
}

export interface CollectionForecast {
  year: number;
  month: number;
  predicted_collected_usd: string;
  expected_gross_usd: string;
  /** "baseline" when the trained model did not beat the naive baseline in cross-validation. */
  method: "model" | "baseline";
  entrances: ForecastEntrance[];
  model: {
    version: string | null;
    estimator: string | null;
    sample_rows: number | null;
    beats_baseline: boolean | null;
    recommended_status: string | null;
    history_start: string | null;
    history_end: string | null;
    cv_mae_usd: string | null;
    cv_rmse_usd: string | null;
    baseline_cv_mae_usd: string | null;
    trained_at?: string | null;
  };
}

export interface ForecastRangeMonth {
  year: number;
  month: number;
  /** true for the current and later months; false for closed months that have actual figures */
  is_forecast: boolean;
  predicted_collected_usd: string;
  expected_gross_usd: string;
  actual_collected_usd: string | null;
  entrances: (ForecastEntrance & { actual_collected_usd: string | null })[];
}

export interface ForecastRange {
  method: "model" | "baseline";
  months: ForecastRangeMonth[];
  model: CollectionForecast["model"];
}

export type RetrainResult = CollectionForecast["model"] & { candidate_cv_mae_usd: Record<string, number> };

export interface AuthUser {
  username: string;
  full_name: string | null;
  role: string | null;
}
