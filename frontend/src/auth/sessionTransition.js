let pending = null;

export function beginCredentialTransition(token) {
  if (pending) throw Error("A login update is already in progress");
  const transition = { token, expired: [] };
  pending = transition;
  return transition;
}

export function deferCredentialExpiry(token, callback) {
  if (!token || pending?.token !== token) return false;
  pending.expired.push(callback);
  return true;
}

export function endCredentialTransition(transition) {
  if (pending !== transition) return;
  pending = null;
  for (const callback of transition.expired) callback();
}

export function applyReplacementSession(storage, expectedToken, session, notify) {
  if (!session || storage.getItem("token") !== expectedToken) return false;
  storage.setItem("token", session.token);
  storage.setItem("role", session.role);
  storage.setItem("username", session.username);
  notify();
  return true;
}
