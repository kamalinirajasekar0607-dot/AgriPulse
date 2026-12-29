import {
  BuyerMatch,
  HarvestLot,
  MatchScoreBreakdown,
  UserProfile,
} from '../types/domain';

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function computeLocationScore(lotLocation: string, buyerLocation: string): number {
  const lotTokens = normalize(lotLocation).split(/[,\s]+/).filter(Boolean);
  const buyerTokens = normalize(buyerLocation).split(/[,\s]+/).filter(Boolean);

  if (normalize(lotLocation) === normalize(buyerLocation)) return 20;

  const shared = lotTokens.filter((token) => buyerTokens.includes(token));
  if (shared.length >= 1) return 15;

  return 7; // Regional hub fallback
}

/**
 * Transparent 5-factor Smart Buyer Matching Engine (0–100 points):
 *  1. Produce Type (30 pts)
 *  2. Quantity Fit (20 pts)
 *  3. Location Proximity (20 pts)
 *  4. Price Compatibility (15 pts)
 *  5. Urgency & Spoilage Stage Alignment (15 pts)
 */
export function matchBuyersForLot(
  lot: HarvestLot,
  buyers: UserProfile[]
): BuyerMatch[] {
  const cropNorm = normalize(lot.cropName);
  const isAtRisk =
    lot.freshness.stage === 'Moderate' || lot.freshness.stage === 'Severe';
  const isUrgent =
    lot.freshness.urgency === 'High' || lot.freshness.urgency === 'Critical';

  const matches: BuyerMatch[] = buyers
    .filter((u) => u.role === 'buyer' && u.buyerPreferences)
    .map((buyer) => {
      const prefs = buyer.buyerPreferences!;
      const reasons: string[] = [];

      // 1. Produce Type (30 pts)
      const prefersCrop = prefs.preferredCrops.some((c) => {
        const cn = normalize(c);
        return cn === 'all' || cn === cropNorm || cropNorm.includes(cn) || cn.includes(cropNorm);
      });
      const produceTypeScore = prefersCrop ? 30 : 8;
      reasons.push(
        prefersCrop
          ? `Actively sources ${lot.cropName}`
          : `General produce buyer (secondary fit for ${lot.cropName})`
      );

      // 2. Quantity Fit (20 pts)
      let quantityScore = 5;
      if (
        lot.quantityKg >= prefs.minQuantityKg &&
        lot.quantityKg <= prefs.maxQuantityKg
      ) {
        quantityScore = 20;
        reasons.push(
          `Quantity (${lot.quantityKg} kg) fits capacity (${prefs.minQuantityKg}–${prefs.maxQuantityKg} kg)`
        );
      } else if (lot.quantityKg < prefs.minQuantityKg) {
        quantityScore = 10;
        reasons.push(`Below buyer min lot (${prefs.minQuantityKg} kg), partial bundle possible`);
      } else {
        quantityScore = 12;
        reasons.push(`Exceeds single-order cap (${prefs.maxQuantityKg} kg), split pickup possible`);
      }

      // 3. Location Proximity (20 pts)
      const locationScore = computeLocationScore(lot.location, buyer.location);
      reasons.push(
        locationScore >= 15
          ? `Nearby hub: ${buyer.location}`
          : `Inter-city logistics required (${buyer.location})`
      );

      // 4. Price Compatibility (15 pts)
      let priceScore = 4;
      if (prefs.maxPricePerKg >= lot.pricePerKg) {
        priceScore = 15;
        reasons.push(
          `Asking ₹${lot.pricePerKg}/kg is within buyer cap (₹${prefs.maxPricePerKg}/kg)`
        );
      } else if (prefs.maxPricePerKg >= lot.pricePerKg * 0.8) {
        priceScore = 9;
        reasons.push(
          `Close to price cap (₹${prefs.maxPricePerKg}/kg vs ₹${lot.pricePerKg}/kg)`
        );
      } else {
        reasons.push(
          `Price gap (buyer max ₹${prefs.maxPricePerKg}/kg vs ₹${lot.pricePerKg}/kg)`
        );
      }

      // 5. Urgency & Freshness Alignment (15 pts)
      let urgencyScore = 8;
      if (isAtRisk) {
        if (prefs.acceptsModerateOrSevere && prefs.fastPickupHours <= 12) {
          urgencyScore = 15;
          reasons.push(
            `Accepts ${lot.freshness.stage} lots with fast ${prefs.fastPickupHours}h pickup`
          );
        } else if (prefs.acceptsModerateOrSevere) {
          urgencyScore = 11;
          reasons.push(`Accepts ${lot.freshness.stage} produce for secondary use`);
        } else {
          urgencyScore = 2;
          reasons.push(`Buyer prefers Fresh/Early Spoilage only`);
        }
      } else if (isUrgent) {
        urgencyScore = prefs.fastPickupHours <= 12 ? 15 : 9;
        reasons.push(`Fast dispatch (${prefs.fastPickupHours}h SLA) suits ${lot.freshness.urgency} urgency`);
      } else {
        urgencyScore = !prefs.acceptsModerateOrSevere ? 15 : 11;
        reasons.push(`Grade-A freshness matches ${prefs.businessType}`);
      }

      const breakdown: MatchScoreBreakdown = {
        produceTypeScore,
        quantityScore,
        locationScore,
        priceScore,
        urgencyScore,
      };

      const totalScore =
        produceTypeScore +
        quantityScore +
        locationScore +
        priceScore +
        urgencyScore;

      let recommendedUse = 'Direct Fresh Market Sale';
      if (lot.freshness.stage === 'Severe') {
        recommendedUse =
          prefs.businessType === 'Bio-Compost / Feed'
            ? 'Bio-Compost / Feed Valorization'
            : 'Immediate Secondary Diversion';
      } else if (lot.freshness.stage === 'Moderate') {
        recommendedUse =
          prefs.businessType === 'Food Processing'
            ? 'Sauce / Pulp / Juice Processing'
            : 'Rapid Discounted Wholesale';
      } else if (lot.freshness.stage === 'Early Spoilage') {
        recommendedUse = 'Same-Day Local Mandi / Cold Dispatch';
      }

      return {
        buyerId: buyer.id,
        buyerName: buyer.name,
        organizationName: buyer.organizationName || buyer.name,
        businessType: prefs.businessType,
        buyerLocation: buyer.location,
        minQuantityKg: prefs.minQuantityKg,
        maxQuantityKg: prefs.maxQuantityKg,
        maxPricePerKg: prefs.maxPricePerKg,
        totalScore,
        breakdown,
        matchReasons: reasons,
        recommendedUse,
      };
    });

  return matches.sort((a, b) => b.totalScore - a.totalScore);
}
