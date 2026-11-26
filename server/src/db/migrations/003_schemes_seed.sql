-- Phase 4: seed the schemes table with real schemes for elderly Indians.
--
-- Every helpline and source URL below was verified against an
-- official source on 26 Nov 2026 (PIB / Ministry of Social Justice
-- & Empowerment, National Health Authority, Ministry of Rural
-- Development, India Post, PFRDA, NALSA). Where no official
-- helpline could be verified, helpline is NULL — never invented.
--
-- Dropped on purpose: Pradhan Mantri Vaya Vandana Yojana (PMVVY).
-- It closed to new enrolments on 31 Mar 2023, so offering it to a
-- caller asking for a pension would be wrong. Existing PMVVY
-- policyholders keep their pension; they can ask LIC at their
-- branch.
--
-- Idempotent: each row is inserted only if a scheme with the same
-- name is not already there, so the migration can run twice.

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords)
SELECT 'Elder Line — National Helpline for Senior Citizens', 'Elder Line — Varishth Nagrik Helpline',
  'Any senior citizen (60 years and above), or their family member, anywhere in India.',
  'No documents needed to call.',
  'Call 14567, free, 8 AM to 8 PM, all 7 days. Help with pension, legal issues, abuse, old age homes, and emotional support.',
  '14567', 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1742375&reg=3&lang=2', 'hi',
  ARRAY['elder', 'elderline', 'helpline', 'senior', 'citizen', 'madad', 'shikayat', 'abuse', 'buzurg', '14567']
WHERE NOT EXISTS (SELECT 1 FROM schemes WHERE name = 'Elder Line — National Helpline for Senior Citizens');

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords)
SELECT 'Ayushman Bharat Pradhan Mantri Jan Arogya Yojana (PM-JAY)', 'Ayushman Bharat Yojana',
  'Poor and vulnerable families as per SECC data; all senior citizens aged 70 and above are covered. Check eligibility on the website or by calling the helpline.',
  'Aadhaar card and ration card to check eligibility and get the Ayushman card.',
  'Check eligibility at pmjay.gov.in or call 14555. Get the Ayushman card at an empanelled hospital or Common Service Centre, then get cashless treatment up to Rs. 5 lakh per family per year.',
  '14555', 'https://www.pmjay.gov.in/', 'hi',
  ARRAY['ayushman', 'pmjay', 'health', 'insurance', 'hospital', 'ilaaj', 'card', 'swasthya', 'bima']
WHERE NOT EXISTS (SELECT 1 FROM schemes WHERE name = 'Ayushman Bharat Pradhan Mantri Jan Arogya Yojana (PM-JAY)');

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords)
SELECT 'Old Age Pension — National Social Assistance Programme (IGNOAPS)', 'Vridhavastha Pension Yojana',
  '60 years and above, from a Below Poverty Line (BPL) household. Central help is Rs. 200 per month (60–79 years) and Rs. 500 per month (80 years and above); the state adds its own share.',
  'Aadhaar card, BPL ration card, age proof, bank account details, and a passport-size photo.',
  'Apply at the panchayat office, block office, or through the state social welfare department. Pension is paid by Direct Benefit Transfer into the bank account.',
  NULL, 'https://nsap.nic.in', 'hi',
  ARRAY['pension', 'old', 'age', 'vridha', 'budhapa', 'bpl', 'nsap', 'monthly', 'vridhavastha']
WHERE NOT EXISTS (SELECT 1 FROM schemes WHERE name = 'Old Age Pension — National Social Assistance Programme (IGNOAPS)');

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords)
SELECT 'Senior Citizens Savings Scheme (SCSS)', 'Varishth Nagrik Bachat Yojana',
  '60 years and above (55 and above on voluntary retirement). Deposit Rs. 1,000 to Rs. 30 lakh for 5 years.',
  'Aadhaar card, PAN card, age proof, and a passport-size photo.',
  'Open an account at any post office or bank. Interest is 8.2% per year, paid every 3 months into the savings account.',
  NULL, 'https://www.indiapost.gov.in', 'hi',
  ARRAY['savings', 'bachat', 'interest', 'byaj', 'deposit', 'jama', 'scss', 'post', 'office', 'scheme']
WHERE NOT EXISTS (SELECT 1 FROM schemes WHERE name = 'Senior Citizens Savings Scheme (SCSS)');

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords)
SELECT 'Atal Pension Yojana (APY)', 'Atal Pension Yojana',
  'Indian citizens aged 18 to 40 with a bank savings account, who are not income-tax payers. Gives a guaranteed pension of Rs. 1,000 to Rs. 5,000 per month from age 60 for life.',
  'Aadhaar card and a bank savings account.',
  'Join at any bank branch or post office, or through the bank app. A small amount is auto-debited every month until age 60.',
  '1800 110 069', 'https://www.pfrda.org.in', 'hi',
  ARRAY['atal', 'pension', 'apy', 'unorganised', 'pfrda', 'retirement', 'guaranteed']
WHERE NOT EXISTS (SELECT 1 FROM schemes WHERE name = 'Atal Pension Yojana (APY)');

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords)
SELECT 'Rashtriya Vayoshri Yojana (RVY)', 'Rashtriya Vayoshri Yojana',
  'Senior citizens aged 60 and above, from a BPL household or with monthly income up to Rs. 15,000, suffering from an age-related disability such as low vision, hearing loss, loss of teeth, or difficulty walking.',
  'Aadhaar card, BPL ration card or income proof, and a medical certificate for the disability.',
  'Devices are given free in camps organised by ALIMCO with the district administration. Ask at the district social welfare office when the next camp is.',
  NULL, 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1485403&ui=2&tf=1&pli=1&reg=48&lang=2', 'hi',
  ARRAY['hearing', 'aid', 'wheelchair', 'chashma', 'spectacles', 'walking', 'stick', 'device', 'sahayata', 'sunai', 'vayoshri', 'denture']
WHERE NOT EXISTS (SELECT 1 FROM schemes WHERE name = 'Rashtriya Vayoshri Yojana (RVY)');

INSERT INTO schemes (name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url, language, keywords)
SELECT 'Free Legal Aid for Senior Citizens (NALSA)', 'Muft Kanooni Sahayata',
  'Senior citizens who need legal help — maintenance from children, property disputes, abuse, or denial of benefits.',
  'Aadhaar card and papers related to the problem, if any. No fee is charged.',
  'Call the NALSA toll-free helpline 15100, or visit the District Legal Services Authority at the district court.',
  '15100', 'https://nalsa.gov.in/', 'hi',
  ARRAY['legal', 'kanoon', 'kanooni', 'vakil', 'court', 'property', 'dispute', 'maintenance', 'muft', 'nalsa', 'jagah']
WHERE NOT EXISTS (SELECT 1 FROM schemes WHERE name = 'Free Legal Aid for Senior Citizens (NALSA)');
