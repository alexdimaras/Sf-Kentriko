'use strict';
// SF Κέντρο — σελίδες για το τεστ «Κωδικοί Ι» (test/identity.js): ΣΥΝΘΕΤΙΚΕΣ σελίδες με JSON-LD, όπως τις γράφουν τα
// καταστήματα, για το MISERICORDIA. Τα στοιχεία (από τον χρήστη, 7/12, δεν ελέγχθηκαν από εδώ): επίσημη Extrema Ratio
// 04.1000.0479, εκδόσεις BLACK / DESERT, νάιλον θήκη μέσα, Kydex χωριστά · καταστήματα: BLACK 0479/BLK/CIV, DESERT 0479/SW/D.
// Τιμές και ονόματα καταστημάτων φανταστικά.
const ld = (o) => `<html><head><title>${o.name}</title><script type="application/ld+json">${JSON.stringify(o)}</script></head><body><h1>${o.name}</h1></body></html>`;
const offer = (p) => ({ '@type': 'Offer', price: p, priceCurrency: 'EUR', availability: 'https://schema.org/InStock' });
module.exports = {
  // ο κατασκευαστής: μία σελίδα για το μοντέλο, οι εκδόσεις ως παραλλαγές χωρίς δικό τους κωδικό
  maker: ld({ '@context': 'https://schema.org', '@type': 'ProductGroup', name: 'MISERICORDIA', brand: { '@type': 'Brand', name: 'Extrema Ratio' }, mpn: '04.1000.0479', productGroupID: '04.1000.0479',
    description: 'The Misericordia is supplied with a nylon sheath (included). The Kydex sheath is sold separately.', variesBy: ['https://schema.org/color'],
    hasVariant: [{ '@type': 'Product', name: 'MISERICORDIA BLACK', color: 'Black', offers: offer(250) }, { '@type': 'Product', name: 'MISERICORDIA DESERT', color: 'Desert', offers: offer(250) }] }),
  shopBlack: ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Extrema Ratio Misericordia Black', brand: 'Extrema Ratio', sku: '0479/BLK/CIV', description: 'Black finish. Nylon sheath included.', offers: offer(239) }),
  shopDesert: ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Extrema Ratio Misericordia Desert', brand: 'Extrema Ratio', sku: '0479/SW/D', description: 'Desert finish. Nylon sheath included.', offers: offer(239) }),
  shopBundle: ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Extrema Ratio Misericordia Black + Kydex sheath', brand: 'Extrema Ratio', description: 'Knife with an extra Kydex sheath.', offers: offer(310) }),
  accessory: ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Extrema Ratio Kydex Sheath for Misericordia', brand: 'Extrema Ratio', sku: 'KYD-0479', offers: offer(70) }),
  // (8/12) ο κωδικός του ΤΙΤΛΟΥ μας (0479/SW/CIV) μόνο στην περιγραφή · και το ίδιο μετά από 3.000 χαρακτήρες κειμένου
  descSame: ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', description: 'Black version — code 0479/SW/CIV. Nylon sheath included.', offers: offer(241) }),
  descLong: ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', description: 'A fighting knife of the Italian maker. '.repeat(80) + 'Black version — code 0479/SW/CIV. Nylon sheath included.', offers: offer(243) }),
  descOnly: ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Extrema Ratio Misericordia', brand: 'Extrema Ratio', description: 'Black version — code 0479/BLK/CIV. Nylon sheath included.', offers: offer(245) }),
};
