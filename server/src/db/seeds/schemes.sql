-- Seed data: 15 Indian Central Government Schemes
-- Run after 001_init.sql

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords) VALUES

-- 1. PM Jan Dhan Yojana
(
  'PM Jan Dhan Yojana',
  'प्रधानमंत्री जन धन योजना',
  'Any Indian citizen aged 10 or above who does not have a bank account. No minimum balance required. Special focus on unbanked rural and urban poor households.',
  'Aadhaar card or Aadhaar enrollment number; if Aadhaar not available, any officially valid document such as Voter ID, Driving License, PAN card, NREGA card, or letter from gazetted officer with photograph.',
  '1. Visit your nearest bank branch (any public or private sector bank) or Bank Mitra/Business Correspondent. 2. Fill out the account opening form (available free of charge). 3. Submit self-attested copies of required documents. 4. Get a RuPay Debit Card and passbook. 5. Account comes with accidental insurance of Rs 2 lakh and overdraft facility up to Rs 10,000 after satisfactory account operation for 6 months.',
  '1800-11-0001',
  'https://pmjdy.gov.in',
  'hi',
  ARRAY['jan dhan', 'bank account', 'zero balance', 'rupay card', 'financial inclusion', 'jandhan', 'बैंक खाता']
),

-- 2. Pradhan Mantri Awas Yojana (Gramin)
(
  'Pradhan Mantri Awas Yojana (Gramin)',
  'प्रधानमंत्री आवास योजना (ग्रामीण)',
  'Rural households that are houseless or living in kutcha/dilapidated houses. Priority to Scheduled Castes, Scheduled Tribes, minorities, and Below Poverty Line (BPL) families. Identified through SECC 2011 data.',
  'Aadhaar card, bank account passbook (linked to Aadhaar), job card if NREGA beneficiary, caste certificate (if SC/ST), BPL certificate from gram panchayat, land ownership documents or NOC from village panchayat.',
  '1. Beneficiaries are selected by Gram Sabha based on SECC 2011 data — you cannot apply directly. 2. If you believe you are eligible and missed, contact your Gram Pradhan or Block Development Officer (BDO). 3. Selected beneficiaries receive Rs 1.20 lakh in plains (Rs 1.30 lakh in hilly/difficult areas) in installments linked to construction progress. 4. Funds are transferred directly to bank account via DBT. 5. MGNREGS provides 90-95 person-days of unskilled labour for construction.',
  '1800-11-6446',
  'https://pmayg.nic.in',
  'hi',
  ARRAY['awas yojana', 'gramin', 'rural housing', 'pucca house', 'BPL', 'आवास', 'मकान', 'housing']
),

-- 3. Ayushman Bharat PM-JAY
(
  'Ayushman Bharat PM-JAY',
  'आयुष्मान भारत प्रधानमंत्री जन आरोग्य योजना',
  'Families listed in SECC 2011 database under deprivation and occupational criteria for rural and urban areas. Covers approximately 10.74 crore poor and vulnerable families (about 50 crore individuals). No upper limit on family size or age. Pre-existing conditions are covered from day one.',
  'Aadhaar card or any government ID, ration card, SECC 2011 family data printout (from your Common Service Centre or hospital helpdesk). No separate registration needed if already in beneficiary list.',
  '1. Check eligibility at mera.pmjay.gov.in or call 14555, or visit nearest Common Service Centre (CSC). 2. If eligible, get Ayushman card made at empanelled hospital or CSC — it is free. 3. For treatment, visit any empanelled government or private hospital. 4. Show Ayushman card at hospital helpdesk. 5. Treatment up to Rs 5 lakh per family per year is completely free including medicines, diagnostics, and room charges for 1,393 medical procedures.',
  '14555',
  'https://pmjay.gov.in',
  'hi',
  ARRAY['ayushman', 'health insurance', 'PM-JAY', 'free treatment', '5 lakh', 'hospital', 'आयुष्मान', 'स्वास्थ्य बीमा', 'golden card']
),

-- 4. PM Kisan Samman Nidhi
(
  'PM Kisan Samman Nidhi',
  'प्रधानमंत्री किसान सम्मान निधि',
  'All landholding farmer families with cultivable land, subject to exclusion criteria. Excluded: institutional landholders; former/current constitutional post holders; former/current government employees with monthly pension above Rs 10,000; income tax payers; professionals like doctors, engineers, lawyers, chartered accountants.',
  'Aadhaar card (mandatory), bank account passbook linked to Aadhaar, land records (Khasra-Khatauni or Patta), mobile number.',
  '1. Register at pmkisan.gov.in portal or visit nearest Common Service Centre (CSC) or agriculture department office. 2. Submit land records and Aadhaar details. 3. After verification by state/UT government, Rs 2,000 is transferred directly to bank account every 4 months (total Rs 6,000/year in 3 installments). 4. Check beneficiary status and installment history at pmkisan.gov.in. 5. Ensure Aadhaar seeding in bank account for uninterrupted transfers.',
  '155261',
  'https://pmkisan.gov.in',
  'hi',
  ARRAY['pm kisan', 'farmer', 'kisan', '6000', 'agriculture', 'किसान', 'खेती', 'samman nidhi', 'khet']
),

