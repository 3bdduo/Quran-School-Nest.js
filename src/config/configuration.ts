export default () => ({
  port: parseInt(process.env.PORT, 10) || 3000,
  mongoUri: process.env.MONGODB_URI || process.env.MONGO_URL || process.env.DATABASE_URL,
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || "24h",
  },
  adminDefaultPassword: process.env.ADMIN_DEFAULT_PASSWORD || "Admin123",
  geminiApiKey: process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim().replace(/^["']|["']$/g, "") : undefined,
  geminiModel: (process.env.GEMINI_MODEL || "gemini-flash-latest").trim(),
  // خدمة المحتوى القرآني (QuranEnc) — من غير مفتاح، وكل النص بيتجاب وقت الطلب
  quranEncBaseUrl: (process.env.QURANENC_BASE_URL || "https://quranenc.com/api/v1").replace(/\/+$/, ""),
  quranContentCacheTtlSeconds: parseInt(process.env.QURAN_CONTENT_CACHE_TTL_SECONDS || "21600", 10) || 21600,
  corsOrigins: (process.env.CORS_ORIGINS || "https://quran-sms.vercel.app,https://3bdduo-bit.github.io,http://localhost:3000,http://localhost:3001")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
});
