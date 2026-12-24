import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button, Checkbox, DataTable, Field, Input, Modal, SkeletonBlock } from "../../components/ui/index.js";
import RetryNotice from "../../components/RetryNotice.jsx";
import { changeLoginCredentials, getLoginControls } from "../../api/index.js";
import { useProduct } from "../../product/context.js";
import { useOrderRecovery } from "../orders/orderRecoveryContext.js";
import { passwordIssue, validateLoginForm } from "./loginForm.js";
import "./account-login.css";

function LoginEditor({ login, onClose, onSaved }) {
  const formId = useId();
  const [form, setForm] = useState({ current_password: "", username: "", password: "", confirm_password: "", acknowledged: false });
  const [errors, setErrors] = useState({}), [busy, setBusy] = useState(false), [shown, setShown] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0), [clock, setClock] = useState(Date.now());
  const submitting = useRef(false), firstInput = useRef(null), formError = useRef(null);
  const recovery = useOrderRecovery();
  const renamed = !!form.username.trim() && form.username.trim() !== login.username;
  const requiresAcknowledgement = login.role === "staff" || renamed;
  const pendingOrders = login.role === "admin" && renamed && recovery?.entries.some(row => row.cart?.length && row.status !== "done");
  const remaining = Math.max(0, Math.ceil((lockedUntil - clock) / 1000));
  useEffect(() => { if (!lockedUntil) return; const timer = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(timer); }, [lockedUntil]);
  useEffect(() => { if (errors.form) formError.current?.focus(); }, [errors.form]);
  const field = key => ({ value: form[key], disabled: busy, onChange: event => setForm(current => ({ ...current, [key]: event.target.value })), "aria-invalid": !!errors[key] });
  async function submit(event) {
    event.preventDefault();
    if (submitting.current || remaining) return;
    const nextErrors = validateLoginForm(form, { requiresAcknowledgement, pendingOrders });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) { if (nextErrors.current_password) firstInput.current?.focus(); return; }
    submitting.current = true; setBusy(true);
    try {
      const { data } = await changeLoginCredentials(login.role, {
        current_password: form.current_password, username: form.username.trim(), password: form.password,
        confirm_password: form.confirm_password, expected_version: login.version,
      });
      setForm({ current_password: "", username: "", password: "", confirm_password: "", acknowledged: false });
      onSaved(login.role, data);
    } catch (error) {
      const seconds = Number(error.response?.headers?.["retry-after"] || 600);
      if (error.response?.status === 429) { setLockedUntil(Date.now() + seconds * 1000); setClock(Date.now()); }
      setErrors({ form: error.userMessage || "The login update could not be confirmed. Refresh before retrying." });
    } finally { submitting.current = false; setBusy(false); }
  }
  return <Modal portal open className="account-login-modal" title={`Change ${login.label} login`} onClose={onClose} closeDisabled={busy} initialFocusRef={firstInput}
    footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" type="submit" form={formId} icon="ti-key" loading={busy} disabled={!!remaining}>Save {login.label} login</Button></>}>
    <form id={formId} className="login-editor" noValidate onSubmit={submit} aria-label={`Change ${login.label} login`}>
      <p>Current login: <strong>{login.username}</strong></p>
      <p>{login.role === "admin" ? "Other Owner sessions will end. This browser will stay signed in." : "Staff sessions will end. Your Owner session stays signed in."}</p>
      <Button className="login-visibility" type="button" onClick={() => setShown(value => !value)} aria-pressed={shown} title={shown ? "Hide passwords" : "Show passwords"} disabled={busy}>{shown ? <EyeOff size={18} /> : <Eye size={18} />}{shown ? "Hide passwords" : "Show passwords"}</Button>
      <Field label="Current Owner password" error={errors.current_password}><Input ref={firstInput} type={shown ? "text" : "password"} autoComplete="current-password" {...field("current_password")} /></Field>
      <Field label="New login ID (optional)" hint="Leave blank to keep the current login ID." error={errors.username}><Input autoComplete="username" maxLength={40} placeholder={login.username} {...field("username")} /></Field>
      <Field label="New password" error={errors.password} hint={form.password ? passwordIssue(form.password) || "Length accepted. The server also checks the final update." : "At least 12 characters; a longer passphrase is welcome. Maximum 72 UTF-8 bytes."}><Input type={shown ? "text" : "password"} autoComplete="new-password" {...field("password")} /></Field>
      <Field label="Confirm new password" error={errors.confirm_password}><Input type={shown ? "text" : "password"} autoComplete="new-password" {...field("confirm_password")} /></Field>
      {requiresAcknowledgement && <Checkbox checked={form.acknowledged} disabled={busy} onChange={checked => setForm(current => ({ ...current, acknowledged: checked }))} label="Unsent and unconfirmed orders on the affected devices are resolved" />}
      {renamed && <p>Orders saved under the old login ID are not moved to the new ID. Resolve them first.</p>}
      {errors.form && <div ref={formError} className="login-error" role="alert" tabIndex={-1}>{errors.form}</div>}
      {!!remaining && <p role="status">Try again in {Math.ceil(remaining / 60)} minute(s). Closing this form does not remove the server lockout.</p>}
    </form>
  </Modal>;
}

export default function AccountLogin() {
  const product = useProduct();
  const [data, setData] = useState(null), [error, setError] = useState(""), [selected, setSelected] = useState(null), [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const result = (await getLoginControls()).data;
      if (!Array.isArray(result.logins) || !["admin", "staff"].every(role => result.logins.filter(row => row.role === role && typeof row.username === "string" && Number.isInteger(row.version) && row.version >= 0).length === 1)) throw Error("Login details are incomplete. Refresh before making changes.");
      setData(result);
    } catch (e) { setError(e.userMessage || e.message || "Login details could not load."); }
  }, []);
  useEffect(() => { if (product.role === "admin") load(); }, [load, product.role]);
  if (product.role !== "admin") return null;
  async function saved(role, result) {
    setSelected(null);
    setNotice(role === "staff" ? "Staff login updated. Previous Staff sessions have ended; your Owner session is unchanged." : result.session_applied ? "Owner login updated. This browser stays signed in; previous Owner sessions have ended." : "Owner login updated, but this browser could not retain the replacement session. Sign in with the new details.");
    await load();
  }
  return <section className="product-settings-section login-controls" aria-label="Account and login controls">
    <h2>Account / Login</h2><p>Owner-managed access for the two shared club logins. Every change requires the current Owner password.</p>
    {notice && <p className="login-success" role="status">{notice}</p>}
    {error && <RetryNotice message={error} onRetry={load} />}
    {!data ? !error && <SkeletonBlock rows={4} label="Loading login controls" /> : <DataTable rows={data.logins} rowKey="role" columns={[
      { key: "label", label: "Role" }, { key: "username", label: "Login ID" },
      { key: "action", label: "", render: row => <Button icon="ti-key" disabled={!!error} onClick={() => { setNotice(""); setSelected(row); }} data-testid={row.role === "admin" ? "change-auth-button" : "change-staff-auth-button"}>Change {row.label} login</Button> },
    ]} />}
    <p>Forgot the Owner password? Recovery requires the club's trusted server/database administrator. It is not available to a signed-out browser.</p>
    {selected && <LoginEditor key={selected.role} login={selected} onClose={() => setSelected(null)} onSaved={saved} />}
  </section>;
}
