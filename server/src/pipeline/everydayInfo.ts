// Grounded everyday answers (Phase 4).
//
// A small curated source for everyday questions — UPI, pension
// status, Jeevan Pramaan, helplines, a lost phone or card, and
// the electricity bill. The answers are fixed text in this file,
// written in simple Hindi/Hinglish, each with a source note.
// Nothing here is live-scraped and nothing comes from model
// memory: if a question matches no topic, the caller gets the
// same don't-know path as a scheme question with no match
// (see llm.ts dontKnowMessage), never an invented answer.

export interface EverydayAnswer {
  id: string;
  /** Short answer in simple Hindi/Hinglish. */
  answerHi: string;
  /** Short answer in simple English. */
  answerEn: string;
  /** Where the answer comes from, for the record (not spoken). */
  source: string;
}

export interface EverydayTopic extends EverydayAnswer {
  /** Words that point at this topic, in Hindi and English. */
  keywords: string[];
}

export const EVERYDAY_TOPICS: EverydayTopic[] = [
  {
    id: 'upi-payment',
    keywords: [
      'upi', 'payment', 'pay', 'paise', 'bhejna', 'bhejo', 'transfer',
      'google', 'paytm', 'phonepe', 'bhim', 'qr', 'scan',
      'यूपीआई', 'पैसे', 'भेजना', 'पेमेंट', 'पेटीएम', 'फोनपे',
    ],
    answerHi:
      'UPI se paise bhejne ke liye apne phone mein UPI app kholiye, paise bhejne wale ka number ya QR scan kijiye, rakam likhiye, aur UPI PIN daliye. Yaad rakhiye: OTP ya UPI PIN kisi ko kabhi mat batayiye, bank kabhi nahi mangta. Agar paise kat gaye par pahunche nahi, to 24 se 48 ghante intezaar kijiye, phir apne bank ko call kijiye.',
    answerEn:
      'To send money by UPI, open your UPI app, pick the person by number or scan their QR code, enter the amount, and enter your UPI PIN. Never share your OTP or UPI PIN with anyone — the bank never asks for it. If money was debited but not received, wait 24 to 48 hours, then call your bank.',
    source: 'NPCI / UPI app guidance; bank safety advice (never share OTP or PIN).',
  },
  {
    id: 'pension-status',
    keywords: [
      'pension', 'status', 'aayegi', 'aayega', 'aayi',
      'pensioner', 'vridha',
      'पेंशन', 'स्टेटस', 'वृद्धावस्था', 'वृद्धा', 'बुढ़ापा',
    ],
    answerHi:
      'Pension ki sthiti jaanne ke liye apni bank passbook dekhiye ya bank jaakar poochiye. Aap UMANG app par bhi pension ki jaankari dekh sakte hain. Har saal November mein Jeevan Pramaan (life certificate) dena hota hai, warna pension ruk sakti hai. Madad ke liye Elder Line 14567 par call kijiye.',
    answerEn:
      'To check your pension status, look at your bank passbook or ask at your bank. You can also check it on the UMANG app. Every year in November you must give your Jeevan Pramaan life certificate, or the pension can stop. For help, call Elder Line on 14567.',
    source: 'NSAP / Jeevan Pramaan guidance; Elder Line 14567.',
  },
  {
    id: 'jeevan-pramaan',
    keywords: [
      'jeevan', 'pramaan', 'life', 'certificate', 'praman', 'november',
      'jivit',
      'जीवन', 'प्रमाण', 'जीवित', 'सर्टिफिकेट',
    ],
    answerHi:
      'Jeevan Pramaan ek life certificate hai jo har saal November mein dena hota hai, taaki pension chalti rahe. Aap ise apne bank, post office ya Common Service Centre par de sakte hain, ya face-authentication wale Jeevan Pramaan app se ghar se bhi de sakte hain. Aadhaar card saath le jaaiye.',
    answerEn:
      'Jeevan Pramaan is a life certificate you must give every year in November, so that your pension keeps coming. You can give it at your bank, post office or Common Service Centre, or from home with the Jeevan Pramaan face-authentication app. Take your Aadhaar card with you.',
    source: 'jeevanpramaan.gov.in',
  },
  {
    id: 'helplines',
    keywords: [
      'helpline', 'madad', 'number', 'emergency', 'shikayat', 'complaint',
      'police', 'fraud', 'dhokha',
      'हेल्पलाइन', 'मदद', 'पुलिस', 'शिकायत', 'नंबर', 'धोखा',
    ],
    answerHi:
      'Zaroori number ye hain: emergency ke liye 112, buzurgon ki madad ke liye Elder Line 14567, muft kanooni madad ke liye 15100, online dhokhadhadi ke liye 1930, aur Ayushman Bharat ke liye 14555. Inme se kisi ek ko call karke bataiye kya madad chahiye.',
    answerEn:
      'The important numbers are: 112 for emergencies, Elder Line 14567 for senior citizens, 15100 for free legal aid, 1930 for online fraud, and 14555 for Ayushman Bharat. Call the one you need and tell them what help you want.',
    source: 'Government of India helplines (112, 14567, 15100, 1930, 14555).',
  },
  {
    id: 'lost-phone-card',
    keywords: [
      'kho', 'gaya', 'gayab', 'chori', 'lost', 'stolen', 'card', 'block',
      'sim',
      'खो', 'गया', 'चोरी', 'कार्ड', 'ब्लॉक', 'सिम', 'फोन',
    ],
    answerHi:
      'Phone ya card kho jaaye to pehle apne bank ko turant call karke card block karwaiye. Phir apni telecom company ko call karke SIM block karwaiye. Agar kisi ne paise nikaale hain to 1930 par cyber fraud ki shikayat kijiye aur police ko bhi batayiye.',
    answerEn:
      'If your phone or card is lost, first call your bank at once and get the card blocked. Then call your telecom company and get the SIM blocked. If money was taken, report it on 1930 for cyber fraud and tell the police too.',
    source: 'Bank and telecom blocking guidance; cyber fraud helpline 1930.',
  },
  {
    id: 'electricity-bill',
    keywords: [
      'bijli', 'bill', 'electricity', 'light', 'meter', 'unit',
      'बिजली', 'बिल', 'मीटर', 'यूनिट',
    ],
    answerHi:
      'Bijli ka bill aap apne state ke bijli board ke office par, ya paas ke Common Service Centre par bhar sakte hain. Bill par likha consumer number saath le jaaiye. Agar bill bahut zyada aaya hai to bijli board ke office mein shikayat kijiye.',
    answerEn:
      'You can pay your electricity bill at your state electricity board office, or at a nearby Common Service Centre. Take the consumer number printed on the bill with you. If the bill is much higher than usual, complain at the electricity board office.',
    source: 'State electricity board / Common Service Centre guidance.',
  },
];

/**
 * Finds the curated everyday answer for a transcript, or null
 * when no topic matches. Matching is by keyword overlap; the
 * topic with the most matching words wins, so a question about
 * "UPI payment" finds the UPI topic and not the pension one.
 */
export function findEverydayAnswer(transcript: string): EverydayAnswer | null {
  const words = transcript
    .toLowerCase()
    .split(/[^a-z\u0900-\u097F]+/)
    .filter((w) => w.length > 2);

  let best: EverydayTopic | null = null;
  let bestHits = 0;
  for (const topic of EVERYDAY_TOPICS) {
    let hits = 0;
    for (const word of words) {
      if (topic.keywords.includes(word)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      best = topic;
    }
  }
  if (!best || bestHits === 0) return null;
  return best;
}

/** The answer in the caller's language. */
export function answerInLanguage(answer: EverydayAnswer, language: string): string {
  return language === 'en' ? answer.answerEn : answer.answerHi;
}
