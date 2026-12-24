export function passwordIssue(password) {
  if (password.trim().length < 12) return "Use at least 12 non-padding characters.";
  if (new TextEncoder().encode(password).length > 72) return "Use no more than 72 UTF-8 bytes.";
  if (["password1234", "password12345", "123456789012", "qwerty123456", "admin12345678", "staff12345678"].includes(password.toLowerCase()) || new Set(password.toLowerCase()).size < 4) return "Choose a less predictable password or a longer passphrase.";
  return "";
}

export function validateLoginForm(form, { requiresAcknowledgement = false, pendingOrders = false } = {}) {
  if (!form.current_password) return { current_password: "Enter the current Owner password." };
  if (form.username.trim() && !/^[A-Za-z0-9][A-Za-z0-9_.-]{2,39}$/.test(form.username.trim())) return { username: "Use 3-40 letters, numbers, dots, underscores or hyphens; start with a letter or number." };
  const issue = passwordIssue(form.password);
  if (issue) return { password: issue };
  if (form.password !== form.confirm_password) return { confirm_password: "The passwords do not match." };
  if (pendingOrders) return { form: "Resolve saved or unconfirmed orders on this device before changing this login ID." };
  if (requiresAcknowledgement && !form.acknowledged) return { form: "Confirm that orders on the affected devices are resolved." };
  return {};
}
