// Dark mode (owner, 30 Nov 2026): a student's own choice, saved on this device. Light by default, and only
// inside the signed-in app: the landing page, sign-in and sign-up always stay light.
export type ThemeChoice = "light" | "dark" | "system";
export const THEME_KEY = "ays-theme";
export const THEME_EVENT = "ays-theme";

/** Pages where the student's theme applies (everything behind sign-in except onboarding). */
export const THEMED_PATHS = ["/dashboard", "/chat", "/study", "/past-questions", "/leaderboard", "/pricing", "/profile", "/settings", "/pay"];

export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "dark" || v === "system" ? v : "light";
  } catch {
    return "light";
  }
}

export function isDark(choice: ThemeChoice) {
  return choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
}

export function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#12151f" : "#ffffff");
}

export function saveTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* private mode: applies for this visit only */
  }
  applyTheme(isDark(choice));
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Runs before the first paint (root layout), so a dark page never flashes white. */
export const THEME_SCRIPT = `(function(){try{var p=location.pathname,a=${JSON.stringify(THEMED_PATHS)};if(!a.some(function(x){return p===x||p.indexOf(x+"/")===0}))return;var v=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(v==="dark"||(v==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.add("dark")}}catch(e){}})()`;
