import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/*
 * Back that returns where the user came from.
 *
 * A screen opened from somewhere other than its usual parent (a profile from a document, My Family from Manage Access,
 * Forgot PIN from the PIN popup…) is opened with RETURN_BACK in its router state; its Back then steps back in history
 * instead of going to its fixed parent.
 *
 * View Profile from a document also reopens the viewer: the document page marks its own history entry with the open
 * document (router state, not storage), and the screen that showed the document reopens it once and clears the mark.
 */
export const RETURN_BACK = "returnBack";
const REOPEN = "reopenDocument";
const pageOf = (location) => `${location.pathname}${location.search}`;
const sameEntry = (location) => ({ pathname: location.pathname, search: location.search, hash: location.hash });

/** Before navigating to a profile: remember documentId (if any) on the current entry. */
export function rememberOpenDocument(navigate, location, documentId) {
  if (!documentId) return;
  navigate(sameEntry(location), { replace: true, state: { ...(location.state || {}), [REOPEN]: { id: documentId, page: pageOf(location) } } });
}

/** Router state for opening page `to` (pathname + search) with documentId's viewer open, e.g. "View record" after a scan. */
export const openDocumentOnArrival = (to, documentId) => ({ [REOPEN]: { id: documentId, page: to } });

/**
 * ids: the documentIds this screen can show; onReopen(id) opens its viewer on that document. Only the page the mark was
 * made on reopens it (the mark travels no further), and only once.
 */
export function useReopenDocument(ids, onReopen) {
  const location = useLocation();
  const navigate = useNavigate();
  const mark = location.state?.[REOPEN];
  const found = mark && mark.page === pageOf(location) && ids.includes(mark.id) ? mark.id : null;
  useEffect(() => {
    if (!found) return;
    onReopen(found);
    const { [REOPEN]: _used, ...rest } = location.state || {};
    navigate(sameEntry(location), { replace: true, state: rest });
  }, [found]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** True when the screen was opened with RETURN_BACK, so its Back should step back in history. */
export const returnsBack = (state) => state?.[RETURN_BACK] === true;

/** Back for a screen with no fixed parent: the previous screen, or fallback when the app was opened on this screen
 * (from a notification or a bookmark there is nothing to step back to). */
export function goBack(navigate, fallback = "/my-family") {
  if (window.history.state?.idx > 0) navigate(-1);
  else navigate(fallback, { replace: true });
}
