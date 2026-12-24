"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

export type Lang = "en" | "km";
export type Theme = "light" | "dark";

export const LANG_KEY = "psa_lang";
export const THEME_KEY = "psa_theme";

/**
 * Khmer translations keyed by the English text. `t()` returns the English key when a phrase is
 * missing, so untranslated text degrades gracefully. Placeholders use {name}.
 */
const KM: Record<string, string> = {
  // Navigation & shell
  "Market Operations": "ប្រតិបត្តិការផ្សារ",
  "Insights": "ការវិភាគ",
  "Overview": "ទិដ្ឋភាពទូទៅ",
  "Market Map": "ផែនទីផ្សារ",
  "Stall Management": "ការគ្រប់គ្រងតូប",
  "Vendors": "អ្នកលក់",
  "Vendor Management": "ការគ្រប់គ្រងអ្នកលក់",
  "Rentals": "ការជួល",
  "Rental Agreements": "កិច្ចសន្យាជួល",
  "Rental Management": "ការគ្រប់គ្រងការជួល",
  "Daily Rent Charges": "ថ្លៃជួលប្រចាំថ្ងៃ",
  "Rent Payments": "ការបង់ថ្លៃជួល",
  "POS Rent Collection": "ប្រមូលថ្លៃជួល POS",
  "Collect rent": "ប្រមូលថ្លៃជួល",
  "Reports": "របាយការណ៍",
  "Settings": "ការកំណត់",
  "Sign out": "ចាកចេញ",
  "Administrator": "អ្នកគ្រប់គ្រង",
  "Live · Market Operations": "ផ្ទាល់ · ប្រតិបត្តិការផ្សារ",
  "Notifications": "ការជូនដំណឹង",
  "No unpaid charges due. Everything is up to date.": "គ្មានថ្លៃជួលជំពាក់ទេ។ អ្វីៗទាន់សម័យ។",
  "Dark mode": "របៀបងងឹត",
  "Light mode": "របៀបភ្លឺ",
  "Management System": "ប្រព័ន្ធគ្រប់គ្រង",
  "overdue": "ហួសកាលកំណត់",
  "due today": "ដល់ថ្ងៃបង់",
  "{n} charge(s)": "ថ្លៃជួល {n}",

  // KPIs & dashboard
  "Daily Rent Rate": "អត្រាជួលប្រចាំថ្ងៃ",
  "per stall / day": "ក្នុងមួយតូប / ថ្ងៃ",
  "Total Stalls": "តូបសរុប",
  "across 4 entrances": "នៅច្រកចូលទាំង ៤",
  "Occupied Stalls": "តូបមានអ្នកជួល",
  "occupancy rate": "អត្រាការជួល",
  "Collected This Month": "ប្រមូលបានខែនេះ",
  "of projected revenue": "នៃចំណូលព្យាករ",
  "Unpaid / Overdue": "មិនទាន់បង់ / ហួសកាលកំណត់",
  "charges need follow-up": "ថ្លៃជួលត្រូវតាមដាន",
  "Monthly Rental & Stall Management Strategy": "យុទ្ធសាស្ត្រជួល និងគ្រប់គ្រងតូបប្រចាំខែ",
  "Billing cycle": "វដ្តវិក្កយបត្រ",
  "days": "ថ្ងៃ",
  "per stall": "ក្នុងមួយតូប",
  "Active Leases": "កិច្ចសន្យាជួលសកម្ម",
  "Projected Revenue": "ចំណូលព្យាករ",
  "Collected (USD)": "ប្រមូលបាន (ដុល្លារ)",
  "Collected (KHR)": "ប្រមូលបាន (រៀល)",
  "Outstanding Balance": "សមតុល្យនៅជំពាក់",
  "Payment Methods": "វិធីបង់ប្រាក់",
  "Collection progress": "វឌ្ឍនភាពប្រមូលប្រាក់",
  "Generate monthly charges": "បង្កើតថ្លៃជួលប្រចាំខែ",
  "Generate daily charges": "បង្កើតថ្លៃជួលប្រចាំថ្ងៃ",
  "Entrance / Zone Breakdown": "ការបែងចែកតាមច្រកចូល / តំបន់",
  "Open on map": "បើកលើផែនទី",
  "Recent rent payments": "ការបង់ថ្លៃជួលថ្មីៗ",
  "Recent activity": "សកម្មភាពថ្មីៗ",
  "No rent payments yet": "មិនទាន់មានការបង់ថ្លៃជួល",
  "No activity yet": "មិនទាន់មានសកម្មភាព",
  "Riel cash received": "សាច់ប្រាក់រៀលដែលបានទទួល",
  "No payments this month": "មិនមានការបង់ប្រាក់ខែនេះ",
  "occupied": "មានអ្នកជួល",

  // Entrances
  "North": "ខាងជើង",
  "South": "ខាងត្បូង",
  "East": "ខាងកើត",
  "West": "ខាងលិច",
  "North Entrance": "ច្រកចូលខាងជើង",
  "South Entrance": "ច្រកចូលខាងត្បូង",
  "East Entrance": "ច្រកចូលខាងកើត",
  "West Entrance": "ច្រកចូលខាងលិច",
  "Entrance": "ច្រកចូល",
  "Row": "ជួរ",
  "All entrances": "ច្រកចូលទាំងអស់",
  "All rows": "ជួរទាំងអស់",

  // Statuses
  "Available": "ទំនេរ",
  "Occupied": "មានអ្នកជួល",
  "Reserved": "បានកក់",
  "Maintenance": "កំពុងជួសជុល",
  "Active": "សកម្ម",
  "Inactive": "អសកម្ម",
  "Ended": "បានបញ្ចប់",
  "Unpaid": "មិនទាន់បង់",
  "Partial": "បង់ខ្លះ",
  "Paid": "បានបង់",
  "All": "ទាំងអស់",
  "All statuses": "ស្ថានភាពទាំងអស់",
  "No charges yet": "មិនទាន់មានថ្លៃជួល",

  // Common actions
  "Save": "រក្សាទុក",
  "Cancel": "បោះបង់",
  "Close": "បិទ",
  "Edit": "កែប្រែ",
  "Delete": "លុប",
  "Refresh": "ផ្ទុកឡើងវិញ",
  "Search": "ស្វែងរក",
  "Details": "ព័ត៌មានលម្អិត",
  "Try again": "ព្យាយាមម្ដងទៀត",
  "Loading…": "កំពុងផ្ទុក…",
  "New rental": "ការជួលថ្មី",
  "New vendor": "អ្នកលក់ថ្មី",
  "End": "បញ្ចប់",
  "Export charges CSV": "នាំចេញថ្លៃជួល CSV",
  "Export payments CSV": "នាំចេញការបង់ប្រាក់ CSV",
  "Print": "បោះពុម្ព",
  "Map view": "ទិដ្ឋភាពផែនទី",
  "Table view": "ទិដ្ឋភាពតារាង",
  "Edit stall": "កែប្រែតូប",
  "Save stall": "រក្សាទុកតូប",
  "Save vendor": "រក្សាទុកអ្នកលក់",

  // Table headers & fields
  "Stall": "តូប",
  "Code": "លេខកូដ",
  "Name": "ឈ្មោះ",
  "Vendor": "អ្នកលក់",
  "Status": "ស្ថានភាព",
  "Actions": "សកម្មភាព",
  "Amount": "ចំនួនទឹកប្រាក់",
  "Method": "វិធីបង់",
  "Time": "ពេលវេលា",
  "Date": "កាលបរិច្ឆេទ",
  "Start": "ចាប់ផ្ដើម",
  "Start date": "ថ្ងៃចាប់ផ្ដើម",
  "End date": "ថ្ងៃបញ្ចប់",
  "Daily rate": "អត្រាប្រចាំថ្ងៃ",
  "Currency": "រូបិយប័ណ្ណ",
  "Outstanding": "នៅជំពាក់",
  "Charges": "ថ្លៃជួល",
  "Paid at": "បង់នៅ",
  "Charge date": "ថ្ងៃគិតថ្លៃ",
  "Reference": "លេខយោង",
  "Received by": "ទទួលដោយ",
  "Due": "ត្រូវបង់",
  "Contact": "ទំនាក់ទំនង",
  "Address": "អាសយដ្ឋាន",
  "Active stalls": "តូបសកម្ម",
  "Location note": "កំណត់ចំណាំទីតាំង",
  "Current vendor": "អ្នកលក់បច្ចុប្បន្ន",
  "Payment": "ការបង់ប្រាក់",
  "Receipt": "បង្កាន់ដៃ",
  "User": "អ្នកប្រើ",
  "Action": "សកម្មភាព",
  "Entity": "ធាតុ",
  "Phone": "ទូរស័ព្ទ",

  // Stalls page
  "Search code, name, location, vendor…": "ស្វែងរកលេខកូដ ឈ្មោះ ទីតាំង អ្នកលក់…",
  "Legend": "សញ្ញាសម្គាល់",
  "Click an available stall to assign a vendor, or an occupied stall to collect rent.": "ចុចតូបទំនេរដើម្បីចាត់អ្នកលក់ ឬតូបមានអ្នកជួលដើម្បីប្រមូលថ្លៃជួល។",
  "Quick Assign Vendor / Create Lease": "ចាត់អ្នកលក់រហ័ស / បង្កើតកិច្ចសន្យាជួល",
  "Existing vendor": "អ្នកលក់មានស្រាប់",
  "Register new vendor": "ចុះឈ្មោះអ្នកលក់ថ្មី",
  "Prorated first month": "ខែដំបូងគិតតាមសមាមាត្រ",
  "remaining days": "ថ្ងៃនៅសល់",
  "Generate charges for the rest of this month": "បង្កើតថ្លៃជួលសម្រាប់ថ្ងៃនៅសល់នៃខែនេះ",
  "Create lease": "បង្កើតកិច្ចសន្យាជួល",
  "No stalls match your filters": "គ្មានតូបត្រូវនឹងតម្រង",

  // POS
  "Select stall": "ជ្រើសរើសតូប",
  "Charges due": "ថ្លៃជួលត្រូវបង់",
  "Include upcoming days": "រួមទាំងថ្ងៃខាងមុខ",
  "Upcoming": "ថ្ងៃខាងមុខ",
  "Select all": "ជ្រើសទាំងអស់",
  "Amount to apply": "ចំនួនត្រូវបង់",
  "Full": "ពេញ",
  "Payment method": "វិធីបង់ប្រាក់",
  "Cash": "សាច់ប្រាក់",
  "Tendered USD": "ទទួលជាដុល្លារ",
  "Tendered KHR": "ទទួលជារៀល",
  "Total received": "សរុបបានទទួល",
  "Change due": "ប្រាក់អាប់",
  "Short by": "ខ្វះ",
  "Exchange rate": "អត្រាប្តូរប្រាក់",
  "Confirm payment": "បញ្ជាក់ការបង់ប្រាក់",
  "Scan to pay": "ស្កេនដើម្បីបង់",
  "Reference / note": "លេខយោង / កំណត់ចំណាំ",
  "No charges due for this stall.": "តូបនេះមិនមានថ្លៃជួលត្រូវបង់ទេ។",
  "Choose an occupied stall to see its rent charges.": "ជ្រើសតូបមានអ្នកជួលដើម្បីមើលថ្លៃជួល។",

  // Receipt
  "Rent Receipt": "បង្កាន់ដៃបង់ថ្លៃជួល",
  "Receipt No.": "លេខបង្កាន់ដៃ",
  "Billing period": "រយៈពេលគិតថ្លៃ",
  "Cashier": "អ្នកគិតលុយ",
  "Amount paid": "ចំនួនបានបង់",
  "Print receipt": "បោះពុម្ពបង្កាន់ដៃ",
  "Thank you for your payment.": "សូមអរគុណចំពោះការបង់ប្រាក់។",

  // Rentals page
  "Rentals & collections": "ការជួល និងការប្រមូលប្រាក់",
  "Daily charges": "ថ្លៃជួលប្រចាំថ្ងៃ",
  "Generate for date": "បង្កើតសម្រាប់ថ្ងៃ",
  "Generate for month": "បង្កើតសម្រាប់ខែ",
  "Record payment": "កត់ត្រាការបង់ប្រាក់",
  "Settled": "បានទូទាត់",
  "Rent payment history": "ប្រវត្តិការបង់ថ្លៃជួល",
  "Total charges": "ថ្លៃជួលសរុប",
  "Outstanding rent": "ថ្លៃជួលនៅជំពាក់",
  "Payments recorded": "ការបង់ប្រាក់បានកត់ត្រា",
  "Active rentals": "ការជួលសកម្ម",

  // Vendors page
  "Total vendors": "អ្នកលក់សរុប",
  "Active vendors": "អ្នកលក់សកម្ម",
  "With active stalls": "មានតូបសកម្ម",

  // Reports page
  "Rental reports": "របាយការណ៍ការជួល",
  "Charges billed": "ថ្លៃជួលបានចេញ",
  "Rent collected": "ថ្លៃជួលបានប្រមូល",
  "Rent outstanding": "ថ្លៃជួលនៅជំពាក់",
  "Settled charges": "ថ្លៃជួលបានទូទាត់",
  "Daily rent charges": "ថ្លៃជួលប្រចាំថ្ងៃ",
  "Breakdown by currency": "ការបែងចែកតាមរូបិយប័ណ្ណ",
  "Stall status": "ស្ថានភាពតូប",
  "Monthly collection": "ការប្រមូលប្រចាំខែ",
  "Billed": "បានចេញ",
  "Collected": "បានប្រមូល",
  "From": "ពី",
  "To": "ដល់",
  "Today": "ថ្ងៃនេះ",
  "Collection forecast": "ការព្យាករការប្រមូល",
  "Collection outlook": "ទស្សនវិស័យការប្រមូល",
  "Month-by-month forecast; the model relearns from each closed month": "ការព្យាករប្រចាំខែ · គំរូរៀនឡើងវិញពីខែនីមួយៗដែលបានបិទ",
  "Forecast horizon": "រយៈពេលព្យាករ",
  "{n} months": "{n} ខែ",
  "Retrain now": "បណ្ដុះបណ្ដាលឡើងវិញ",
  "Retraining failed": "ការបណ្ដុះបណ្ដាលឡើងវិញបរាជ័យ",
  "Trained {version} on {rows} rows · {status}": "បានបណ្ដុះបណ្ដាល {version} លើ {rows} ជួរ · {status}",
  "model in use": "កំពុងប្រើគំរូ",
  "baseline still more accurate": "វិធីសាមញ្ញនៅតែត្រឹមត្រូវជាង",
  "Next 12 months, predicted collected": "ប្រាក់ព្យាករថានឹងប្រមូលបាន ១២ ខែខាងមុខ",
  "Forecast": "ព្យាករ",
  "Month": "ខែ",
  "rows": "ជួរ",
  "trained on {start} to {end}": "បណ្ដុះបណ្ដាលលើ {start} ដល់ {end}",
  "using 3-month average (model not yet more accurate)": "ប្រើមធ្យមភាគ ៣ ខែ (គំរូមិនទាន់ត្រឹមត្រូវជាង)",
  "using trained model": "ប្រើគំរូដែលបានបណ្ដុះបណ្ដាល",
  "Later months are less certain.": "ខែកាន់តែឆ្ងាយ ភាពប្រាកដកាន់តែតិច។",
  "Show table": "បង្ហាញតារាង",
  "Hide table": "លាក់តារាង",
  "Predicted rent collected per entrance": "ការព្យាករថ្លៃជួលដែលនឹងប្រមូលបាន តាមច្រកចូល",
  "Forecast month": "ខែព្យាករ",
  "Predicted collected": "ការប្រមូលដែលបានព្យាករ",
  "Expected gross": "ចំណូលរំពឹងទុកសរុប",
  "of expected gross": "នៃចំណូលរំពឹងទុកសរុប",
  "Calculating forecast…": "កំពុងគណនាការព្យាករ…",
  "Forecast unavailable": "មិនអាចព្យាករបាន",
  "Typical error ±{mae} per entrance · trained on {start} to {end}": "កំហុសជាមធ្យម ±{mae} ក្នុងមួយច្រកចូល · បណ្ដុះបណ្ដាលលើ {start} ដល់ {end}",
  "This model is currently less accurate than a simple baseline (±{baseline}). Treat it as a rough guide.": "គំរូនេះបច្ចុប្បន្នមានភាពត្រឹមត្រូវតិចជាងវិធីសាមញ្ញ (±{baseline})។ សូមប្រើវាជាការណែនាំប្រហាក់ប្រហែលប៉ុណ្ណោះ។",
  "The trained model did not beat a simple baseline, so these figures use the average collected over the last 3 months. Model estimate: {model}.": "គំរូដែលបានបណ្ដុះបណ្ដាលមិនល្អជាងវិធីសាមញ្ញទេ ដូច្នេះតួលេខទាំងនេះប្រើមធ្យមភាគប្រាក់ដែលបានប្រមូលក្នុង ៣ ខែចុងក្រោយ។ ការប៉ាន់ស្មានរបស់គំរូ៖ {model}។",

  // Settings
  "System Blueprint": "ប្លង់ប្រព័ន្ធ",
  "Market settings": "ការកំណត់ផ្សារ",
  "Audit log": "កំណត់ហេតុសវនកម្ម",
  "Business rules": "ច្បាប់អាជីវកម្ម",
  "Database schema": "គ្រោងទិន្នន័យ",
  "All actions": "សកម្មភាពទាំងអស់",
  "Unsaved": "មិនទាន់រក្សាទុក",

  // Leases, invoices, POS page, analytics
  "Leases & Contracts": "ភតិសន្យា និងកិច្ចសន្យា",
  "Invoices & Rent": "វិក្កយបត្រ និងថ្លៃជួល",
  "POS Payments": "ការទូទាត់ POS",
  "Analytics": "ការវិភាគទិន្នន័យ",
  "Contracts": "កិច្ចសន្យា",
  "Billing": "វិក្កយបត្រ",
  "New lease": "ភតិសន្យាថ្មី",
  "Lease ID": "លេខភតិសន្យា",
  "Tenant": "អ្នកជួល",
  "Start Date": "ថ្ងៃចាប់ផ្តើម",
  "Billable Days": "ចំនួនថ្ងៃគិតថ្លៃ",
  "Cycle Total": "សរុបក្នុងវដ្ត",
  "Prorated": "គិតតាមសមាមាត្រ",
  "Since": "ចាប់ពី",
  "Contract": "កិច្ចសន្យា",
  "Collect": "ប្រមូល",
  "End lease": "បញ្ចប់ភតិសន្យា",
  "In this cycle": "ក្នុងវដ្តនេះ",
  "All contracts": "កិច្ចសន្យាទាំងអស់",
  "leases": "ភតិសន្យា",
  "Leases this cycle": "ភតិសន្យាក្នុងវដ្តនេះ",
  "Cycle contract value": "តម្លៃកិច្ចសន្យាក្នុងវដ្ត",
  "Prorated leases": "ភតិសន្យាគិតតាមសមាមាត្រ",
  "Started or ending mid-cycle": "ចាប់ផ្តើម ឬបញ្ចប់កណ្តាលវដ្ត",
  "Ending this cycle": "បញ្ចប់ក្នុងវដ្តនេះ",
  "Active leases with an end date this month": "ភតិសន្យាសកម្មដែលបញ្ចប់ខែនេះ",
  "No leases in this cycle": "គ្មានភតិសន្យាក្នុងវដ្តនេះ",
  "Search lease, stall or tenant…": "ស្វែងរកភតិសន្យា តូប ឬអ្នកជួល…",
  "Lease contract": "កិច្ចសន្យាភតិសន្យា",
  "Stall Lease Agreement": "កិច្ចព្រមព្រៀងជួលតូប",
  "Landlord": "ម្ចាស់ផ្សារ",
  "Open-ended": "គ្មានកាលកំណត់",
  "Approx. monthly rent": "ថ្លៃជួលប្រចាំខែប្រហាក់ប្រហែល",
  "Print contract": "បោះពុម្ពកិច្ចសន្យា",
  "Market management": "គណៈគ្រប់គ្រងផ្សារ",
  "Invoice": "វិក្កយបត្រ",
  "Invoice #": "លេខវិក្កយបត្រ",
  "invoices": "វិក្កយបត្រ",
  "Invoiced": "បានចេញវិក្កយបត្រ",
  "Collection rate": "អត្រាប្រមូល",
  "Amount (USD)": "ចំនួន (USD)",
  "Amount (KHR)": "ចំនួន (KHR)",
  "Pay Now": "បង់ឥឡូវ",
  "Not billed": "មិនទាន់ចេញ",
  "Projected": "ព្យាករ",
  "Generate invoices": "បង្កើតវិក្កយបត្រ",
  "Generate now": "បង្កើតឥឡូវ",
  "Export CSV": "នាំចេញ CSV",
  "No invoices": "គ្មានវិក្កយបត្រ",
  "Search invoice, stall or vendor…": "ស្វែងរកវិក្កយបត្រ តូប ឬអ្នកលក់…",
  "{n} lease(s) have not been billed for this cycle yet. Amounts shown are projected.": "ភតិសន្យា {n} មិនទាន់ចេញវិក្កយបត្រសម្រាប់វដ្តនេះទេ។ ចំនួនដែលបង្ហាញគឺជាការព្យាករ។",
  "Billing calculation": "ការគណនាថ្លៃ",
  "billable days": "ថ្ងៃគិតថ្លៃ",
  "day": "ថ្ងៃ",
  "Balance": "សមតុល្យ",
  "POS Payments & Rent Checkout": "ការទូទាត់ POS និងការបង់ថ្លៃជួល",
  "Dual currency settlement (USD + KHR @ {rate}) with instant ABA / ACLEDA KHQR verification": "ទូទាត់ពីររូបិយប័ណ្ណ (USD + KHR @ {rate}) ជាមួយការផ្ទៀងផ្ទាត់ ABA / ACLEDA KHQR ភ្លាមៗ",
  "Pending Stalls Queue": "ជួរតូបរង់ចាំបង់",
  "Selected stall invoice": "វិក្កយបត្រតូបដែលបានជ្រើស",
  "Choose Payment Method": "ជ្រើសរើសវិធីបង់ប្រាក់",
  "Cash (USD + KHR)": "សាច់ប្រាក់ (USD + KHR)",
  "Simulate Scan & Confirm": "សាកល្បងស្កេន និងបញ្ជាក់",
  "Confirm cash payment": "បញ្ជាក់ការបង់សាច់ប្រាក់",
  "Ready for vendor mobile banking scan": "រួចរាល់សម្រាប់អ្នកលក់ស្កេនតាមធនាគារចល័ត",
  "Waiting for bank confirmation…": "កំពុងរង់ចាំការបញ្ជាក់ពីធនាគារ…",
  "Preview only: the QR is not a live bank code. Confirm the transfer in your banking app first.": "សម្រាប់មើលប៉ុណ្ណោះ៖ QR នេះមិនមែនជាកូដធនាគារពិតទេ។ សូមបញ្ជាក់ការផ្ទេរប្រាក់ក្នុងកម្មវិធីធនាគារជាមុនសិន។",
  "Paid in full for {month}": "បានបង់គ្រប់ចំនួនសម្រាប់ {month}",
  "This cycle has not been invoiced yet.": "វដ្តនេះមិនទាន់ចេញវិក្កយបត្រទេ។",
  "Generate the month's invoices to start collecting rent.": "បង្កើតវិក្កយបត្រប្រចាំខែដើម្បីចាប់ផ្តើមប្រមូលថ្លៃជួល។",
  "Nothing to collect. All invoices are settled.": "គ្មានអ្វីត្រូវប្រមូលទេ។ វិក្កយបត្រទាំងអស់បានទូទាត់។",
  "Select a stall": "ជ្រើសរើសតូប",
  "or": "ឬ",
  "Rent analytics": "ការវិភាគថ្លៃជួល",
  "Month-end forecast": "ការព្យាករចុងខែ",
  "Avg. days to pay": "ថ្ងៃបង់ជាមធ្យម",
  "At-risk receivables": "បំណុលមានហានិភ័យ",
  "Unpaid more than 30 days": "មិនបានបង់លើស ៣០ ថ្ងៃ",
  "debtors": "អ្នកជំពាក់",
  "payments": "ការបង់ប្រាក់",
  "due to date": "ដល់កំណត់មកដល់ថ្ងៃនេះ",
  "days late, prepaid counts as 0": "ចំនួនថ្ងៃយឺត ការបង់មុនរាប់ជា ០",
  "6-month collection trend": "និន្នាការប្រមូល ៦ ខែ",
  "Automatic insights": "ការយល់ដឹងស្វ័យប្រវត្តិ",
  "Receivables aging": "អាយុបំណុល",
  "Total owed": "ជំពាក់សរុប",
  "Top outstanding balances": "សមតុល្យជំពាក់ខ្ពស់បំផុត",
  "Owed": "ជំពាក់",
  "Oldest": "ចាស់ជាងគេ",
  "Risk": "ហានិភ័យ",
  "High": "ខ្ពស់",
  "Medium": "មធ្យម",
  "Low": "ទាប",
  "Entrance performance": "លទ្ធផលតាមច្រកចូល",
  "Vacancy opportunity": "ឱកាសពីតូបទំនេរ",
  "Payment method mix": "សមាមាត្រវិធីបង់ប្រាក់",
  "Collections by weekday": "ការប្រមូលតាមថ្ងៃក្នុងសប្តាហ៍",
  "Due today": "ដល់ថ្ងៃបង់",
  "1–7 days": "១–៧ ថ្ងៃ",
  "8–30 days": "៨–៣០ ថ្ងៃ",
  "31–60 days": "៣១–៦០ ថ្ងៃ",
  "60+ days": "លើស ៦០ ថ្ងៃ",
  "Nothing overdue": "គ្មានការហួសកាលកំណត់",
  "Mon": "ច", "Tue": "អ", "Wed": "ព", "Thu": "ព្រ", "Fri": "សុ", "Sat": "ស", "Sun": "អា",
  "above": "ខ្ពស់ជាង",
  "below": "ទាបជាង",
  "Collection rate is {rate}% this cycle, {diff} points {dir} last month.": "អត្រាប្រមូលវដ្តនេះគឺ {rate}% ដែល{dir}ខែមុន {diff} ពិន្ទុ។",
  "{name} has the lowest collection rate ({rate}%). Prioritise follow-ups there.": "{name} មានអត្រាប្រមូលទាបបំផុត ({rate}%)។ គួរតាមដានជាអាទិភាព។",
  "{name} leads collections at {rate}%.": "{name} នាំមុខការប្រមូលនៅ {rate}%។",
  "{amount} has been unpaid for more than 30 days and is at risk.": "{amount} មិនបានបង់លើស ៣០ ថ្ងៃ ហើយមានហានិភ័យ។",
  "Largest balance: {stall} · {vendor} owes {amount}.": "សមតុល្យធំបំផុត៖ {stall} · {vendor} ជំពាក់ {amount}។",
  "Vacant stalls leave {amount} of potential rent unbilled this cycle.": "តូបទំនេរធ្វើឱ្យបាត់ថ្លៃជួលសក្តានុពល {amount} ក្នុងវដ្តនេះ។",
  "{pct}% of this cycle's collections were paid by KHQR.": "{pct}% នៃការប្រមូលវដ្តនេះបង់តាម KHQR។",
  "Vendors pay on average {days} days after the charge date (prepayments count as on time).": "អ្នកលក់បង់ជាមធ្យម {days} ថ្ងៃក្រោយថ្ងៃគិតថ្លៃ (ការបង់មុនរាប់ថាទាន់ពេល)។",
  "{pct}% of {amount} projected · at {hist}% historic rate": "{pct}% នៃ {amount} ព្យាករ · តាមអត្រាប្រវត្តិ {hist}%",
  "Not enough data yet.": "មិនទាន់មានទិន្នន័យគ្រប់គ្រាន់។",
  "Rate changed this cycle": "តម្លៃបានផ្លាស់ប្តូរក្នុងវដ្តនេះ",
  "{n} lease(s) are not fully billed for this cycle yet. Generate invoices to bill every lease day.": "ភតិសន្យា {n} មិនទាន់ចេញវិក្កយបត្រពេញវដ្តនេះទេ។ សូមបង្កើតវិក្កយបត្រដើម្បីគិតថ្លៃគ្រប់ថ្ងៃ។",
  "{n} of {m} lease days invoiced so far": "បានចេញវិក្កយបត្រ {n} ក្នុងចំណោម {m} ថ្ងៃ",
  "Billed days / lease days in cycle": "ថ្ងៃបានចេញវិក្កយបត្រ / ថ្ងៃជួលក្នុងវដ្ត",
  "Paid to date. Remaining days of {month} are not invoiced yet.": "បានបង់ដល់បច្ចុប្បន្ន។ ថ្ងៃដែលនៅសល់នៃ {month} មិនទាន់ចេញវិក្កយបត្រ។",
};

const DICTIONARIES: Record<Lang, Record<string, string>> = { en: {}, km: KM };

type PrefsCtx = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  theme: Theme;
  toggleTheme: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

function interpolate(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

const PreferencesContext = createContext<PrefsCtx>({
  lang: "en",
  setLang: () => {},
  theme: "light",
  toggleTheme: () => {},
  t: (key, vars) => interpolate(key, vars),
});

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const storedLang = localStorage.getItem(LANG_KEY);
    if (storedLang === "km" || storedLang === "en") setLangState(storedLang);
    // _document applies the stored theme before paint; read it back from the DOM.
    setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "km" ? "km" : "en";
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    localStorage.setItem(LANG_KEY, next);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      document.documentElement.style.colorScheme = next;
      localStorage.setItem(THEME_KEY, next);
      return next;
    });
  }, []);

  const t = useCallback((key: string, vars?: Record<string, string | number>) => {
    return interpolate(DICTIONARIES[lang][key] ?? key, vars);
  }, [lang]);

  return (
    <PreferencesContext.Provider value={{ lang, setLang, theme, toggleTheme, t }}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePrefs(): PrefsCtx {
  return useContext(PreferencesContext);
}

export function useT() {
  return useContext(PreferencesContext).t;
}
