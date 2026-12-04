/** What the free Vercel and Neon plans can hold, settable per server (see docs/capacite-hebergement.md). */
export const maxUsers = (): number => Number(process.env.MAX_USERS) || 100;
export const imageQuotaBytes = (): number => (Number(process.env.IMAGE_QUOTA_MB) || 8) * 1024 * 1024;
