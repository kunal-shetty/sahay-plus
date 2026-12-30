/**
 * @file demo-mode.ts
 * @description Whether this browser tab shows the example family (/demo).  It
 * ends with the tab, and leaves a real sign-in in the same browser alone.
 */

const KEY = "sahay-demo";
export const DEMO_USER = "demo-meera";

export const inDemo = () => typeof window !== "undefined" && window.sessionStorage.getItem(KEY) === "1";
export const enterDemo = () => window.sessionStorage.setItem(KEY, "1");
export const leaveDemo = () => window.sessionStorage.removeItem(KEY);
