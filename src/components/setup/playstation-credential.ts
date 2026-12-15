export function parsePlayStationCredential(input: string): string | null {
  let credential = input.trim();
  if (credential.startsWith("{")) {
    try {
      const response: unknown = JSON.parse(credential);
      if (
        !response ||
        typeof response !== "object" ||
        !("npsso" in response) ||
        typeof response.npsso !== "string"
      ) {
        return null;
      }
      credential = response.npsso.trim();
    } catch {
      return null;
    }
  }
  return /^[A-Za-z0-9_-]{64}$/.test(credential) ? credential : null;
}
