export interface CuisineMedia {
  src: string;
  srcSet?: string;
  sizes?: string;
  width: number;
  height: number;
  alt: string;
  label: string;
  illustrative: true;
}

const NORTH_INDIAN: CuisineMedia = {
  src: "/images/cuisine-north-indian.webp",
  width: 960,
  height: 540,
  alt: "Illustrative North Indian meal with paneer curry, dal, jeera rice, and flatbread",
  label: "Illustrative cuisine imagery",
  illustrative: true,
};

const SOUTH_INDIAN: CuisineMedia = {
  src: "/images/cuisine-south-indian.webp",
  width: 960,
  height: 540,
  alt: "Illustrative South Indian dosa platter with coconut chutney and sambar",
  label: "Illustrative cuisine imagery",
  illustrative: true,
};

const BIRYANI: CuisineMedia = {
  src: "/images/cuisine-biryani.webp",
  width: 960,
  height: 540,
  alt: "Illustrative aromatic vegetable biryani in a stoneware pot with raita",
  label: "Illustrative cuisine imagery",
  illustrative: true,
};

const HERO_THALI: CuisineMedia = {
  src: "/images/hero-thali.webp",
  srcSet: "/images/hero-thali-640.webp 640w, /images/hero-thali.webp 960w",
  sizes: "(max-width: 640px) 100vw, (max-width: 960px) 92vw, 520px",
  width: 960,
  height: 720,
  alt: "Illustrative contemporary Indian vegetarian thali on warm porcelain",
  label: "Illustrative cuisine imagery",
  illustrative: true,
};

export function getCuisineMedia(cuisine: string): CuisineMedia {
  const key = cuisine.toLowerCase();
  if (/south|dosa|idli|udupi|coastal|kerala|chettinad/.test(key)) return SOUTH_INDIAN;
  if (/biryani|mughlai|hyderabadi|pulao|rice|awadhi|kebab/.test(key)) return BIRYANI;
  if (/north|punjabi|paneer|dal|tandoor|curry|thali|indian/.test(key)) return NORTH_INDIAN;
  return HERO_THALI;
}

export const HERO_MEDIA = HERO_THALI;
