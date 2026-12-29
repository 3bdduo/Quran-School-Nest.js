/**
 * إنشاء الفهارس المهمة بأمان على قاعدة بيانات حقيقية.
 * بيشتغل كذا خطوة: يتأكد من التكرارات الأول، ولو فيه تكرار ما بيعملش الفهرر ويقولك بالظبط.
 *
 * التشغيل:
 *   MONGO_URI="mongodb+srv://..." npm run ensure-indexes
 *
 * مفيش أي حذف ولا تعديل في البيانات — قراءة وفحص وإنشاء فهرس بس.
 */
const mongoose = require("mongoose");

const CANDIDATES = [
  {
    collection: "exam_records",
    name: "exam_id_student_unique",
    keys: { id: 1, student_id: 1 },
    duplicateCheck: [{ $group: { _id: { id: "$id", student_id: "$student_id" }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $limit: 5 }],
    note: "امتحان واحد ماينفعش فيه نفس الطالب مرتين",
  },
  {
    collection: "groups",
    name: "group_name_unique",
    keys: { name: 1 },
    duplicateCheck: [{ $group: { _id: "$name", n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $limit: 5 }],
    note: "اسم الحلقة مكرر",
  },
];

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("MONGO_URI مش موجود. شغّل: MONGO_URI=... npm run ensure-indexes");
    process.exit(2);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  const report = [];

  for (const c of CANDIDATES) {
    const col = db.collection(c.collection);
    const duplicates = await col.aggregate(c.duplicateCheck).toArray();
    if (duplicates.length) {
      report.push({ collection: c.collection, index: c.name, result: "SKIPPED", reason: "duplicates exist", sample: duplicates });
      continue;
    }
    try {
      await col.createIndex(c.keys, { name: c.name, unique: true, background: true });
      report.push({ collection: c.collection, index: c.name, result: "CREATED" });
    } catch (err) {
      report.push({ collection: c.collection, index: c.name, result: "FAILED", reason: String(err && err.message) });
    }
  }

  console.log(JSON.stringify({ ran_at: new Date().toISOString(), report }, null, 2));
  await mongoose.disconnect();
  const failed = report.some((r) => r.result !== "CREATED");
  process.exit(failed ? 1 : 0);
}

main().catch(async (err) => {
  console.error("ensure-indexes failed:", err && err.message);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
