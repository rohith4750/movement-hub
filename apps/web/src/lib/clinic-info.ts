/**
 * Verified clinic details from Movement Hub's Google Business Profile & clinic signboard.
 * Single source of truth for web portal, TV boards, and API fallbacks.
 */
export const CLINIC_INFO = {
  name: "Movement Hub Physiotherapy & Rehab",
  shortName: "Movement Hub",
  category: "Physiotherapy Center",
  tagline: "Stability | Mobility | Strength",
  phone: "+91 90007 07795",
  phoneRaw: "+919000707795",
  phoneDisplay: "090007 07795",
  address: "Fourth floor, Door 3, 13-/1, Vinayaka Nagar, Puppalguda, Hyderabad, Telangana 500089",
  shortAddress: "4th Floor, Vinayaka Nagar, Puppalguda, Hyderabad 500089",
  city: "Hyderabad",
  state: "Telangana",
  pincode: "500089",
  opensAt: "09:00",
  opensLabel: "Opens 9 AM",
  googleRating: 5.0,
  googleReviewCount: 50,
  googleUrl: "https://share.google/Tv9BvrpDuMO1mdT3j",
  services: [
    "Arthritis treatment",
    "Back pain",
    "Balance exercise therapy",
    "Foot and ankle pain",
  ],
  /** The clinic's position (given by the clinic). Staff can only check in within `checkInRadiusM` metres of it. */
  location: { latitude: 17.398476, longitude: 78.364975 },
  checkInRadiusM: 150,
} as const;
