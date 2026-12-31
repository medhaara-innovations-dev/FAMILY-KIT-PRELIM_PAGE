import { useCallback, useEffect, useRef, useState } from "react";
import {
  BiometricNotSetUpError,
  completeBiometricLogin,
  forgetBiometricDevice,
  isBiometricAvailable,
  isPreparedLoginFresh,
  prepareBiometricLogin,
} from "./biometricLogin.js";

// Offers "Login with fingerprint" for the account that switched it on on this device.
// The Cognito challenge is fetched before the tap so the tap opens the fingerprint prompt at once.
// prefetch false: the screen calls prepare() itself when it opens (the document PIN dialog).
export default function useBiometricLogin(email, { prefetch = true } = {}) {
  const [available, setAvailable] = useState(false);
  // True once this device's fingerprint/face support was checked (screens can wait for it).
  const [checked, setChecked] = useState(false);
  const prepared = useRef(null);
  const pending = useRef(null);

  const prepare = useCallback(() => {
    if (!email) return Promise.reject(new BiometricNotSetUpError());
    if (!pending.current) {
      pending.current = prepareBiometricLogin(email)
        .then((result) => { prepared.current = result; return result; })
        .catch((error) => {
          if (error instanceof BiometricNotSetUpError) {
            forgetBiometricDevice();
            setAvailable(false);
          }
          throw error;
        })
        .finally(() => { pending.current = null; });
    }
    return pending.current;
  }, [email]);

  useEffect(() => {
    let active = true;
    prepared.current = null;
    setAvailable(false);
    setChecked(!email);
    if (!email) return undefined;
    isBiometricAvailable().then((ok) => {
      if (!active) return;
      setChecked(true);
      if (!ok) return;
      setAvailable(true);
      if (prefetch) prepare().catch(() => {});
    });
    return () => { active = false; };
  }, [email, prepare, prefetch]);

  const login = useCallback(async () => {
    // A challenge can be answered once; take it and fetch a fresh one only if needed.
    let challenge = isPreparedLoginFresh(prepared.current) ? prepared.current : null;
    prepared.current = null;
    if (!challenge) challenge = await prepare();
    prepared.current = null;
    try {
      return await completeBiometricLogin(challenge);
    } catch (error) {
      prepare().catch(() => {}); // ready for another tap
      throw error;
    }
  }, [prepare]);

  const prepareNow = useCallback(() => { prepare().catch(() => {}); }, [prepare]);

  return { available, checked, login, prepare: prepareNow };
}