-- 5. National Pension System
(
  'National Pension System',
  'राष्ट्रीय पेंशन प्रणाली',
  'Indian citizens aged 18 to 70 years. Available for both salaried and self-employed individuals. NRIs are also eligible. Provides market-linked pension corpus for retirement. Tax benefits under Section 80C and 80CCD.',
  'Aadhaar card, PAN card, cancelled cheque or bank passbook, passport-size photograph, mobile number and email ID.',
  '1. Visit nearest Point of Presence (PoP) — any bank branch, post office, or financial institution registered with PFRDA. 2. Fill PRAN (Permanent Retirement Account Number) application form. 3. Submit KYC documents and initial contribution (minimum Rs 500 for Tier-I). 4. Receive PRAN kit with account details. 5. At retirement (age 60), minimum 40% of corpus must be used to buy annuity (monthly pension); remaining 60% can be withdrawn tax-free.',
  '1800-110-069',
  'https://npscra.nsdl.co.in',
  'hi',
  ARRAY['NPS', 'pension', 'retirement', 'PRAN', 'पेंशन', 'बुढ़ापा', 'retirement savings', 'annuity']
),

-- 6. PM Jeevan Jyoti Bima Yojana
(
  'PM Jeevan Jyoti Bima Yojana',
  'प्रधानमंत्री जीवन ज्योति बीमा योजना',
  'Indian citizens aged 18 to 50 years with a savings bank account. Auto-debit of premium from bank account. Renewable annually. Life cover of Rs 2 lakh in case of death due to any reason.',
  'Savings bank account, Aadhaar card, consent-cum-declaration form for auto-debit (available at your bank branch).',
  '1. Visit your bank branch or enrol through net banking/mobile banking. 2. Submit the consent-cum-declaration form for auto-debit of Rs 436 per year. 3. Premium is auto-debited from bank account on 1 June each year (or at enrollment). 4. In case of policyholder''s death, nominee receives Rs 2 lakh. 5. Claim: nominee must contact the bank within 30 days with death certificate, claim form, and discharge receipt.',
  'Contact your bank branch',
  'https://jansuraksha.gov.in',
  'hi',
  ARRAY['jeevan jyoti', 'life insurance', 'PMJJBY', '2 lakh', 'bima', 'जीवन बीमा', '436 rupees', 'death benefit']
),

-- 7. PM Suraksha Bima Yojana
(
  'PM Suraksha Bima Yojana',
  'प्रधानमंत्री सुरक्षा बीमा योजना',
  'Indian citizens aged 18 to 70 years with a savings bank account. Renewable annually. Covers accidental death and permanent disability. Very low premium of Rs 20 per year.',
  'Savings bank account, Aadhaar card, consent-cum-declaration form for auto-debit.',
  '1. Visit your bank branch or enroll through net banking/mobile banking. 2. Submit consent form for annual auto-debit of Rs 20. 3. Coverage: Rs 2 lakh for accidental death or permanent total disability; Rs 1 lakh for permanent partial disability. 4. For claim: contact bank with FIR copy (if applicable), disability certificate from government doctor, hospital discharge summary, claim form.',
  'Contact your bank branch',
  'https://jansuraksha.gov.in',
  'hi',
  ARRAY['suraksha bima', 'accident insurance', 'PMSBY', '20 rupees', 'accidental death', 'दुर्घटना बीमा', 'disability']
),

-- 8. Atal Pension Yojana
(
  'Atal Pension Yojana',
  'अटल पेंशन योजना',
  'Indian citizens aged 18 to 40 years, not covered under any statutory social security scheme. Must have a savings bank account. Income tax payers are not eligible (from March 2022). Focus on unorganized sector workers.',
  'Savings bank account (Aadhaar-linked), Aadhaar card, mobile number.',
  '1. Visit your bank branch or post office where you have a savings account. 2. Fill the APY subscriber registration form choosing pension amount (Rs 1000, 2000, 3000, 4000, or 5000 per month). 3. Monthly contribution is auto-debited based on your age and chosen pension amount. 4. At age 60, guaranteed monthly pension is paid for life. 5. On subscriber''s death, spouse receives same pension; on spouse''s death, nominee gets accumulated corpus.',
  '1800-110-069',
  'https://npscra.nsdl.co.in/nsdlcra/APY.jsp',
  'hi',
  ARRAY['atal pension', 'APY', 'unorganized sector', 'pension 60', 'अटल पेंशन', 'retirement', 'mzadar', 'mazdoor']
),

