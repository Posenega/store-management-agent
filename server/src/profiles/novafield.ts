// Novafield Care Solutions' house rules, from the founder's nova-product-page
// skill. The SKU letters are the ones in use in Novafield's Odoo (read on
// 2026-12-22), plus the two the skill reserves (WCH and SHC).

import { NOVAFIELD_SHOP } from "./novafieldShop";
import type { ClientProfile } from "./types";

export const NOVAFIELD: ClientProfile = {
  id: "novafield",
  label: "Novafield Care Solutions",
  brand: "Novafield Care Solutions",
  sku: {
    prefix: "NFC",
    letters: [
      { letters: "PIL", kinds: ["pillow"] },
      { letters: "CUS", kinds: ["cushion"] },
      { letters: "CAN", kinds: ["cane", "walking cane", "walking stick"] },
      { letters: "WLK", kinds: ["walker", "walking frame"] },
      { letters: "TSF", kinds: ["toilet frame", "toilet safety frame"] },
      { letters: "MAT", kinds: ["mattress"] },
      { letters: "PLO", kinds: ["pill organizer", "pill organiser", "pill box"] },
      { letters: "PTA", kinds: ["patient turning", "turning aid", "repositioning aid"] },
      { letters: "CST", kinds: ["cast cover", "bandage cover"] },
      { letters: "WCH", kinds: ["wheelchair"] },
      { letters: "SHC", kinds: ["shower chair"] },
    ],
  },
  categories: ["Mobility Aids", "Pillows & Sleep Support", "Back & Seat Support", "Bathroom Safety"],
  naming:
    'model or brand name first when the product has one, then what it is, in title case, under 55 characters. Like these: "TruSleep Butterfly Memory Foam Pillow"; "DUO CONTOUR Memory Foam Lumbar Support Cushion"; "2in1 Adjustable Walking Cane with 360° Pivot Base"; "Toilet Safety Frame, Adjustable & Foldable".',
  writing: [
    "The readers are often older people, patients and the relatives who care for them. Be accurate, calm and easy to scan.",
    'Use American spelling: aluminum, color, minimize, personalized. This includes labels, such as a "Color" row.',
    "When the sources give a value in metric and in another unit, write metric first and the other in brackets: 150 kg (330 lbs). Never work out the other unit yourself. Write dimensions with the × sign: 60 × 40 × 12 cm.",
    'Write model names the way the document does, capitals included (TruSleep, DUO CONTOUR, 2in1). The company is "Novafield Care Solutions", or "Novafield" for short.',
    '<strong> goes on a number or a key property. <em> marks a use, a condition or a short descriptive phrase. Use each at most once in a sentence, and not in every sentence.',
    'Never write "corrects posture", "eliminates", "guaranteed", "doctor recommended" or "pain-free".',
    'Suitability depends on the person. Say so where it matters: "when recommended by a healthcare professional", "depending on individual mobility needs".',
  ],
  page: {
    layout: [
      "Each short bullet opens with the feature in <strong>. The hard facts go there: capacity, adjustment range, size, weight, warranty.",
      "Aim for eight feature cards, covering what a buyer weighs: capacity or strength, adjustability, comfort or grip, safety, materials, portability or storage, care, and what is included or the warranty. A card no source supports is left out.",
      'Section headings are short and say something ("Fits your bathroom, no installation"), not labels ("Installation").',
      '"Who is it for?" names six or seven groups when the sources support that many.',
      'Every description has the "Good to know" note.',
      'The description ends with a foot. For mobility, bathroom and other aids: "Novafield Care Solutions. Supporting your everyday well-being." For comfort products such as pillows and cushions, a disclaimer in this form, with the product\'s own name and use: "TruSleep is intended for sleeping comfort and support. It is not intended to diagnose, treat or cure medical conditions. Individual comfort and results may vary."',
      "In the second tab the weight limit, when there is one, is the first safety instruction and is in <strong>.",
      "The main keyword is the generic name a buyer in Lebanon would type. Use it two to five times in the description, always in natural sentences.",
    ],
    firstTab: "Specifications",
    secondTabs: [
      { title: "Care & Safety", use: "mobility and bathroom aids" },
      { title: "Use & Care", use: "comfort products such as pillows and cushions" },
      { title: "Use & Safety", use: "products that need adjusting before use, such as canes" },
    ],
  },
  search: { titleEnding: " | Novafield Lebanon", descriptionEnding: "Available in Lebanon." },
  shop: NOVAFIELD_SHOP,
};
