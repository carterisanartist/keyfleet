const SECRETISH =
  /\b(sk-[A-Za-z0-9_-]{8,}|sk-ant-[A-Za-z0-9_-]{8,}|xai-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._\-]+)\b/g;

export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••";
  return `${trimmed.slice(0, 3)}…${trimmed.slice(-4)}`;
}

export function redactSecrets(text: string, extra: string[] = []): string {
  let next = text.replace(SECRETISH, "[redacted]");
  for (const secret of extra) {
    const trimmed = secret.trim();
    if (trimmed.length >= 8) next = next.split(trimmed).join("[redacted]");
  }
  return next;
}