-- 9. PM SVANidhi
(
  'PM SVANidhi',
  'प्रधानमंत्री स्ट्रीट वेंडर आत्मनिर्भर निधि',
  'Street vendors who were vending before 24 March 2020. Vendors with Certificate of Vending or Letter of Recommendation from Urban Local Body (ULB). Covers all urban street vendors including thela, khomcha, rehri, and footpath vendors.',
  'Aadhaar card, bank account details, vendor certificate or letter of recommendation from ULB, mobile number. For first loan: no collateral required.',
  '1. Download PM SVANidhi app or visit lendingkart.com/svanidhi or nearest Common Service Centre. 2. Apply for first loan of Rs 10,000 (no collateral). 3. Submit Aadhaar, bank details, and vendor certificate. 4. Loan disbursed within 30 days after verification by ULB. 5. Repay in monthly installments over 12 months. 6. Timely repayment qualifies for second loan of Rs 20,000, then third of Rs 50,000. 7. Cashback of up to Rs 1,200/year for digital transactions using UPI.',
  '1800-11-1979',
  'https://pmsvanidhi.mohua.gov.in',
  'hi',
  ARRAY['svanidhi', 'street vendor', 'rehri', 'thela', 'patri', 'micro loan', 'फेरीवाला', 'ठेला', '10000 loan', 'working capital']
),

-- 10. MGNREGS (Mahatma Gandhi National Rural Employment Guarantee Scheme)
(
  'MGNREGS',
  'महात्मा गांधी राष्ट्रीय ग्रामीण रोजगार गारंटी योजना',
  'Any adult member of a rural household willing to do unskilled manual work. No income limit. Legal right to 100 days of employment per household per financial year at minimum wages. If work not provided within 15 days of demand, unemployment allowance is paid.',
  'Aadhaar card, bank/post office account, photograph. Register at gram panchayat to get Job Card (free of cost).',
  '1. Register with your Gram Panchayat to get a Job Card (free). 2. Submit written application to Gram Panchayat when you need work — work must be provided within 15 days within 5 km radius. 3. Work is typically local infrastructure projects: roads, ponds, plantation, drainage. 4. Wages paid weekly directly to bank account as per state minimum wage (minimum Rs 191-357/day depending on state). 5. Check your job card, work demanded, attendance, and wages at nrega.nic.in.',
  '1800-11-0707',
  'https://nrega.nic.in',
  'hi',
  ARRAY['MGNREGA', 'NREGA', 'job card', '100 days work', 'rural employment', 'gram panchayat', 'मनरेगा', 'रोजगार', 'mazdoori', 'unskilled labour']
),

-- 11. Sukanya Samriddhi Yojana
(
  'Sukanya Samriddhi Yojana',
  'सुकन्या समृद्धि योजना',
  'Parents or legal guardians of a girl child below 10 years of age. Only one account per girl child. Maximum two accounts per family (exception for twins/triplets). Current interest rate: 8.2% per annum (compounded annually, tax-free).',
  'Birth certificate of the girl child, Aadhaar card and PAN card of parent/guardian, photograph of parent and girl child, initial deposit amount (minimum Rs 250).',
  '1. Visit nearest post office or authorized bank (SBI, all nationalized banks, some private banks). 2. Fill account opening form with girl child and parent/guardian details. 3. Make initial deposit (minimum Rs 250, maximum Rs 1.5 lakh/year). 4. Account matures 21 years from date of opening or at girl''s marriage after age 18. 5. 50% withdrawal allowed when girl turns 18 for education. 6. Tax benefit under 80C on deposits.',
  '1800-11-2011',
  'https://www.indiapost.gov.in',
  'hi',
  ARRAY['sukanya samriddhi', 'girl child', 'beti bachao', 'savings scheme', 'SSY', 'सुकन्या', 'बेटी', 'daughters savings', '8.2% interest']
),

-- 12. Senior Citizen Savings Scheme
(
  'Senior Citizen Savings Scheme',
  'वरिष्ठ नागरिक बचत योजना',
  'Indian citizens aged 60 years and above. Retired civilian government employees above 55 and retired defence personnel above 50 may also apply. Maximum investment Rs 30 lakh per individual. Current interest rate: 8.2% per annum, paid quarterly.',
  'Age proof (Aadhaar card, passport, voter ID), PAN card (mandatory for investment above Rs 50,000), retirement/pension documents (for early applicants), cheque for deposit amount, photographs.',
  '1. Visit nearest post office or authorized bank branch (SBI and most nationalized banks). 2. Fill account opening form (Form A). 3. Submit age proof, PAN card, and initial deposit by cheque. 4. Account tenure is 5 years, extendable by 3 years. 5. Interest paid quarterly to your bank account — regular income stream for senior citizens. 6. Premature closure allowed after 1 year with penalty. 7. Tax deduction under 80C for investments (TDS applicable on interest above Rs 50,000/year).',
  'Contact your nearest post office or bank branch',
  'https://www.indiapost.gov.in',
  'hi',
  ARRAY['senior citizen savings', 'SCSS', 'vrishta', '8.2 percent', 'quarterly interest', 'वरिष्ठ नागरिक', 'elderly savings', 'post office scheme', '60 years']
),

