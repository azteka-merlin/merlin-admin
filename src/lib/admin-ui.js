function pad(value) {
  return String(value).padStart(2, "0");
}

export function formatDate(dateString) {
  if (!dateString) return "--";
  const date = new Date(`${dateString.slice(0, 10)}T00:00:00`);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function formatDateTime(dateString) {
  if (!dateString) return "--";
  const date = new Date(dateString);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDateTimeBrt(dateString) {
  if (!dateString) return "--";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "--";

  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.day}/${values.month}/${values.year}, ${values.hour}:${values.minute} BRT`;
}

export function normalizeBrazilPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    return digits.slice(2);
  }
  return digits.slice(0, 11);
}

export function formatBrazilPhone(value) {
  const digits = normalizeBrazilPhone(value);
  if (!digits) return "--";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

export function formatBrazilPhoneInput(value) {
  const digits = normalizeBrazilPhone(value);
  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

export function getLicenseContact(license) {
  return license?.contact || license?.phone || "";
}

export function getLicenseContactType(license) {
  return license?.contactType || "phone";
}

export function formatContact(value, contactType = "phone") {
  if (contactType === "none") return "--";
  if (!value) return "--";
  if (contactType === "phone") return formatBrazilPhone(value);
  return String(value);
}

export function normalizeContactInput(value, contactType = "phone") {
  if (contactType === "phone") return normalizeBrazilPhone(value);
  return String(value || "").trim().toLowerCase();
}

export function initials(name) {
  return (name || "Sistema")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function daysUntil(dateString) {
  const today = new Date();
  const date = new Date(`${dateString.slice(0, 10)}T00:00:00`);
  const diff = date.getTime() - today.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function isAutoRenewingLicense(license) {
  return Boolean(license?.stripeSubscriptionId) && !license?.billingCancelAtPeriodEnd &&
    ["active", "trialing"].includes(license?.billingStatus);
}

export function getStatus(license) {
  if (license.status === "revoked") {
    return { key: "revoked", label: "Revogada", shortLabel: "Revogada", tone: "danger" };
  }

  const diff = daysUntil(license.expiresAt);
  if (diff < 0) {
    return { key: "expired", label: "Expirada", shortLabel: "Expirada", tone: "expired" };
  }

  if (diff <= 7 && !isAutoRenewingLicense(license)) {
    return { key: "soon", label: "Expira em breve", shortLabel: "Em breve", tone: "warning" };
  }

  return { key: "active", label: "Ativa", shortLabel: "Ativa", tone: "success" };
}

export function getBillingStatus(license) {
  const value = license?.billingStatus || "none";
  const isStripeSubscription = Boolean(license?.stripeCustomerId || license?.stripeSubscriptionId);
  if (value === "active" && isStripeSubscription && license?.billingCancelAtPeriodEnd) {
    return { key: "cancel_at_period_end", label: "Cancela no fim do período", shortLabel: "Cancela no fim", tone: "warning" };
  }
  const labels = {
    none: { label: "Sem cobrança", shortLabel: "Sem cobrança", tone: "muted" },
    active: { label: "Pagamento ativo", shortLabel: "Ativo", tone: "success" },
    dispute_open: { label: "Em contestação", shortLabel: "Contestação", tone: "warning" },
    disputed: { label: "Contestada", shortLabel: "Contestada", tone: "danger" },
    refunded: { label: "Reembolsada", shortLabel: "Reembolso", tone: "danger" },
    action_required: { label: "Ação necessária", shortLabel: "Ação necessária", tone: "warning" },
    past_due: { label: "Pagamento pendente", shortLabel: "Pendente", tone: "warning" },
    canceled: { label: "Assinatura cancelada", shortLabel: "Cancelada", tone: "expired" },
    expired: { label: "Pagamento expirado", shortLabel: "Expirado", tone: "expired" }
  };
  return { key: value, ...(labels[value] || { label: value.replaceAll("_", " "), shortLabel: value.replaceAll("_", " "), tone: "muted" }) };
}

export function getAccessType(license) {
  if (license?.licenseType === "test") return "Teste";
  const value = license?.accessType || "free";
  const labels = {
    free: "Grátis",
    legacy_lifetime: "Legada vitalícia",
    paid_lifetime: "Vitalícia paga",
    annual_subscription: "Assinatura anual",
    semiannual_subscription: "Assinatura semestral",
    semiannual_manual: "Semestral Pix/manual",
    annual_manual: "Anual manual",
    monthly_subscription: "Assinatura mensal"
  };
  return labels[value] || value.replaceAll("_", " ");
}

export function getLicenseType(license) {
  return license?.licenseType === "test" ? "test" : "normal";
}

export function formatActivationUsage(used, limit) {
  const safeUsed = Number.isFinite(Number(used)) ? Number(used) : 0;
  if (limit === null || limit === undefined || limit === "") return String(safeUsed);
  return `${safeUsed}/${Number(limit) || 0}`;
}

export function getSourceLabel(source) {
  const labels = {
    admin: "Admin",
    public_signup: "Cadastro público",
    stripe: "Stripe",
    purchase: "Compra",
    gift: "Presente",
    manual_import: "Importação"
  };
  return labels[source || "admin"] || source || "Admin";
}

export function getRevokedOriginLabel(origin) {
  const labels = {
    admin: "Admin",
    stripe_refund: "Reembolso Stripe",
    stripe_dispute: "Contestação Stripe",
    stripe_subscription: "Assinatura Stripe",
    system: "Sistema"
  };
  return labels[origin] || (origin ? origin.replaceAll("_", " ") : "--");
}

export function maskKey(key) {
  const parts = (key || "").split("-");
  if (parts.length !== 4) return key;
  return `${parts[0]}-${parts[1]}-....-${parts[3]}`;
}

export function maskTechnicalValue(value, start = 10, end = 4) {
  const text = String(value || "");
  if (!text) return text;
  if (text.length <= start + end + 3) return text;
  return `${text.slice(0, start)}...${text.slice(-end)}`;
}

export function actionLabel(action) {
  const labels = {
    admin_login_success: "Login realizado",
    admin_login_denied: "Login negado",
    admin_logout: "Logout",
    admin_session_expired: "Sessão expirada",
    admin_session_revoked: "Sessão revogada",
    admin_ip_blocked: "IP bloqueado",
    admin_user_locked: "Usuário bloqueado",
    license_created: "Licença criada",
    license_updated: "Licença atualizada",
    license_renewed: "Licença renovada",
    license_welcome_email_sent: "E-mail de boas-vindas enviado",
    license_reactivated: "Licença reativada",
    license_revoked: "Licença revogada",
    license_hwid_reset: "HWID redefinido",
    license_hwid_reset_limit_cleared: "Reset mensal de dispositivo liberado",
    license_bronze_premium_cycle_updated: "Ativações premium Bronze ajustadas",
    premium_activation_cooldown_released: "Cooldown de ativação premium liberado",
    payment_checkout_synced: "Checkout sincronizado",
    payment_license_synced: "Licenca sincronizada"
  };

  return labels[action] || action.replaceAll("_", " ");
}

export function actionTone(action) {
  if (action.includes("denied") || action.includes("revoked") || action.includes("blocked") || action.includes("locked")) {
    return "danger";
  }

  if (action.includes("expired")) {
    return "warning";
  }

  if (action.includes("created") || action.includes("updated") || action.includes("renewed") || action.includes("reset") || action.includes("synced")) {
    return "info";
  }

  return "success";
}

export function describeAuditLog(log) {
  const metadata = log.metadata || {};

  if (log.action === "license_created") return `Criou a licença #${log.entityId || "--"}`;
  if (log.action === "license_updated") return `Atualizou a licença #${log.entityId || "--"}`;
  if (log.action === "license_welcome_email_sent") return `Reenviou boas-vindas da licença #${log.entityId || "--"}`;
  if (log.action === "license_renewed") return `Renovou a licença #${log.entityId || "--"}`;
  if (log.action === "license_reactivated") return `Reativou a licença #${log.entityId || "--"}`;
  if (log.action === "license_hwid_reset") return `Redefiniu o HWID da licença #${log.entityId || "--"}`;
  if (log.action === "license_hwid_reset_limit_cleared") return `Liberou o reset mensal da licença #${log.entityId || "--"}`;
  if (log.action === "license_bronze_premium_cycle_updated") return `Ajustou as ativações premium Bronze da licença #${log.entityId || "--"}`;
  if (log.action === "premium_activation_cooldown_released") return `Liberou o cooldown da ativação premium #${log.entityId || "--"}`;
  if (log.action === "payment_checkout_synced") return `Sincronizou o checkout ${log.entityId || "--"} com a Stripe`;
  if (log.action === "payment_license_synced") return `Sincronizou a licenca #${log.entityId || "--"} com a Stripe`;
  if (log.action === "license_revoked") {
    return `Revogou a licença #${log.entityId || "--"}${metadata.reason ? ` · ${metadata.reason}` : ""}`;
  }
  if (log.action === "admin_login_denied") {
    return metadata.username ? `Tentativa para ${metadata.username}` : "Tentativa de autenticação negada";
  }
  if (log.action === "admin_login_success") return "Autenticação concluída";
  if (log.action === "admin_logout") return "Encerramento manual da sessão";
  if (log.action === "admin_session_expired") return "Sessão expirada por tempo";
  if (log.action === "admin_session_revoked") return "Sessão revogada pelo sistema";
  if (log.action === "admin_ip_blocked") return metadata.username ? `Falhas associadas a ${metadata.username}` : "Bloqueio por repetição de falhas";
  if (log.action === "admin_user_locked") return metadata.username ? `Usuário ${metadata.username} bloqueado` : "Conta bloqueada temporariamente";

  return metadata.reason || "Evento administrativo registrado";
}

export function userActivityLabel(action) {
  const labels = {
    user_login_success: "Login do usuário",
    hwid_reset_success: "Reset de dispositivo",
    game_activation_success: "Ativação liberada",
    game_activation_denied: "Ativação negada",
    premium_activation_success: "Ativação premium liberada",
    premium_activation_failed: "Ativação premium falhou"
  };

  return labels[action] || action.replaceAll("_", " ");
}

export function listAuditActions(logs) {
  return Array.from(new Set(logs.map((log) => log.action))).sort();
}

export function appStats(licenses) {
  return [
    {
      label: "Licenças ativas",
      value: licenses.filter((item) => getStatus(item).key === "active").length,
      note: "Disponíveis para uso",
      tone: "success"
    },
    {
      label: "Expiram em breve",
      value: licenses.filter((item) => getStatus(item).key === "soon").length,
      note: "Atenção recomendada",
      tone: "warning"
    },
    {
      label: "Dispositivos vinculados",
      value: licenses.filter((item) => item.hwid).length,
      note: "HWIDs ativos",
      tone: "info"
    },
    {
      label: "Licenças revogadas",
      value: licenses.filter((item) => getStatus(item).key === "revoked").length,
      note: "Bloqueadas manualmente",
      tone: "danger"
    }
  ];
}
