import {
  Activity,
  createLucideIcon,
  Wallet,
  Boxes,
  Bike,
  CalendarDays,
  Gamepad2,
  GitBranch,
  Lightbulb,
  Mail,
  MapPin,
  Music2,
  Plug,
  Youtube,
} from "lucide-react";
import devrevLogo from "@/assets/brands/devrev.svg";
import googleCalendarLogo from "@/assets/brands/google-calendar.svg";
import githubLogo from "@/assets/brands/github.svg";
import steamLogo from "@/assets/brands/steam.svg";
import stravaLogo from "@/assets/brands/strava.svg";
import gmailLogo from "@/assets/brands/gmail.svg";
import playstationLogo from "@/assets/brands/playstation.svg";
import spotifyLogo from "@/assets/brands/spotify.svg";
import youtubeLogo from "@/assets/brands/youtube.svg";
import googleMapsLogo from "@/assets/brands/google-maps.svg";
import wizLogo from "@/assets/brands/wiz.svg";
import swiggyLogo from "@/assets/brands/swiggy.svg";
import type { BrandConfig } from "./types";
import { brandToken, token } from "@/lib/theme";

const dollar = [
  [
    "path",
    { d: "M21 6h-7a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6h-7M16 3v18", key: "dollar" },
  ],
  ["path", { d: "M1 12h6", key: "minus" }],
] satisfies Parameters<typeof createLucideIcon>[1];
const MoneyOut = createLucideIcon("MoneyOut", dollar);
const MoneyIn = createLucideIcon("MoneyIn", [
  ...dollar,
  ["path", { d: "M4 9v6", key: "plus" }],
]);

export const BRANDS: Record<string, BrandConfig> = {
  finance: {
    icon: Wallet,
    color: token("info"),
    tagline: "Transactions",
  },
  devrev: {
    icon: Boxes,
    logo: devrevLogo,
    monochrome: true,
    color: token("slate"),
    tagline: "Assigned work",
  },
  github: {
    icon: GitBranch,
    logo: githubLogo,
    monochrome: true,
    color: token("slate"),
    tagline: "Your merged and closed pull requests",
  },
  strava: {
    icon: Activity,
    logo: stravaLogo,
    bare: true,
    color: token("orange"),
    tagline: "Workout activity",
  },
  gmail: {
    icon: Mail,
    logo: gmailLogo,
    bare: true,
    color: brandToken("gmail"),
    tagline: "Connected account",
  },
  google_calendar: {
    icon: CalendarDays,
    logo: googleCalendarLogo,
    bare: true,
    color: brandToken("google-calendar"),
    tagline: "Calendar events on your timeline",
  },
  steam: {
    icon: Gamepad2,
    logo: steamLogo,
    bare: true,
    color: "#66c0f4",
    tagline: "Games and observed playtime",
  },
  playstation: {
    icon: Gamepad2,
    logo: playstationLogo,
    color: brandToken("playstation"),
    tagline: "Gaming sessions and playtime",
  },
  swiggy: {
    icon: Bike,
    logo: swiggyLogo,
    bare: true,
    color: brandToken("swiggy"),
    tagline: "Food orders and delivery status",
  },
  meetings: {
    icon: CalendarDays,
    color: token("sky"),
    tagline: "Recorded meetings",
  },
  spotify: {
    icon: Music2,
    logo: spotifyLogo,
    bare: true,
    color: brandToken("spotify"),
    tagline: "Music and recently played tracks",
  },
  youtube: {
    icon: Youtube,
    logo: youtubeLogo,
    bare: true,
    color: brandToken("youtube"),
    tagline: "Playlists, likes, and subscriptions",
  },
  maps_timeline: {
    icon: MapPin,
    logo: googleMapsLogo,
    bare: true,
    color: brandToken("google-maps"),
    tagline: "Places you've visited",
  },
  wiz: {
    icon: Lightbulb,
    logo: wizLogo,
    bare: true,
    color: brandToken("wiz"),
    tagline: "Local Wi-Fi lights and brightness",
  },
};

export const FALLBACK_BRAND: BrandConfig = {
  icon: Plug,
  color: token("violet"),
  tagline: "Connected account",
};

export function transactionBrand(
  title: string,
): BrandConfig & { title: string } {
  if (title === "Money in")
    return {
      ...BRANDS.finance,
      title: "Payment received",
      icon: MoneyIn,
      color: token("success"),
    };
  if (title === "Money out")
    return {
      ...BRANDS.finance,
      title: "Payment sent",
      icon: MoneyOut,
      color: token("danger"),
    };
  return { ...BRANDS.finance, title };
}

export function getBrand(id: string): BrandConfig {
  return Object.hasOwn(BRANDS, id) ? BRANDS[id] : FALLBACK_BRAND;
}