-- 13. PM Vaya Vandana Yojana
(
  'PM Vaya Vandana Yojana',
  'प्रधानमंत्री वय वंदना योजना',
  'Indian citizens aged 60 years and above. Maximum investment: Rs 15 lakh per senior citizen. Provides guaranteed pension (10.5% per annum for 10 years policy term) payable monthly, quarterly, half-yearly or annually. Available through LIC of India only.',
  'Age proof (Aadhaar/passport/voter ID), Aadhaar card, bank account details, cancelled cheque, PAN card, passport-size photographs.',
  '1. Visit nearest LIC branch office or apply online at licindia.in. 2. Fill PMVVY application form and choose pension frequency (monthly/quarterly/half-yearly/yearly). 3. Make a one-time lump sum investment (minimum Rs 1.56 lakh for monthly pension of Rs 1,000; maximum Rs 15 lakh for monthly pension of Rs 9,250). 4. Pension credited to bank account as per chosen frequency. 5. After 10-year policy term, purchase price (original investment) returned to policyholder. 6. On death during policy term, purchase price paid to nominee. Note: Scheme may be extended — check licindia.in for current status.',
  '022-67819281',
  'https://licindia.in',
  'hi',
  ARRAY['vaya vandana', 'PMVVY', 'LIC pension', 'senior pension', '60 plus', 'वय वंदना', 'वृद्धावस्था पेंशन', 'monthly pension LIC', 'guaranteed pension']
),

-- 14. Indira Gandhi National Old Age Pension
(
  'Indira Gandhi National Old Age Pension Scheme',
  'इंदिरा गांधी राष्ट्रीय वृद्धावस्था पेंशन योजना',
  'BPL (Below Poverty Line) households. Age 60-79 years receive Rs 200/month from Centre (states add their share, total varies); age 80 and above receive Rs 500/month from Centre. No contribution required from beneficiary.',
  'Age proof (birth certificate, voter ID, Aadhaar), BPL card or certificate from gram panchayat/ward councillor, bank account passbook (Aadhaar-linked), photograph.',
  '1. Apply at your Gram Panchayat office (rural) or Municipal Ward Office (urban). 2. Submit application form with age proof, BPL certificate, and bank account details. 3. Application verified by Block Development Officer (BDO) or social welfare department. 4. After approval, pension credited monthly to bank account via DBT. 5. If not receiving pension despite eligibility, contact District Social Welfare Officer or call helpline. 6. Annual verification of life certificate required (can be submitted at bank or Jeevan Pramaan centres).',
  '1800-11-2890',
  'https://nsap.nic.in',
  'hi',
  ARRAY['old age pension', 'IGNOAPS', 'vriddhavasta pension', 'BPL pension', '60 year pension', 'वृद्धावस्था पेंशन', 'बुढ़ापा पेंशन', '200 rupees pension', '500 rupees pension', 'NSAP']
),

-- 15. PM Ujjwala Yojana
(
  'PM Ujjwala Yojana',
  'प्रधानमंत्री उज्ज्वला योजना',
  'BPL (Below Poverty Line) women aged 18 and above who do not have an existing LPG connection in the household. Priority to SC/ST households, PM Awas Yojana beneficiaries, Antyodaya Anna Yojana card holders, forest dwellers, PMAY (Gramin) beneficiaries, and tea garden workers.',
  'BPL ration card or Pradhan Mantri Awas Yojana letter or Antyodaya Anna Yojana card, Aadhaar card of the woman applicant, bank account details (Aadhaar-linked), passport-size photograph.',
  '1. Visit nearest LPG distributor (Indane/HP Gas/Bharat Gas). 2. Fill KYC form (available free at distributor). 3. Submit BPL proof, Aadhaar card, and bank account details. 4. Subsidy for connection (security deposit and stove) provided by government via DBT. 5. First LPG cylinder provided free. 6. Subsequent refills: check eligibility for subsidized rates under PAHAL scheme. 7. If no distributor nearby, apply through nearest CSC or Gram Panchayat.',
  '1800-233-3555',
  'https://pmujjwalayojana.com',
  'hi',
  ARRAY['ujjwala', 'LPG connection', 'gas cylinder', 'BPL women', 'cooking gas', 'उज्ज्वला', 'एलपीजी', 'gas connection free', 'chulha', 'smokeless kitchen']
);
