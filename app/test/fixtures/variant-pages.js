'use strict';
// SF Κέντρο — σελίδες για το τεστ «Κωδικοί Ξ» (test/identity.js, 8/12): ΣΥΝΘΕΤΙΚΕΣ σελίδες με JSON-LD, όπως τις γράφουν τα
// καταστήματα — μεγέθη στον κωδικό (πραγμ. μορφή 5.11 74369-019-L), μία σελίδα με πολλά μεγέθη και χρώματα (κάθε παραλλαγή
// με δικό της κωδικό και EAN), σελίδα χωρίς κωδικό για το AI. EAN συνθετικά με σωστό ψηφίο ελέγχου· τιμές φανταστικές.
const ld = (o) => `<html><head><title>${o.name}</title><script type="application/ld+json">${JSON.stringify(o)}</script></head><body><h1>${o.name}</h1></body></html>`;
const offer = (p) => ({ '@type': 'Offer', price: p, priceCurrency: 'EUR', availability: 'https://schema.org/InStock' });
const EAN = { blackL: '5200000000016', blackXL: '5200000000023', khakiL: '5200000000030' };
const v = (name, color, size, sku, gtin13, p) => ({ '@type': 'Product', name, color, size, sku, gtin13, offers: offer(p) });
module.exports = {
  EAN,
  pages: {
    // ίδια βάση κωδικού, άλλο μέγεθος — οι τίτλοι ΔΕΝ γράφουν μέγεθος
    sizeXL: ld({ '@context': 'https://schema.org', '@type': 'Product', name: '5.11 Stryke Pant Black', brand: '5.11', sku: '74369-019-XL', offers: offer(95) }),
    sizeL: ld({ '@context': 'https://schema.org', '@type': 'Product', name: '5.11 Stryke Pant Black', brand: '5.11', sku: '74369-019-L', offers: offer(96) }),
    // μία σελίδα, πολλά μεγέθη και χρώματα, κάθε παραλλαγή με τον κωδικό και το EAN της· ο κωδικός της σελίδας (74369) ≠
    // κωδικός παραλλαγής· τίτλος με άλλες λέξεις (Tactical Pant) — οι κανόνες μόνοι τους δεν λένε «ίδιο»
    multi: ld({ '@context': 'https://schema.org', '@type': 'ProductGroup', name: '5.11 Tactical Pant 74369', brand: { '@type': 'Brand', name: '5.11' }, sku: '74369', productGroupID: '74369', variesBy: ['https://schema.org/color', 'https://schema.org/size'],
      hasVariant: [v('Black L', 'Black', 'L', '74369-019-L', EAN.blackL, 97), v('Black XL', 'Black', 'XL', '74369-019-XL', EAN.blackXL, 97), v('Khaki L', 'Khaki', 'L', '74369-055-L', EAN.khakiL, 97)] }),
    // χωρίς κωδικό και EAN: «ίδιο» μόνο από λέξεις → το AI ρωτιέται
    aiPage: ld({ '@context': 'https://schema.org', '@type': 'Product', name: '5.11 Stryke Pant Black', brand: '5.11', offers: offer(94) }),
  },
};
