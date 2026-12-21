// iOS app (Capacitor) glue. Does nothing on the web.
//
// Inside the app's web view, the browser share sheet, window.open() and
// target="_blank" links don't reach WhatsApp, Maps, Calendar or Safari on their own.
// Route them through Capacitor's native Share and App Launcher plugins so every
// existing call site keeps working unchanged.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { AppLauncher } from "@capacitor/app-launcher";

export const isNative = Capacitor.isNativePlatform();

if (isNative && typeof window !== "undefined") {
  document.documentElement.classList.add("native");

  const openExternal = (href) => {
    try { AppLauncher.openUrl({ url: new URL(href, window.location.href).href }).catch(() => {}); } catch { /* bad URL */ }
  };

  // window.open(url) → Safari, or the matching app (wa.me opens WhatsApp).
  window.open = (url) => { if (url) openExternal(String(url)); return null; };

  // Links that leave the app (website, TikTok, Google Calendar, Maps…).
  document.addEventListener("click", (e) => {
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!a) return;
    const href = a.getAttribute("href") || "";
    if (!href || href.startsWith("#")) return;
    let url; try { url = new URL(href, window.location.href); } catch { return; }
    if (url.origin === window.location.origin) return;
    e.preventDefault();
    openExternal(url.href);
  }, true);

  // navigator.share → the iOS share sheet (WhatsApp, Messages, AirDrop…).
  navigator.share = (data = {}) => Share.share({ title: data.title, text: data.text, url: data.url, dialogTitle: data.title });
  navigator.canShare = () => true;

  // Share Extension → app. A screenshot or TikTok/Instagram link shared to Curated from the iOS
  // share sheet is saved by the extension into a shared folder. Pick it up whenever the app opens
  // or returns to the foreground, queue it for App.jsx (window.__curatedShares), and tell it to look.
  const SharedInbox = registerPlugin("SharedInbox");
  const b64ToFile = (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], "shared.jpg", { type: "image/jpeg" });
  };
  let checking = false;
  const checkSharedInbox = async () => {
    if (checking) return;
    checking = true;
    try {
      const { items } = await SharedInbox.getPending();
      if (items && items.length) {
        window.__curatedShares = (window.__curatedShares || []).concat(
          items.map((it) => it.kind === "image" ? { kind: "image", file: b64ToFile(it.data) } : { kind: "text", text: it.text })
        );
        await SharedInbox.clear({ ids: items.map((it) => it.id) });
        window.dispatchEvent(new Event("curated-native-share"));
      }
    } catch { /* inbox unavailable: nothing was shared */ }
    checking = false;
  };
  checkSharedInbox();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkSharedInbox(); });
  window.addEventListener("focus", checkSharedInbox);
}
