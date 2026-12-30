import { useEffect, useState } from "react";

/*
 * True while a screen shows the Download / Share bar (.fk-edu-footer: the thumbnail card lists). On those screens the
 * bottom navigation is hidden on phones and tablets, and the header carries the Add (+) button instead.
 */
export default function useDownloadBar() {
  const [shown, setShown] = useState(() => typeof document !== "undefined" && Boolean(document.querySelector(".fk-edu-footer")));
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setShown(Boolean(document.querySelector(".fk-edu-footer")));
    };
    check();
    const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(check); });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, []);
  return shown;
}
